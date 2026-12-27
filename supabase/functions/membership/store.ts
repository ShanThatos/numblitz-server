// Reads and writes memberships in Supabase, with the service key. handler.ts checks who may do what.

import type { Membership } from "../contest/handler.ts";
import { createRest } from "../contest/rest.ts";
import { retry } from "../problems/retry.ts";
import type { ApplePurchase, Gift, GroupCode, Payment, Store } from "./handler.ts";
import type { Setup } from "./stripe.ts";

const PAYMENTS =
  "memberships?select=id,account_id,customer,checkout,subscription,status,paid_until,renews_at,ends_at";
const PURCHASES = "apple_purchases?select=id,account_id,is_test,status,paid_until,renews_at,ends_at";

export const createStore = (supabaseUrl: string, serviceKey: string): Store => {
  const { send, read, readOne, change, remove, auth, userId } = createRest(supabaseUrl, serviceKey);
  const payment = (user: string) => readOne<Payment>(`${PAYMENTS}&account_id=eq.${user}`);
  /** Safe to repeat, because it leaves the same row. */
  const put = (path: string, body: unknown, resolution: "ignore" | "merge") =>
    retry(async () =>
      void (await send(path, { method: "POST", body, prefer: `resolution=${resolution}-duplicates` }))
    );
  const email = (address: string) => encodeURIComponent(address);

  return {
    userId,
    membership: async (user) => {
      const response = await retry(() =>
        send("rpc/membership_of", { method: "POST", body: { account: user } })
      );
      return ((await response.json()) as Membership[])[0];
    },
    payment,
    async addPayment(user) {
      await put("memberships?on_conflict=account_id", { account_id: user }, "ignore");
      const row = await payment(user);
      if (!row) throw new Error("the new membership is missing");
      return row;
    },
    paymentOf: (customer) => readOne<Payment>(`${PAYMENTS}&customer=eq.${customer}`),
    changePayment: (id, values) => change(`memberships?id=eq.${id}`, values),
    latePayments: (now, count) =>
      read<Payment>(
        `${PAYMENTS}&account_id=not.is.null&status=in.(active,past_due)&renews_at=lt.${now}` +
          `&order=renews_at&limit=${count}`,
      ),
    lostPayments: (count) => read<Payment>(`${PAYMENTS}&account_id=is.null&limit=${count}`),
    removePayment: (id) => remove(`memberships?id=eq.${id}`),
    applePurchase: (id) => readOne<ApplePurchase>(`${PURCHASES}&id=eq.${id}`),
    applePurchases: (user) =>
      read<ApplePurchase>(`${PURCHASES}&account_id=eq.${user}&order=renews_at.desc`),
    saveApplePurchase: (purchase) => put("apple_purchases?on_conflict=id", purchase, "merge"),
    lateApplePurchases: (now, count) =>
      read<ApplePurchase>(
        `${PURCHASES}&status=in.(active,past_due)&renews_at=lt.${now}&order=renews_at&limit=${count}`,
      ),
    isAccount: (id) =>
      retry(async () => {
        const { status, ok } = await auth(`admin/users/${id}`);
        if (!ok && status !== 404) throw new Error(`looking up an account: ${status}`);
        return ok;
      }),
    async payerEmail(user) {
      const student = await readOne<{ parent_email: string }>(
        `tournament_students?select=parent_email&account_id=eq.${user}`,
      );
      if (student) return student.parent_email;
      return retry(async () => {
        const answer = await auth(`admin/users/${user}`);
        if (!answer.ok) throw new Error(`looking up an account: ${answer.status}`);
        return ((await answer.json()) as { email?: string }).email ?? null;
      });
    },
    setup: (keyHash) => readOne<Setup>(`stripe_setup?select=prices,portal,hook&key_hash=eq.${keyHash}`),
    saveSetup: (key_hash, setup) =>
      put("stripe_setup?on_conflict=only_row", { only_row: true, key_hash, ...setup }, "merge"),
    gifts: () => read<Gift>("membership_gifts?select=email,free_until&order=free_until"),
    give: (gift) => put("membership_gifts?on_conflict=email", gift, "merge"),
    stopGift: (address) => remove(`membership_gifts?email=eq.${email(address)}`),
    forgetGifts: (before) => remove(`membership_gifts?free_until=lt.${before}`),
    codes: async () =>
      (await read<Omit<GroupCode, "used"> & { members: [{ count: number }] }>(
        "access_codes?select=code,note,free_until,places,members:memberships(count)&off=is.false" +
          "&order=free_until",
      )).map(({ members, ...code }) => ({ ...code, used: members[0].count })),
    addCode: async (code) => void (await send("access_codes", { method: "POST", body: code })),
    stopCode: (code, now) => change(`access_codes?code=eq.${code}`, { off: true, free_until: now }),
  };
};
