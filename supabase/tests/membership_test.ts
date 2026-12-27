// The membership, with a store in memory and a stand-in for Stripe that keeps track of time.

import { deepStrictEqual as same, ok } from "node:assert/strict";
import type { Membership } from "../functions/contest/handler.ts";
import { createApple, PRODUCT, readNotice } from "../functions/membership/apple.ts";
import {
  type ApplePurchase,
  createHandler,
  type Gift,
  type GroupCode,
  type Payment,
  type Store,
} from "../functions/membership/handler.ts";
import { type Checkout, createStripe, EVENTS, isSigned, type Setup, toForm } from "../functions/membership/stripe.ts";

const DAY = 24 * 3_600_000;
const START = Date.parse("2027-01-16T15:00:00Z");
const ORDER = { plan: "month", terms: "2027-01-15" };
const HOOK = "https://x.test/functions/v1/membership/stripe";

interface FakeSubscription {
  id: string;
  customer: string;
  status: string;
  start: number;
  end: number;
  cancels: boolean;
}

/** Answers like Stripe, as far as we use it. */
const fakeStripe = (now: () => number) => {
  const requests: { route: string; form: URLSearchParams; once: string | null }[] = [];
  const customers = new Map<string, URLSearchParams>();
  const pages = new Map<string, Checkout & { customer: string }>();
  const subscriptions = new Map<string, FakeSubscription>();
  const prices = new Map<string, string>();
  const portals: { id: string; name: string }[] = [];
  const hooks: { id: string; url: string; status: string; secret: string }[] = [];
  const answers = new Map<string, unknown>();
  const state = { isDown: false, disputes: "" };
  let made = 0;

  const answer = (method: string, path: string, form: URLSearchParams): unknown => {
    const [kind, id, action] = path.split("/");
    if (kind === "prices" && method === "GET") {
      const found = prices.get(form.get("lookup_keys[0]") ?? "");
      return { data: found ? [{ id: found }] : [] };
    }
    if (kind === "prices") {
      prices.set(form.get("lookup_key")!, `price_${++made}`);
      return { id: `price_${made}` };
    }
    if (kind === "webhook_endpoints") {
      // Stripe tells the secret only when it is made.
      if (method === "GET") return { data: hooks.map(({ secret: _, ...hook }) => hook) };
      if (method === "DELETE") return hooks.splice(hooks.findIndex((hook) => hook.id === id), 1)[0];
      hooks.push({
        id: `we_${++made}`,
        url: form.get("url")!,
        status: "enabled",
        secret: `whsec_${made}`,
        ...{ api_version: form.get("api_version"), enabled_events: EVENTS },
      });
      return hooks.at(-1);
    }
    if (path === "billing_portal/configurations") {
      if (method === "GET") return { data: portals };
      portals.push({ id: `bpc_${++made}`, name: form.get("name")! });
      return portals.at(-1);
    }
    if (path === "billing_portal/sessions")
      return { url: `https://billing.stripe.test/${form.get("customer")}` };
    if (kind === "customers" && method === "DELETE") {
      if (!customers.delete(id)) return null;
      for (const x of subscriptions.values()) if (x.customer === id) x.status = "canceled";
      return { id };
    }
    if (kind === "customers") {
      customers.set(`cus_${++made}`, form);
      return { id: `cus_${made}` };
    }
    if (kind === "checkout" && !action && method === "POST") {
      const page = {
        id: `cs_${++made}`,
        status: "open" as const,
        url: `https://checkout.stripe.test/${made}`,
        subscription: null,
        customer: form.get("customer")!,
      };
      pages.set(page.id, page);
      return page;
    }
    if (kind === "checkout") {
      const page = pages.get(path.split("/")[2]);
      if (!page) return null;
      if (path.endsWith("/expire")) Object.assign(page, { status: "expired", url: null });
      return page;
    }
    if (kind === "disputes") return id === "dp_1" ? { charge: { customer: state.disputes } } : null;
    if (kind === "subscriptions") {
      const found = subscriptions.get(id);
      if (found && method === "DELETE") found.status = "canceled";
      return found && {
        id,
        status: found.status,
        cancel_at: null,
        cancel_at_period_end: found.cancels,
        items: {
          data: [{ current_period_start: found.start / 1000, current_period_end: found.end / 1000 }],
        },
      };
    }
    return null;
  };

  const send = (async (input: string, init: RequestInit) => {
    const url = new URL(input);
    const path = url.pathname.replace("/v1/", "");
    const form = init.method === "GET" ? url.searchParams : new URLSearchParams(String(init.body ?? ""));
    const once = new Headers(init.headers).get("Idempotency-Key");
    requests.push({ route: `${init.method} ${path}`, form, once });
    if (state.isDown) return Response.json({ error: { type: "api_error" } }, { status: 500 });
    const body = (once && answers.get(once)) || answer(init.method!, path, form);
    if (!body) return Response.json({ error: { code: "resource_missing" } }, { status: 404 });
    if (once) answers.set(once, body);
    return Response.json(body);
  }) as typeof fetch;

  return {
    requests,
    customers,
    pages,
    subscriptions,
    portals,
    hooks,
    send,
    state,
    /** A parent pays on the page. */
    pay(url: string) {
      const page = [...pages.values()].find((x) => x.url === url)!;
      const subscription = {
        id: `sub_${++made}`,
        customer: page.customer,
        status: "active",
        start: now(),
        end: now() + 31 * DAY,
        cancels: false,
      };
      subscriptions.set(subscription.id, subscription);
      Object.assign(page, { status: "complete", url: null, subscription: subscription.id });
      return subscription;
    },
  };
};

const encode64 = (value: unknown) =>
  btoa(JSON.stringify(value)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
/** As Apple writes it, but signed by nobody. */
const signed = (value: unknown) => `${encode64({ alg: "ES256" })}.${encode64(value)}.c2lnbmVk`;

interface FakePurchase {
  account?: string;
  status: number;
  end: number;
  renews: boolean;
  product?: string;
  app?: string;
  grace?: number;
  is_test?: boolean;
}

const appleKeys = await crypto.subtle.generateKey(
  { name: "ECDSA", namedCurve: "P-256" },
  true,
  ["sign", "verify"],
);
const pem = `-----BEGIN PRIVATE KEY-----\n${
  btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("pkcs8", appleKeys.privateKey))))
}\n-----END PRIVATE KEY-----`;

/** Answers like Apple, as far as we use it. */
const fakeApple = (now: () => number) => {
  const purchases = new Map<string, FakePurchase>();
  const passes: string[] = [];
  const asked: string[] = [];
  const state = { isDown: false };
  const send = ((input: string, init: RequestInit) => {
    const { host, pathname } = new URL(input);
    asked.push(host);
    passes.push(new Headers(init.headers).get("Authorization")!.replace("Bearer ", ""));
    if (state.isDown) return Promise.resolve(new Response("busy", { status: 503 }));
    const id = pathname.split("/").at(-1)!;
    const found = purchases.get(id);
    if (!found || !!found.is_test !== host.includes("sandbox"))
      return Promise.resolve(Response.json({ errorCode: 4040010 }, { status: 404 }));
    const { account, status, end, renews, grace, product = PRODUCT, app = "app.test" } = found;
    const lastTransactions = [{
      originalTransactionId: id,
      status,
      signedTransactionInfo: signed({
        bundleId: app,
        productId: product,
        originalTransactionId: id,
        appAccountToken: account,
        expiresDate: end,
      }),
      signedRenewalInfo: signed({ autoRenewStatus: renews ? 1 : 0, gracePeriodExpiresDate: grace }),
    }];
    return Promise.resolve(Response.json({ data: [{ lastTransactions }] }));
  }) as typeof fetch;
  const key = { app: "app.test", issuer: "issuer", id: "KEY", secret: pem };
  return { purchases, passes, asked, state, apple: createApple(key, send, now) };
};

const setUp = ({ key = "sk_test_1", is_live = false, sells = true } = {}) => {
  let time = START;
  const now = () => time;
  const fake = fakeStripe(now);
  const { apple, ...atApple } = fakeApple(now);
  const bought: ApplePurchase[] = [];
  const accounts = new Set(["ann", "bob", "cat"]);
  const flags = { is_on: true, is_live };
  const free = new Map<string, string>();
  const payments: Payment[] = [];
  const gifts: Gift[] = [];
  const codes: GroupCode[] = [];
  let setup: { keyHash: string; setup: Setup } | null = null;
  const find = (test: (payment: Payment) => boolean) =>
    Promise.resolve(structuredClone(payments.find(test) ?? null));
  const store: Store = {
    userId: (request) => Promise.resolve(request.headers.get("Authorization")),
    membership: (user: string | null): Promise<Membership> => {
      const paid_until = [...payments, ...bought].filter((x) => user && x.account_id === user)
        .map((x) => x.paid_until ?? "").sort().at(-1) || null;
      return Promise.resolve({
        ...flags,
        free_until: free.get(user ?? "") ?? null,
        paid_until: paid_until && Date.parse(paid_until) > time ? paid_until : null,
        is_owner: user === "owner",
        prints_locked: false,
      });
    },
    payment: (user) => find((x) => x.account_id === user),
    addPayment: (user) => {
      if (!payments.some((x) => x.account_id === user)) {
        payments.push({
          id: `row ${payments.length}`,
          account_id: user,
          customer: null,
          checkout: null,
          subscription: null,
          status: null,
          paid_until: null,
          renews_at: null,
          ends_at: null,
        });
      }
      return find((x) => x.account_id === user) as Promise<Payment>;
    },
    paymentOf: (customer) => find((x) => x.customer === customer),
    changePayment: (id, values) =>
      Promise.resolve(void Object.assign(payments.find((x) => x.id === id)!, values)),
    latePayments: (now) =>
      Promise.resolve(
        payments.filter((x) =>
          x.account_id && ["active", "past_due"].includes(x.status ?? "") && x.renews_at! < now
        ),
      ),
    lostPayments: () => Promise.resolve(payments.filter((x) => !x.account_id)),
    removePayment: (id) =>
      Promise.resolve(void payments.splice(payments.findIndex((x) => x.id === id), 1)),
    applePurchase: (id) => Promise.resolve(bought.find((x) => x.id === id) ?? null),
    applePurchases: (user) => Promise.resolve(bought.filter((x) => x.account_id === user)),
    saveApplePurchase: (purchase) => {
      bought.splice(0, bought.length, ...bought.filter((x) => x.id !== purchase.id), purchase);
      return Promise.resolve();
    },
    lateApplePurchases: (now) =>
      Promise.resolve(
        bought.filter((x) => ["active", "past_due"].includes(x.status) && x.renews_at! < now),
      ),
    isAccount: (id) => Promise.resolve(accounts.has(id)),
    payerEmail: (user) => Promise.resolve(`${user}@example.com`),
    setup: (keyHash) => Promise.resolve(setup?.keyHash === keyHash ? setup.setup : null),
    saveSetup: (keyHash, made) => Promise.resolve(void (setup = { keyHash, setup: made })),
    gifts: () => Promise.resolve([...gifts]),
    give: (gift) => {
      gifts.splice(0, gifts.length, ...gifts.filter((x) => x.email !== gift.email), gift);
      return Promise.resolve();
    },
    stopGift: (email) =>
      Promise.resolve(void gifts.splice(0, gifts.length, ...gifts.filter((x) => x.email !== email))),
    forgetGifts: (before) =>
      Promise.resolve(
        void gifts.splice(0, gifts.length, ...gifts.filter((x) => x.free_until >= before)),
      ),
    codes: () => Promise.resolve([...codes]),
    addCode: (code) => Promise.resolve(void codes.push({ ...code, used: 0 })),
    stopCode: (code, free_until) =>
      Promise.resolve(void Object.assign(codes.find((x) => x.code === code) ?? {}, { free_until })),
  };
  const handle = createHandler(store, key ? createStripe(key, fake.send) : null, sells ? apple : null, HOOK, now);
  /** As Stripe writes it: https://docs.stripe.com/webhooks#verify-manually */
  const sign = async (body: string, secret: string, at = time) => {
    const encode = (text: string) => new TextEncoder().encode(text);
    const algorithm = { name: "HMAC", hash: "SHA-256" };
    const key = await crypto.subtle.importKey("raw", encode(secret), algorithm, false, ["sign"]);
    const seconds = Math.floor(at / 1000);
    const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encode(`${seconds}.${body}`)));
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `t=${seconds},v1=${"0".repeat(64)},v1=${hex},v0=${hex},payload=1`;
  };
  /** A message from Stripe. */
  const tell = async (object: unknown, signature?: string) => {
    const body = JSON.stringify({ data: { object } });
    const headers = {
      "Stripe-Signature": signature ?? await sign(body, setup?.setup.hook?.secret ?? "none"),
    };
    return (await handle(new Request(HOOK, { method: "POST", headers, body }))).status;
  };
  const call = async (user: string | null, path: string, body?: unknown, origin?: string) => {
    const response = await handle(
      new Request(`https://x.test/functions/v1/membership${path}`, {
        method: body ? "POST" : "GET",
        headers: { ...(user && { Authorization: user }), ...(origin && { Origin: origin }) },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    return { status: response.status, body: await response.json() };
  };
  const checkout = (user: string) => call(user, "/checkout", ORDER);
  return {
    ...fake,
    atApple,
    bought,
    accounts,
    call,
    checkout,
    codes,
    sign,
    tell,
    forgetHook: () => setup!.setup.hook = null,
    flags,
    free,
    gifts,
    payments,
    /** Signs up and pays. */
    join: async (user: string) => {
      const subscription = fake.pay((await checkout(user)).body.url);
      await call(user, "/check", {});
      return subscription;
    },
    member: async (user: string) => !!(await store.membership(user)).paid_until,
    wait: (days: number) => time += days * DAY,
  };
};

const quietly = async <T>(work: () => Promise<T>) => {
  const { error, warn } = console;
  console.error = console.warn = () => {};
  try {
    return await work();
  } finally {
    Object.assign(console, { error, warn });
  }
};

Deno.test("writes nested values the way Stripe reads them", () => {
  same(
    decodeURIComponent(toForm({ a: [{ b: 1 }], c: { d: true } }).toString()),
    "a[0][b]=1&c[d]=true",
  );
});

Deno.test("takes a payment and gives the membership", async () => {
  const { call, checkout, customers, hooks, member, pay, payments, portals, requests } = setUp();
  same((await call(null, "/check", {})).status, 401);
  same((await call("ann", "/checkout", { ...ORDER, plan: "free" })).status, 422);
  // Nobody pays without agreeing first.
  for (const terms of [undefined, true, "yes"])
    same((await call("ann", "/checkout", { plan: "month", terms })).status, 422);
  same(requests.length, 0);
  const { url } = (await checkout("ann")).body;
  // Another tap gives the same page.
  same((await checkout("ann")).body.url, url);
  same([customers.size, hooks.map((hook) => hook.url), portals.length], [1, [HOOK], 1]);
  same([...customers.values()][0].get("email"), "ann@example.com");

  const { form } = requests.find((x) => x.route === "POST checkout/sessions")!;
  same(
    ["mode", "line_items[0][quantity]", "success_url"].map((name) => form.get(name)),
    ["subscription", "1", "https://numblitz.app/membership?from=stripe"],
  );
  same(form.get("subscription_data[metadata][terms]"), ORDER.terms);
  same(payments[0], { ...payments[0], agreed_at: new Date(START).toISOString(), agreed_terms: ORDER.terms });
  same(requests.find((x) => x.route === "POST prices")!.form.get("unit_amount"), "1000");

  await call("ann", "/check", {});
  same(await member("ann"), false);
  pay(url);
  const { payment } = (await call("ann", "/check", {})).body;
  same(await member("ann"), true);
  same(
    [payment.failed, payment.ends_at, payment.renews_at],
    [false, null, new Date(START + 31 * DAY).toISOString()],
  );
  same((await checkout("ann")).status, 409);
  same((await call("ann", "/manage", {})).status, 200);
  same((await call("bob", "/manage", {})).status, 404);
  await call("ann", "/manage", { cancel: true });
  same(
    requests.filter((x) => x.route === "POST billing_portal/sessions")
      .map((x) => x.form.get("flow_data[subscription_cancel][subscription]")),
    [null, payments[0].subscription],
  );
});

Deno.test("tells people who aren't signed in only whether memberships are open", async () => {
  const { call, flags, join } = setUp({ key: "sk_live_1", is_live: true });
  await join("ann");
  const { body } = await call(null, "");
  same([body.is_on, body.is_owner, body.free_until, body.payment], [true, false, null, null]);
  flags.is_on = false;
  same((await call(null, "")).body.is_on, false);
});

Deno.test("makes one page for two taps at once", async () => {
  const { checkout, customers, pages } = setUp();
  const both = await Promise.all([checkout("ann"), checkout("ann")]);
  same(both[0].body.url, both[1].body.url);
  same([customers.size, pages.size], [1, 1]);
});

Deno.test("sends people back only to our own websites", async () => {
  const { call, requests } = setUp();
  await call("ann", "/checkout", ORDER, "https://numblitz.shanthatos.dev");
  await call("bob", "/checkout", ORDER, "https://evil.test");
  await call("cat", "/checkout", ORDER, "https://numblitz--abc123.expo.app");
  await call("dan", "/checkout", ORDER, "https://evil--numblitz--abc123.expo.app");
  same(
    requests.filter((x) => x.route === "POST checkout/sessions").map((x) => x.form.get("cancel_url")),
    [
      "https://numblitz.shanthatos.dev/membership",
      "https://numblitz.app/membership",
      "https://numblitz--abc123.expo.app/membership",
      "https://numblitz.app/membership",
    ],
  );
});

Deno.test("charges nobody until the switch is on, and never mixes test and real money", async () => {
  for (const [key, is_on, is_live, status] of [
    ["sk_test_1", false, false, 403],
    ["sk_test_1", true, false, 200], // A tester.
    ["sk_test_1", true, true, 403],
    ["sk_live_1", false, false, 403],
    ["sk_live_1", true, false, 403],
    ["rk_live_1", true, false, 403],
    ["sk_live_1", true, true, 200],
    ["", true, true, 403],
  ] as const) {
    const { call, checkout, flags, requests } = setUp({ key });
    Object.assign(flags, { is_on, is_live });
    same([(await checkout("ann")).status, (await call("ann", "")).body.can_pay], [status, status === 200]);
    if (status !== 200) same(requests, []);
  }
});

Deno.test("renews, and ends when nobody pays", async () => {
  const { call, join, member, payments, tell, wait } = setUp();
  const subscription = await join("ann");
  const { customer } = subscription;
  // Stripe takes the payment within hours. Nobody is locked out until then.
  wait(32);
  same(await member("ann"), true);
  Object.assign(subscription, { start: subscription.end, end: subscription.end + 28 * DAY });
  await tell({ customer });
  same(payments[0].renews_at, new Date(START + 59 * DAY).toISOString());

  // The next payment fails. The new month has begun, but it isn't free.
  wait(28);
  Object.assign(subscription, {
    start: subscription.end,
    end: subscription.end + 31 * DAY,
    status: "past_due",
  });
  await tell({ customer });
  same((await call("ann", "")).body.payment.failed, true);
  same(await member("ann"), true);
  same((await call("ann", "/checkout", ORDER)).status, 409);
  wait(6);
  same(await member("ann"), false);
  // If Stripe is set to keep trying, another unpaid month gives no other week.
  wait(26);
  Object.assign(subscription, { start: subscription.end, end: subscription.end + 30 * DAY });
  await tell({ customer });
  same(await member("ann"), false);
  subscription.status = "canceled";
  await tell({ customer });
  same((await call("ann", "")).body.payment, null);
  // Then she can come back, as the same customer.
  same((await call("ann", "/checkout", ORDER)).status, 200);
});

Deno.test("keeps what was paid for after canceling", async () => {
  const { call, join, member, wait } = setUp();
  const subscription = await join("ann");
  subscription.cancels = true;
  const { payment } = (await call("ann", "/check", {})).body;
  same(payment.ends_at, new Date(START + 31 * DAY).toISOString());
  wait(30);
  same(await member("ann"), true);
  wait(1);
  same(await member("ann"), false);
});

Deno.test("believes nothing that a stranger says about a payment", async () => {
  const { call, checkout, member, requests, tell } = setUp();
  await checkout("ann");
  const before = requests.length;
  for (const object of [{ customer: "cus_999" }, { customer: "cus_1&x=1" }, { customer: 5 }, {}])
    same(await tell(object), 200);
  same(requests.length, before);
  const [customer] = setUpCustomer(requests);
  await tell({ customer, status: "active" });
  same(await member("ann"), false);
});

const setUpCustomer = (requests: { route: string; form: URLSearchParams }[]) =>
  requests.flatMap(({ route, form }) =>
    route === "POST checkout/sessions" ? [form.get("customer")!] : []
  );

Deno.test("stops the payments of a deleted account", async () => {
  const { call, checkout, customers, join, pages, payments, state, subscriptions } = setUp();
  await join("ann");
  await checkout("bob");
  payments.forEach((payment) => payment.account_id = null);
  // If Stripe is down, the next hour tries again.
  state.isDown = true;
  await quietly(() => call(null, "/chores", {}));
  same(payments.length, 2);
  state.isDown = false;
  same((await call(null, "/chores", {})).status, 200);
  same([payments.length, customers.size], [0, 0]);
  ok([...subscriptions.values()].every((x) => x.status === "canceled"));
  ok([...pages.values()].every((x) => x.status !== "open"));
});

Deno.test("ends a membership when the bank is asked for the money back", async () => {
  const { join, member, state, tell } = setUp();
  const [ann, bob] = [await join("ann"), await join("bob")];
  state.disputes = ann.customer;
  // Only Stripe says whose payment it is.
  await tell({ id: "dp_1", customer: bob.customer });
  same([ann.status, bob.status], ["canceled", "active"]);
  same([await member("ann"), await member("bob")], [false, true]);
  await quietly(() => tell({ id: "dp_2" }));
  same(bob.status, "active");
});

Deno.test("ends it too when the bank's news comes before the payment's", async () => {
  const { checkout, member, pay, payments, state, tell } = setUp();
  const { body } = await checkout("ann");
  state.disputes = payments[0].customer!;
  // Nobody has paid yet, so Stripe has to tell us again.
  same(await quietly(() => tell({ id: "dp_1" })), 500);
  const subscription = pay(body.url);
  same(await tell({ id: "dp_1" }), 200);
  same([subscription.status, payments[0].status], ["canceled", "canceled"]);
  same(await member("ann"), false);
});

Deno.test("lets someone come back within the hour", async () => {
  const { call, checkout, join, payments, subscriptions } = setUp();
  (await join("ann")).status = "canceled";
  await call("ann", "/check", {});
  same(payments[0].status, "canceled");
  await join("ann");
  same([...subscriptions.values()].map((x) => x.status), ["canceled", "active"]);
  same((await checkout("ann")).status, 409);
});

Deno.test("asks again about a payment when Stripe's message got lost", async () => {
  const { call, join, payments, wait } = setUp();
  const subscription = await join("ann");
  wait(32);
  Object.assign(subscription, { start: subscription.end, end: subscription.end + 28 * DAY });
  await call(null, "/chores", {});
  same(payments[0].renews_at, new Date(START + 59 * DAY).toISOString());
});

Deno.test("sets Stripe up once, and again for another key", async () => {
  const { call, hooks, portals, requests } = setUp();
  for (let i = 0; i < 3; i++) await call(null, "/chores", {});
  same([hooks.length, portals.length], [1, 1]);
  same(requests.filter((x) => x.route === "POST prices").length, 1);
});

Deno.test("listens only to what Stripe signed", async () => {
  const { hooks, join, member, sign, tell } = setUp();
  const subscription = await join("ann");
  subscription.status = "canceled";
  const object = { customer: subscription.customer };
  const body = JSON.stringify({ data: { object } });
  const [{ secret }] = hooks;
  const old = await sign(body, secret, START - 6 * 60_000);
  for (const signature of ["", "t=1,v1=", old, await sign(body, "whsec_other"), await sign("{}", secret)])
    same(await tell(object, signature), 400);
  same(await member("ann"), true);
  same(await tell(object), 200);
  same(await member("ann"), false);
  // Made with OpenSSL, not with this code.
  const known = "t=1798765432,v1=51c7c18311f7b5dd9892e78d46e9e0b165479beb1c96fc16aeb60fd1bd076463";
  same(await isSigned('{"id":"evt_1"}', known, "whsec_test", 1_798_765_432_000), true);
  same(await isSigned('{"id":"evt_2"}', known, "whsec_test", 1_798_765_432_000), false);
});

Deno.test("mends Stripe's messages when they are off or not ours", async () => {
  const { call, forgetHook, hooks, tell, wait } = setUp();
  await call(null, "/chores", {});
  const [first] = hooks;
  hooks.push({ ...first, id: "we_other", url: "https://other.test" });
  first.status = "disabled";
  wait(1);
  await call(null, "/chores", {});
  same(hooks.map((hook) => hook.id === "we_other" || hook.status === "enabled"), [true, true]);
  same([hooks.length, hooks.includes(first), await tell({})], [2, false, 200]);
  // A setup from before we saved the secret.
  forgetHook();
  same(await tell({}), 400);
  wait(1);
  await call(null, "/chores", {});
  same([hooks.length, await tell({})], [2, 200]);
});

Deno.test("asks again only when that can help", async () => {
  const { call, requests, state } = setUp();
  const stripe = createStripe("sk_test_1", (() => {
    requests.push({ route: "refused", form: new URLSearchParams(), once: null });
    return Promise.resolve(Response.json({ error: { type: "card_error" } }, { status: 402 }));
  }) as typeof fetch);
  same(await stripe.subscription("sub_1").catch(() => "refused"), "refused");
  same(requests.length, 1);
  state.isDown = true;
  same((await quietly(() => call("ann", "/checkout", ORDER))).status, 500);
  same(requests.length, 4);
});

Deno.test("lets only the owner give free access", async () => {
  const { call, codes, gifts, wait } = setUp({ key: "" });
  const gift = { email: " Teacher@School.org ", months: 2 };
  same([(await call("ann", "/give", gift)).status, (await call("ann", "/given")).status], [404, 404]);
  same((await call("owner", "/give", { ...gift, months: 13 })).status, 422);
  same((await call("owner", "/give", { ...gift, email: "teacher" })).status, 422);
  same((await call("owner", "/give", gift)).status, 200);
  same(gifts, [{ email: "teacher@school.org", free_until: "2027-03-16T15:00:00.000Z" }]);

  const group = { note: "Class of Ms. Lee", places: 30, months: 1 };
  const made = (await call("owner", "/give", group)).body.codes[0];
  ok(/^[A-HJKMNP-Z2-9]{8}$/.test(made.code));
  // Two taps must not make two codes.
  same((await call("owner", "/give", group)).status, 409);
  same((await call("owner", "/stop", { code: made.code })).body.codes, []);
  same(codes.length, 1);
  same((await call("owner", "/stop", { email: "teacher@school.org" })).body.gifts, []);

  await call("owner", "/give", gift);
  wait(80);
  await call(null, "/chores", {});
  same([(await call("owner", "/given")).body.gifts, gifts.length], [[], 1]);
  wait(20);
  await call(null, "/chores", {});
  same(gifts, []);
});

Deno.test("never charges someone who has the membership for free", async () => {
  const { checkout, free, requests } = setUp();
  free.set("ann", new Date(START + DAY).toISOString());
  same([(await checkout("ann")).status, requests.length], [409, 0]);
});

Deno.test("gives the membership for a purchase in the iPhone app", async () => {
  const { atApple, bought, call, checkout, member } = setUp();
  atApple.purchases.set("100", { account: "ann", status: 1, end: START + 30 * DAY, renews: true });
  same((await call(null, "/apple", { transaction: "100" })).status, 401);
  for (const transaction of [undefined, 100, "", "1/../2", "x"])
    same((await call("ann", "/apple", { transaction })).status, 422);
  same((await call("ann", "/apple", { transaction: "999" })).status, 404);
  same([atApple.asked, bought], [["api.storekit.apple.com", "api.storekit-sandbox.apple.com"], []]);

  const { status, body } = await call("ann", "/apple", { transaction: "100" });
  same([status, body.can_buy, body.payment], [200, true, {
    by: "apple",
    failed: false,
    paid_until: new Date(START + 33 * DAY).toISOString(),
    renews_at: new Date(START + 30 * DAY).toISOString(),
    ends_at: null,
  }]);
  same(await member("ann"), true);
  // Nobody pays twice, and only Apple can cancel it.
  same([(await checkout("ann")).status, (await call("ann", "/manage", {})).status], [409, 409]);

  // Apple takes only a pass that our key signed.
  const [head, claims, signature] = atApple.passes[0].split(".");
  const read = (text: string) => atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  same(JSON.parse(read(head)), { alg: "ES256", kid: "KEY", typ: "JWT" });
  same(JSON.parse(read(claims)), {
    iss: "issuer",
    iat: START / 1000,
    exp: START / 1000 + 300,
    aud: "appstoreconnect-v1",
    bid: "app.test",
  });
  ok(
    await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      appleKeys.publicKey,
      Uint8Array.from(read(signature), (x) => x.charCodeAt(0)),
      new TextEncoder().encode(`${head}.${claims}`),
    ),
  );
});

Deno.test("keeps a purchase with the account that bought it", async () => {
  const { accounts, atApple, bought, call, member } = setUp();
  const purchase = { account: "ANN", status: 1, end: START + 30 * DAY, renews: true };
  atApple.purchases.set("100", purchase);
  same((await call("bob", "/apple", { transaction: "100" })).status, 409);
  same([await member("ann"), await member("bob")], [true, false]);
  // Ann deletes the account, which deletes the row, and makes another one.
  bought.length = 0;
  accounts.delete("ann");
  same((await call("bob", "/apple", { transaction: "100" })).status, 200);
  same((await call("cat", "/apple", { transaction: "100" })).status, 409);
  same([await member("bob"), await member("cat")], [true, false]);
  // Something else, or from another app.
  atApple.purchases.set("200", { ...purchase, product: "other" });
  atApple.purchases.set("300", { ...purchase, app: "other.app" });
  for (const transaction of ["200", "300"])
    same((await call("cat", "/apple", { transaction })).status, 404);
});

Deno.test("hears from Apple about renewals, failures, cancellations and refunds", async () => {
  const { atApple, bought, call, member, wait } = setUp();
  const purchase: FakePurchase = { account: "ann", status: 1, end: START + 30 * DAY, renews: true };
  atApple.purchases.set("100", purchase);
  const notice = {
    signedPayload: signed({
      notificationType: "DID_RENEW",
      data: { signedTransactionInfo: signed({ originalTransactionId: "100" }) },
    }),
  };
  same(readNotice(notice), "100");
  const tell = async () => (await call(null, "/apple/notice", notice)).status;
  // It works even if the app was closed before it could tell us.
  same([await tell(), await member("ann")], [200, true]);
  for (const nonsense of [{}, { signedPayload: "x" }, { signedPayload: signed({}) }, { signedPayload: 1 }])
    same((await call(null, "/apple/notice", nonsense)).status, 200);

  // We heard nothing of the renewal, so the hourly job asks.
  wait(31);
  purchase.end += 31 * DAY;
  await call(null, "/chores", {});
  same(bought[0].renews_at, new Date(START + 61 * DAY).toISOString());

  // The next payment fails.
  wait(31);
  purchase.status = 3;
  await tell();
  same([(await call("ann", "")).body.payment.failed, await member("ann")], [true, true]);
  wait(7);
  same(await member("ann"), false);

  // Paid again, then canceled: the month that was paid stays.
  Object.assign(purchase, { status: 1, end: START + 99 * DAY, renews: false });
  await call("ann", "/check", {});
  same((await call("ann", "")).body.payment.ends_at, new Date(START + 99 * DAY).toISOString());
  same(await member("ann"), true);
  wait(31);
  same(await member("ann"), false);
  // Refunded.
  Object.assign(purchase, { status: 5, end: START + 200 * DAY });
  await tell();
  same([await member("ann"), (await call("ann", "")).body.payment], [false, null]);
});

Deno.test("takes test purchases of Apple's reviewers, and says when Apple is down", async () => {
  const { atApple, bought, call } = setUp();
  atApple.purchases.set("100", {
    account: "ann",
    status: 1,
    end: START + DAY / 288,
    renews: true,
    is_test: true,
  });
  same((await call("ann", "/apple", { transaction: "100" })).status, 200);
  same(bought[0].is_test, true);
  atApple.state.isDown = true;
  same((await quietly(() => call("ann", "/apple", { transaction: "100" }))).status, 500);
});

Deno.test("sells nothing in the iPhone app without the key or the switch", async () => {
  const none = setUp({ sells: false });
  same((await none.call("ann", "")).body.can_buy, false);
  same((await none.call("ann", "/apple", { transaction: "100" })).status, 403);
  same((await none.call(null, "/apple/notice", { signedPayload: "x" })).status, 200);
  const off = setUp();
  off.flags.is_on = false;
  same((await off.call("ann", "")).body.can_buy, false);
});
