// The few parts of Stripe that the membership needs. Families pay and cancel on Stripe's own pages, so
// no card number ever reaches us.

import { retry } from "../problems/retry.ts";

/** What this code was written for. Stripe keeps answering in this form. */
const VERSION = "2026-09-30.endive";

/** Everything that can be bought. Another plan, such as a yearly one, is one more line. */
export const PLANS = { month: { cents: 1000, interval: "month" } } as const;
export type Plan = keyof typeof PLANS;

/** The events that make us look at a payment again. */
export const EVENTS = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  // These come with the ones above, in case one of those gets lost.
  "invoice.paid",
  "invoice.payment_failed",
  "charge.dispute.created",
];

export interface Subscription {
  id: string;
  status: string;
  cancel_at: number | null;
  cancel_at_period_end: boolean;
  items: { data: { current_period_start: number; current_period_end: number }[] };
}

export interface Dispute {
  charge: { customer: string | null };
}

export interface Checkout {
  id: string;
  status: "open" | "complete" | "expired";
  url: string | null;
  subscription: string | null;
}

/** Where Stripe sends its messages. It signs them with `secret`, which it tells only once. */
export interface Hook {
  id: string;
  secret: string;
}

/** What we made at Stripe once, and use for everyone. */
export interface Setup {
  prices: Record<Plan, string>;
  portal: string;
  /** Null in a setup from before we checked the signatures. */
  hook: Hook | null;
}

export interface Stripe {
  /** A test key takes no real money. */
  isTest: boolean;
  /** Names the key without giving it away. */
  keyHash(): Promise<string>;
  /** Makes what is missing: the prices, the page to cancel, and the messages to `hook`. */
  setUp(hook: string): Promise<Setup>;
  /** Replaces the messages to `url` if Stripe turned them off, or if they aren't as we need them. */
  tendHook(url: string, saved: Hook | null): Promise<Hook>;
  addCustomer(account: string, email: string | null): Promise<string>;
  /** Also ends the payments at once. */
  deleteCustomer(id: string): Promise<void>;
  /** The same `key` gives the same page again, so two taps can't make two. */
  openCheckout(
    order: {
      customer: string;
      account: string;
      price: string;
      /** The version of the terms that the parent agreed to. */
      terms: string;
      page: string;
      key: string;
    },
  ): Promise<Checkout>;
  checkout(id: string): Promise<Checkout>;
  expireCheckout(id: string): Promise<void>;
  subscription(id: string): Promise<Subscription>;
  /** Ends it at once. */
  cancel(id: string): Promise<void>;
  dispute(id: string): Promise<Dispute>;
  /** The address of the page to change the card and see receipts, or to cancel `cancels`. */
  manage(
    order: { customer: string; portal: string; page: string; cancels: string | null },
  ): Promise<string>;
}

class StripeError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** An older message could be one that somebody recorded and sends again. */
const SIGNATURE_MS = 5 * 60_000;

/** Whether Stripe wrote this message: https://docs.stripe.com/webhooks#verify-manually */
export const isSigned = async (body: string, header: string, secret: string, now: number) => {
  const parts = header.split(",").map((part) => part.trim().split("="));
  const time = parts.find(([name]) => name === "t")?.[1] ?? "";
  if (!/^\d+$/.test(time) || Math.abs(now - Number(time) * 1000) > SIGNATURE_MS) return false;
  const encode = (text: string) => new TextEncoder().encode(text);
  const key = await crypto.subtle.importKey(
    "raw",
    encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  // There are two while the secret is being changed.
  for (const [name, hex = ""] of parts) {
    if (name !== "v1" || !/^[0-9a-f]{64}$/.test(hex)) continue;
    const signature = Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16));
    if (await crypto.subtle.verify("HMAC", key, signature, encode(`${time}.${body}`))) return true;
  }
  return false;
};

type Value = string | number | boolean | Value[] | { [key: string]: Value };

/** `{ a: { b: [1] } }` becomes `a[b][0]=1`. */
export const toForm = (values: Record<string, Value>) => {
  const form = new URLSearchParams();
  const add = (name: string, value: Value) => {
    if (typeof value !== "object") return form.append(name, String(value));
    for (const [key, inner] of Object.entries(value)) add(`${name}[${key}]`, inner);
  };
  for (const [name, value] of Object.entries(values)) add(name, value);
  return form;
};

export const createStripe = (key: string, send: typeof fetch = fetch): Stripe => {
  const isTest = !/^[a-z]+_live_/.test(key);

  /** Without `once`, only for requests that can be sent twice without harm. */
  const ask = async <T>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    values: Record<string, Value> = {},
    once?: string,
  ) => {
    const answer = await retry(async () => {
      const form = toForm(values);
      const response = await send(
        `https://api.stripe.com/v1/${path}${method === "GET" && form.size ? `?${form}` : ""}`,
        {
          method,
          headers: {
            Authorization: `Bearer ${key}`,
            "Stripe-Version": VERSION,
            ...(once && { "Idempotency-Key": once }),
          },
          body: method === "POST" ? form : undefined,
          signal: AbortSignal.timeout(10_000),
        },
      );
      const body = (await response.json()) as T & { error?: { code?: string; type?: string } };
      if (!response.ok) {
        const { code, type } = body.error ?? {};
        const error = new StripeError(
          response.status,
          `${method} ${path}: ${response.status} ${code ?? type}`,
        );
        // Asking again helps when Stripe is busy or down, but not when it says no.
        if (response.status >= 500 || [409, 429].includes(response.status)) throw error;
        return error;
      }
      return body;
    });
    if (answer instanceof StripeError) throw answer;
    return answer;
  };

  const list = async <T>(path: string, values: Record<string, Value> = {}) =>
    (await ask<{ data: T[] }>("GET", path, { limit: 100, ...values })).data;

  const setPrice = async (plan: Plan) => {
    const { cents, interval } = PLANS[plan];
    // Changing the amount makes a new price. Those who pay already keep the old one.
    const lookup_key = `membership-${plan}-${cents}`;
    const [found] = await list<{ id: string }>("prices", { lookup_keys: [lookup_key], active: true });
    const { id } = found ?? (await ask<{ id: string }>("POST", "prices", {
      currency: "usd",
      unit_amount: cents,
      recurring: { interval },
      // So that a family pays exactly this, even if we must add sales tax one day.
      tax_behavior: "inclusive",
      lookup_key,
      product_data: { name: "NumBlitz membership" },
    }, lookup_key));
    return id;
  };

  const setPortal = async () => {
    const name = "NumBlitz";
    const all = await list<{ id: string; name: string | null }>("billing_portal/configurations", {
      active: true,
    });
    const found = all.find((x) => x.name === name);
    const { id } = found ?? (await ask<{ id: string }>("POST", "billing_portal/configurations", {
      name,
      features: {
        invoice_history: { enabled: true },
        payment_method_update: { enabled: true },
        customer_update: { enabled: true, allowed_updates: ["email"] },
        // They keep what they paid for.
        subscription_cancel: { enabled: true, mode: "at_period_end" },
      },
    }, "membership-portal"));
    return id;
  };

  const tendHook = async (url: string, saved: Hook | null): Promise<Hook> => {
    const ours = (await list<{
      id: string;
      url: string;
      status: string;
      enabled_events: string[];
      api_version: string | null;
    }>("webhook_endpoints")).filter((hook) => hook.url === url);
    const isRight = ours.some((hook) =>
      hook.id === saved?.id && hook.status === "enabled" && hook.api_version === VERSION &&
      hook.enabled_events.length === EVENTS.length &&
      EVENTS.every((event) => hook.enabled_events.includes(event))
    );
    // Without a key for `once`: after a deletion, it would give the deleted one again.
    const { id, secret } = saved && isRight ? saved : await ask<Hook>("POST", "webhook_endpoints", {
      url,
      enabled_events: EVENTS,
      api_version: VERSION,
    });
    for (const old of ours) if (old.id !== id) await ask("DELETE", `webhook_endpoints/${old.id}`);
    return { id, secret };
  };

  return {
    isTest,
    async keyHash() {
      const bytes = new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)),
      );
      return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    },
    async setUp(hook) {
      const [month, portal, made] = await Promise.all([
        setPrice("month"),
        setPortal(),
        tendHook(hook, null),
      ]);
      return { prices: { month }, portal, hook: made };
    },
    tendHook,
    addCustomer: async (account, email) =>
      (await ask<{ id: string }>(
        "POST",
        "customers",
        { ...(email && { email }), metadata: { account } },
        `customer-${account}`,
      )).id,
    async deleteCustomer(id) {
      try {
        await ask("DELETE", `customers/${id}`);
      } catch (error) {
        // It is gone already.
        if (!(error instanceof StripeError && error.status === 404)) throw error;
      }
    },
    openCheckout: ({ customer, account, price, terms, page, key }) =>
      ask<Checkout>("POST", "checkout/sessions", {
        mode: "subscription",
        customer,
        client_reference_id: account,
        line_items: [{ price, quantity: 1 }],
        // Banks that take days to pay would leave families waiting. Apple Pay and Google Pay are cards.
        allowed_payment_method_types: ["card"],
        // Stripe's own wallet would ask for a phone number and offer to pay by bank.
        wallet_options: { link: { display: "never" } },
        subscription_data: { metadata: { account, terms } },
        custom_text: {
          submit: {
            message: "$10 a month for one student. It renews every month until you cancel. " +
              "Cancel any time on your profile page.",
          },
        },
        success_url: `${page}?from=stripe`,
        cancel_url: page,
      }, key),
    checkout: (id) => ask<Checkout>("GET", `checkout/sessions/${id}`),
    async expireCheckout(id) {
      try {
        await ask("POST", `checkout/sessions/${id}/expire`);
      } catch (error) {
        // It was paid or has ended already.
        if (!(error instanceof StripeError && [400, 404].includes(error.status))) throw error;
      }
    },
    subscription: (id) => ask<Subscription>("GET", `subscriptions/${id}`),
    async cancel(id) {
      try {
        await ask("DELETE", `subscriptions/${id}`);
      } catch (error) {
        // It has ended already.
        if (!(error instanceof StripeError && error.status === 404)) throw error;
      }
    },
    dispute: (id) => ask<Dispute>("GET", `disputes/${id}`, { expand: ["charge"] }),
    manage: async ({ customer, portal, page, cancels }) =>
      (await ask<{ url: string }>("POST", "billing_portal/sessions", {
        customer,
        configuration: portal,
        return_url: page,
        ...(cancels !== null && {
          flow_data: {
            type: "subscription_cancel",
            subscription_cancel: { subscription: cancels },
            after_completion: { type: "redirect", redirect: { return_url: page } },
          },
        }),
      })).url,
  };
};
