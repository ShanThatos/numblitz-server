// The membership API: paying through Stripe or Apple, and free access given by the owner.
//
//   GET  /membership              what the account has, and whether it can pay. Without a sign-in it
//                                 says only whether memberships are open
//   POST /membership/checkout { plan, terms }   the address of Stripe's page to pay. `terms` is the
//                                 version of the terms that the parent just agreed to
//   POST /membership/manage { cancel }   the address of Stripe's page to change the card and see
//                                 receipts, or to cancel
//   POST /membership/check        looks at the payment again, after someone comes back from Stripe
//   POST /membership/stripe       Stripe says that something changed
//   POST /membership/apple { transaction }   the iPhone app sold a membership, or found an older one
//   POST /membership/apple/notice Apple says that something changed
//   POST /membership/chores       an hourly job: ends the payments of deleted accounts, and more
//   GET  /membership/given        for the owner: who has free access
//   POST /membership/give { email, months }           for the owner: free access for one person
//   POST /membership/give { note, places, months }    for the owner: a code for a group
//   POST /membership/stop { email } or { code }       for the owner: ends it
//
// `stripe`, `apple/notice` and `chores` need no sign-in. `stripe` takes only messages that Stripe signed.
// All believe nothing they are told: they only make us ask Stripe or Apple itself. Whether paying is on
// at all is in the database: see the migration `add_memberships` in numblitz-app.

import type { Membership } from "../contest/handler.ts";
import { secureRandomInt } from "../problems/random.ts";
import { type Apple, isTransaction, type Purchase, readNotice } from "./apple.ts";
import { isSigned, type Plan, PLANS, type Setup, type Stripe, type Subscription } from "./stripe.ts";

const DAY_MS = 24 * 3_600_000;
/** After the paid month, so that nobody is locked out while Stripe takes the next payment. */
const RENEWAL_DAYS = 3;
/** After a payment failed. Meanwhile Stripe tries again, and emails the parent. */
const FAILED_DAYS = 7;
/** `chores` can be called by anyone, so it doesn't look at Stripe's messages each time. */
const TEND_MS = 30 * 60_000;
/** A deleted account's email must not stay for long. */
const KEEP_GIFTS_MS = 30 * DAY_MS;
const MOST_MONTHS = 12;
const MOST_PLACES = 500;
const AT_ONCE = 20;
/** No O, 0, I, 1 or L, which look alike. */
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const PAGE = "/membership";
/** The date of the terms, as in `app/terms.tsx` of numblitz-app. */
const TERMS = /^20\d\d-\d\d-\d\d$/;
/** Where Stripe may send people back to. The first one is for requests from elsewhere. */
const SITES = ["https://numblitz.app", "https://numblitz.shanthatos.dev"];
/** Our website before a release, which Expo gives an address of its own. */
const TEST_SITE = /^https:\/\/numblitz--[a-z0-9-]+\.expo\.app$/;

/** What we know about an account's payments. */
export interface Payment {
  id: string;
  /** Null once the account is deleted. */
  account_id: string | null;
  customer: string | null;
  checkout: string | null;
  subscription: string | null;
  status: string | null;
  paid_until: string | null;
  renews_at: string | null;
  ends_at: string | null;
}

/** What we know about a purchase in the iPhone app. An account can have more than one. */
export interface ApplePurchase {
  /** Apple's number of the first payment. */
  id: string;
  account_id: string;
  is_test: boolean;
  status: string;
  paid_until: string | null;
  renews_at: string | null;
  ends_at: string | null;
}

/** When the parent agreed to pay every month, and to which terms. */
interface Agreement {
  agreed_at: string;
  agreed_terms: string;
}

export interface Gift {
  email: string;
  free_until: string;
}

export interface GroupCode {
  code: string;
  note: string;
  free_until: string;
  places: number;
  used: number;
}

export interface Store {
  /** The account that sent the request, or null when it isn't signed in. */
  userId(request: Request): Promise<string | null>;
  /** For null, someone who isn't signed in, only the switches. */
  membership(user: string | null): Promise<Membership>;
  payment(user: string): Promise<Payment | null>;
  /** Makes the row if there is none. */
  addPayment(user: string): Promise<Payment>;
  paymentOf(customer: string): Promise<Payment | null>;
  changePayment(id: string, values: Partial<Omit<Payment, "id" | "account_id"> & Agreement>): Promise<void>;
  /** Payments that should have renewed or ended before this time, but we heard nothing. */
  latePayments(now: string, count: number): Promise<Payment[]>;
  /** Payments whose account was deleted. */
  lostPayments(count: number): Promise<Payment[]>;
  removePayment(id: string): Promise<void>;
  applePurchase(id: string): Promise<ApplePurchase | null>;
  /** The latest one first. */
  applePurchases(user: string): Promise<ApplePurchase[]>;
  saveApplePurchase(purchase: ApplePurchase): Promise<void>;
  /** Like `latePayments`. */
  lateApplePurchases(now: string, count: number): Promise<ApplePurchase[]>;
  isAccount(id: string): Promise<boolean>;
  /** Who pays: the parent's email from the sign-up, or else the account's. */
  payerEmail(user: string): Promise<string | null>;
  setup(keyHash: string): Promise<Setup | null>;
  saveSetup(keyHash: string, setup: Setup): Promise<void>;
  gifts(): Promise<Gift[]>;
  /** Replaces an earlier one. */
  give(gift: Gift): Promise<void>;
  stopGift(email: string): Promise<void>;
  /** Deletes those that ended before this time. */
  forgetGifts(before: string): Promise<void>;
  codes(): Promise<GroupCode[]>;
  addCode(code: Omit<GroupCode, "used">): Promise<void>;
  /** Nobody new can use it, and those who did lose the access. */
  stopCode(code: string, now: string): Promise<void>;
}

class Refusal extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-numblitz-app",
  "Cache-Control": "no-store",
};
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS });

const readBody = async (request: Request): Promise<Record<string, unknown>> => {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null) throw new Refusal(422, "The request can't be read");
  return body as Record<string, unknown>;
};

const readEmail = (value: unknown) => {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new Refusal(422, "Check the email address");
  return email;
};

const readNumber = (value: unknown, most: number, name: string) => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > most)
    throw new Refusal(422, `Pick 1 to ${most} ${name}`);
  return value;
};

const toDate = (seconds: number | null, days = 0) =>
  seconds === null ? null : new Date(seconds * 1000 + days * DAY_MS).toISOString();

/** What a subscription at Stripe means for us. */
export const readSubscription = ({ status, cancel_at, cancel_at_period_end, items }: Subscription) => {
  const [{ current_period_start: start, current_period_end: end }] = items.data;
  const ends = cancel_at ?? (cancel_at_period_end ? end : null);
  const paid_until = status === "active"
    ? toDate(ends ?? end, ends === null ? RENEWAL_DAYS : 0)
    // The new month has begun, but nobody paid for it.
    : status === "past_due"
    ? toDate(start, FAILED_DAYS)
    : null;
  return { status, paid_until, renews_at: toDate(end), ends_at: toDate(ends) };
};

/** What a purchase at Apple means for us. */
export const readPurchase = ({ status, end, grace_end, renews }: Purchase) => {
  const time = (at: number, days = 0) => new Date(at + days * DAY_MS).toISOString();
  return {
    status,
    paid_until: status === "active"
      ? time(end, renews ? RENEWAL_DAYS : 0)
      // As with Stripe, or longer if Apple promised more.
      : status === "past_due"
      ? time(Math.max(end + FAILED_DAYS * DAY_MS, grace_end ?? 0))
      : null,
    renews_at: time(end),
    ends_at: status === "active" && !renews ? time(end) : null,
  };
};

const isRunning = ({ status }: { status: string | null }) => status === "active" || status === "past_due";

const pageFor = (request: Request) => {
  const origin = request.headers.get("Origin") ?? "";
  return (SITES.includes(origin) || TEST_SITE.test(origin) ? origin : SITES[0]) + PAGE;
};

/** Without `stripe` and `apple` nobody can pay, but free access works. */
export const createHandler = (
  store: Store,
  stripe: Stripe | null,
  apple: Apple | null,
  hook: string,
  now: () => number = Date.now,
) => {
  const iso = (time = now()) => new Date(time).toISOString();

  /** The end of free access that starts now. */
  const inMonths = (months: number) => {
    const end = new Date(now());
    end.setUTCMonth(end.getUTCMonth() + months);
    return end.toISOString();
  };

  /** Real payments need the switch in the database. Testers can only pay with test cards. */
  const canPay = ({ is_on, is_live }: Membership) =>
    !!stripe && is_on && is_live === !stripe.isTest;

  const setupFor = async (stripe: Stripe) => {
    const keyHash = await stripe.keyHash();
    const saved = await store.setup(keyHash);
    if (saved) return saved;
    const made = await stripe.setUp(hook);
    await store.saveSetup(keyHash, made);
    return made;
  };

  /** Asks Stripe how a payment stands, and saves it. */
  const refresh = async (stripe: Stripe, payment: Payment): Promise<Payment> => {
    let { subscription, checkout } = payment;
    if (checkout) {
      const page = await stripe.checkout(checkout);
      if (page.status !== "open") checkout = null;
      subscription = page.subscription ?? subscription;
    }
    const values = {
      checkout,
      subscription,
      ...(subscription && readSubscription(await stripe.subscription(subscription))),
    };
    // Another month without paying doesn't give another week.
    if (
      values.status === "past_due" && payment.status === "past_due" &&
      subscription === payment.subscription && payment.paid_until! < values.paid_until!
    ) values.paid_until = payment.paid_until;
    await store.changePayment(payment.id, values);
    return { ...payment, ...values };
  };

  const show = async (user: string | null) => {
    const [membership, payment, purchases] = await Promise.all([
      store.membership(user),
      user === null ? null : store.payment(user),
      user === null ? [] : store.applePurchases(user),
    ]);
    const bought = purchases.find(isRunning);
    const running = payment && isRunning(payment) ? payment : bought;
    const { is_on, is_owner, prints_locked, free_until, paid_until } = membership;
    return {
      is_on,
      is_owner,
      prints_locked,
      free_until,
      can_pay: canPay(membership),
      /** Whether the iPhone app may sell it. */
      can_buy: !!apple && membership.is_on,
      is_test: !!stripe?.isTest,
      /** Null for those who don't pay. */
      payment: running
        ? {
          by: running === bought ? "apple" : "stripe",
          failed: running.status === "past_due",
          paid_until,
          renews_at: running.renews_at,
          ends_at: running.ends_at,
        }
        : null,
    };
  };

  const openCheckout = async (request: Request, user: string) => {
    const { plan, terms } = await readBody(request);
    if (typeof plan !== "string" || !Object.hasOwn(PLANS, plan)) throw new Refusal(422, "Pick a plan");
    if (typeof terms !== "string" || !TERMS.test(terms)) throw new Refusal(422, "Agree to the terms first");
    const membership = await store.membership(user);
    if (!stripe || !canPay(membership)) throw new Refusal(403, "Memberships aren't available yet");
    if (membership.free_until) throw new Refusal(409, "You already have a free membership");
    if ((await store.applePurchases(user)).some(isRunning))
      throw new Refusal(409, "You already have a membership from the iPhone app");

    let payment = await store.addPayment(user);
    if (payment.customer) payment = await refresh(stripe, payment);
    if (isRunning(payment)) throw new Refusal(409, "You already have a membership");
    await store.changePayment(payment.id, { agreed_at: iso(), agreed_terms: terms });
    if (payment.checkout) {
      const { url } = await stripe.checkout(payment.checkout);
      if (url) return { url };
    }
    if (!payment.customer) {
      payment.customer = await stripe.addCustomer(user, await store.payerEmail(user));
      await store.changePayment(payment.id, { customer: payment.customer });
    }
    const page = pageFor(request);
    const { prices } = await setupFor(stripe);
    const { id, url } = await stripe.openCheckout({
      customer: payment.customer,
      account: user,
      price: prices[plan as Plan],
      terms,
      page,
      // A new one each hour, and after an earlier membership, since an old page may have ended.
      key: [
        "checkout",
        payment.id,
        payment.subscription,
        plan,
        terms,
        new URL(page).host,
        Math.floor(now() / 3_600_000),
      ].join("-"),
    });
    await store.changePayment(payment.id, { checkout: id });
    return { url };
  };

  const manage = async (request: Request, user: string) => {
    const { cancel } = await readBody(request);
    const payment = await store.payment(user);
    if (!payment?.customer && (await store.applePurchases(user)).some(isRunning))
      throw new Refusal(409, "Apple takes this payment. Change or cancel it in your iPhone's settings");
    if (!stripe || !payment?.customer) throw new Refusal(404, "There are no payments on this account");
    const { portal } = await setupFor(stripe);
    const isEnding = !isRunning(payment) || payment.ends_at !== null;
    return {
      url: await stripe.manage({
        customer: payment.customer,
        portal,
        page: `${pageFor(request)}?from=stripe`,
        cancels: cancel === true && !isEnding ? payment.subscription : null,
      }),
    };
  };

  /** Asks Apple about a purchase, and saves it for the account that bought it. */
  const refreshApple = async (apple: Apple, transaction: string, user?: string) => {
    const purchase = await apple.purchase(transaction);
    if (!purchase) return null;
    const { id, account, is_test } = purchase;
    const saved = await store.applePurchase(id);
    // Someone who deleted their account and made another one brings their purchase along.
    const owner = saved?.account_id ?? (account && await store.isAccount(account) ? account : user);
    if (!owner) return null;
    await store.saveApplePurchase({ id, account_id: owner, is_test, ...readPurchase(purchase) });
    return owner;
  };

  const claim = async (request: Request, user: string) => {
    const { transaction } = await readBody(request);
    if (!isTransaction(transaction)) throw new Refusal(422, "This isn't a purchase");
    if (!apple) throw new Refusal(403, "Memberships aren't available yet");
    const owner = await refreshApple(apple, transaction, user);
    if (!owner) throw new Refusal(404, "Apple doesn't know this purchase");
    if (owner !== user)
      throw new Refusal(409, "This membership belongs to another NumBlitz account. Sign in to that one");
    return show(user);
  };

  /** For a purchase that nobody has an account for, it does nothing. */
  const hearApple = async (request: Request) => {
    const id = readNotice(await request.json().catch(() => null));
    if (apple && id) await refreshApple(apple, id);
    return { received: true };
  };

  const check = async (user: string) => {
    const payment = await store.payment(user);
    if (stripe && payment?.customer) await refresh(stripe, payment);
    if (apple)
      for (const { id } of (await store.applePurchases(user)).filter(isRunning))
        await refreshApple(apple, id);
    return show(user);
  };

  /** A parent who asks the bank for the money back doesn't want to pay again next month. */
  const endDisputed = async (stripe: Stripe, dispute: string) => {
    const { customer } = (await stripe.dispute(dispute)).charge;
    const payment = customer && await store.paymentOf(customer);
    if (!payment) return;
    // It can come before we have heard of the payment itself.
    const { subscription } = await refresh(stripe, payment);
    // Stripe tells us again after an error.
    if (!subscription) throw new Error("a disputed payment has no subscription yet");
    await stripe.cancel(subscription);
    await refresh(stripe, payment);
  };

  /** Only says whose payment to look at. For anyone we don't know, it does nothing. */
  const hear = async (request: Request) => {
    if (!stripe) return { received: true };
    const body = await request.text();
    const hook = (await store.setup(await stripe.keyHash()))?.hook;
    // Stripe sends it again later, also when we haven't saved the secret yet.
    if (!hook || !(await isSigned(body, request.headers.get("Stripe-Signature") ?? "", hook.secret, now())))
      throw new Refusal(400, "This isn't signed by Stripe");
    const event = JSON.parse(body) as { data?: { object?: Record<string, unknown> } };
    const { id, customer } = event.data?.object ?? {};
    if (typeof id === "string" && /^d[pu]_\w+$/.test(id)) await endDisputed(stripe, id);
    else if (typeof customer === "string" && /^cus_\w+$/.test(customer)) {
      const payment = await store.paymentOf(customer);
      if (payment?.account_id) await refresh(stripe, payment);
    }
    return { received: true };
  };

  let tendedAt = -Infinity;
  /** Stripe turns its messages off after days of errors, and a new release may need others. */
  const tendHook = async (stripe: Stripe, setup: Setup) => {
    if (now() - tendedAt < TEND_MS) return;
    tendedAt = now();
    const made = await stripe.tendHook(hook, setup.hook);
    if (made.id !== setup.hook?.id)
      await store.saveSetup(await stripe.keyHash(), { ...setup, hook: made });
  };

  const doChores = async () => {
    await store.forgetGifts(iso(now() - KEEP_GIFTS_MS));
    /** One that fails must not hold up the others. It is tried again in an hour. */
    const each = async <T>(payments: T[], work: (payment: T) => Promise<unknown>) => {
      for (const payment of payments) await work(payment).catch(console.error);
    };
    await each(await store.lostPayments(AT_ONCE), async ({ id, customer, checkout }) => {
      if (customer) {
        if (!stripe) throw new Error("a deleted account still pays, and the key of Stripe is missing");
        if (checkout) await stripe.expireCheckout(checkout);
        await stripe.deleteCustomer(customer);
      }
      await store.removePayment(id);
    });
    if (apple)
      await each(await store.lateApplePurchases(iso(), AT_ONCE), ({ id }) => refreshApple(apple, id));
    if (!stripe) return { done: true };
    const setup = await setupFor(stripe);
    await each(await store.latePayments(iso(), AT_ONCE), (payment) => refresh(stripe, payment));
    await tendHook(stripe, setup);
    return { done: true };
  };

  const given = async () => {
    const [gifts, codes] = await Promise.all([store.gifts(), store.codes()]);
    const isKept = ({ free_until }: { free_until: string }) => Date.parse(free_until) > now();
    return { gifts: gifts.filter(isKept), codes: codes.filter(isKept) };
  };

  const give = async (request: Request) => {
    const { email, note, places, months } = await readBody(request);
    const free_until = inMonths(readNumber(months, MOST_MONTHS, "months"));
    if (email !== undefined) {
      await store.give({ email: readEmail(email), free_until });
      return given();
    }
    const name = typeof note === "string" ? note.trim().slice(0, 100) : "";
    if (!name) throw new Refusal(422, "Say who the code is for");
    const count = readNumber(places, MOST_PLACES, "people");
    if ((await given()).codes.some((code) => code.note === name))
      throw new Refusal(409, "There is already a code with this name");
    const code = Array.from({ length: 8 }, () => CODE_LETTERS[secureRandomInt(CODE_LETTERS.length)]);
    await store.addCode({ code: code.join(""), note: name, places: count, free_until });
    return given();
  };

  const stop = async (request: Request) => {
    const { email, code } = await readBody(request);
    if (typeof code === "string" && /^[A-Z0-9]{8}$/.test(code)) await store.stopCode(code, iso());
    else await store.stopGift(readEmail(email));
    return given();
  };

  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") return new Response(null, { headers: HEADERS });
    const path = new URL(request.url).pathname
      .replace(/^\/(functions\/v1\/)?membership/, "").replace(/\/$/, "");
    const route = `${request.method} ${path}`;
    try {
      if (route === "POST /stripe") return reply(await hear(request));
      if (route === "POST /apple/notice") return reply(await hearApple(request));
      if (route === "POST /chores") return reply(await doChores());
      const user = await store.userId(request);
      if (route === "GET ") return reply(await show(user));
      if (!user) throw new Refusal(401, "Sign in first");
      if (route === "POST /checkout") return reply(await openCheckout(request, user));
      if (route === "POST /apple") return reply(await claim(request, user));
      if (route === "POST /manage") return reply(await manage(request, user));
      if (route === "POST /check") return reply(await check(user));
      if (["GET /given", "POST /give", "POST /stop"].includes(route)) {
        if (!(await store.membership(user)).is_owner) throw new Refusal(404, "Not Found");
        if (route === "GET /given") return reply(await given());
        return reply(await (route === "POST /give" ? give(request) : stop(request)));
      }
      throw new Refusal(404, "Not Found");
    } catch (error) {
      if (error instanceof Refusal) return reply({ detail: error.message }, error.status);
      console.error(route, error);
      return reply({ detail: "Internal Server Error" }, 500);
    }
  };
};
