// Only on the test copy: lets a month pass at Stripe, to see a membership renew or fail to. Whoever is
// signed in changes only their own payments.
//
//   POST { "do": "start" }                before paying: their payments follow a clock of their own
//   POST { "do": "card", "works": false } the next payments are refused, or work again
//   POST { "do": "pass", "days": 32 }     time passes, and Stripe does what is due

import { createRest } from "../functions/contest/rest.ts";
import { createStore } from "../functions/membership/store.ts";
import { toForm } from "../functions/membership/stripe.ts";
import { copyUrl } from "./guard.ts";

const DAY = 86_400;
/** Stripe's made-up cards. */
const CARDS = { works: "pm_card_visa", fails: "pm_card_chargeCustomerFail" };

const url = copyUrl();
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const stripeKey = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const store = createStore(url, serviceKey);
const { userId } = createRest(url, serviceKey);

const ask = async <T>(path: string, values?: Parameters<typeof toForm>[0]): Promise<T> => {
  if (!/^[a-z]+_test_/.test(stripeKey)) throw new Error("only with a test key");
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: values ? "POST" : "GET",
    headers: { Authorization: `Bearer ${stripeKey}` },
    body: values && toForm(values),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(`${path}: ${body.error?.message ?? response.status}`);
  return body as T;
};

interface Clock {
  id: string;
  frozen_time: number;
  status: string;
}

const start = async (user: string) => {
  const payment = await store.addPayment(user);
  if (payment.customer) throw new Error("this account has paid or tried to already: take a new one");
  const clock = await ask<Clock>("test_helpers/test_clocks", {
    name: user,
    frozen_time: Math.floor(Date.now() / 1000),
  });
  const { id } = await ask<{ id: string }>("customers", {
    email: (await store.payerEmail(user)) ?? "",
    test_clock: clock.id,
    metadata: { account: user },
  });
  await store.changePayment(payment.id, { customer: id });
  return { clock: clock.id, customer: id };
};

const mine = async (user: string) => {
  const payment = await store.payment(user);
  if (!payment?.customer) throw new Error("start first");
  return { ...payment, customer: payment.customer };
};

const setCard = async (user: string, works: boolean) => {
  const { customer, subscription } = await mine(user);
  const { id } = await ask<{ id: string }>(
    `payment_methods/${works ? CARDS.works : CARDS.fails}/attach`,
    { customer },
  );
  await ask(`customers/${customer}`, { invoice_settings: { default_payment_method: id } });
  if (subscription) await ask(`subscriptions/${subscription}`, { default_payment_method: id });
  return { works };
};

const pass = async (user: string, days: number) => {
  if (!(days > 0 && days <= 60)) throw new Error("1 to 60 days at once");
  const { customer } = await mine(user);
  const { test_clock } = await ask<{ test_clock: string | null }>(`customers/${customer}`);
  if (!test_clock) throw new Error("start before paying");
  const path = `test_helpers/test_clocks/${test_clock}`;
  let clock = await ask<Clock>(path);
  clock = await ask<Clock>(`${path}/advance`, {
    frozen_time: clock.frozen_time + Math.round(days * DAY),
  });
  for (let tries = 0; clock.status === "advancing" && tries < 40; tries++) {
    await new Promise((done) => setTimeout(done, 1500));
    clock = await ask<Clock>(path);
  }
  return { status: clock.status, now: new Date(clock.frozen_time * 1000).toISOString() };
};

Deno.serve(async (request) => {
  try {
    const user = await userId(request);
    if (!user || request.method !== "POST")
      return Response.json({ error: "Sign in first" }, { status: 401 });
    const body = await request.json();
    if (body.do === "start") return Response.json(await start(user));
    if (body.do === "card") return Response.json(await setCard(user, body.works === true));
    if (body.do === "pass") return Response.json(await pass(user, Number(body.days)));
    return Response.json({ error: "start, card or pass" }, { status: 422 });
  } catch (error) {
    return Response.json({ error: String(error) }, { status: 400 });
  }
});
