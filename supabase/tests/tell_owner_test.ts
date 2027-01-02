import { deepStrictEqual as same } from "node:assert/strict";
import { logQuota } from "../functions/contest/quota.ts";
import { createHandler } from "../functions/tell-owner/handler.ts";

const ID = "0b8f8f0e-5d0c-4c39-9f0a-3f1f6c1d2e3f";
const MAIL = { address: "owner@example.com", subject: "News", body: "Hello" };

const setUp = ({ waiting = [MAIL], mailStatus = 200 } = {}) => {
  const calls: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const send = ((url: string, init: RequestInit) => {
    calls.push({ url, headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
    if (url.includes("resend")) return Promise.resolve(new Response("{}", { status: mailStatus }));
    return Promise.resolve(Response.json(url.includes("/rpc/") ? waiting : null));
  }) as typeof fetch;
  const handler = createHandler(
    { supabaseUrl: "https://db.test", secretKey: "sb_secret_test", mailKey: "mail" },
    send,
  );
  const ask = (query: string, init: RequestInit = { method: "POST" }) =>
    handler(new Request(`https://test/tell-owner${query}`, init));
  return { ask, calls };
};

Deno.test("sends the waiting email to the owner's address and marks it sent", async () => {
  const { ask, calls } = setUp();
  const body = JSON.stringify({ to: "someone@example.com", address: "someone@example.com" });
  same((await ask(`?id=${ID}&to=someone@example.com`, { method: "POST", body })).status, 200);
  const [, mail, mark] = calls;
  same(calls.length, 3);
  same(mail.body.to, MAIL.address);
  same(mail.headers.get("Idempotency-Key"), `owner-mail-${ID}`);
  same(mark.url, `https://db.test/rest/v1/owner_mail?id=eq.${ID}`);
  same(mark.headers.get("apikey"), "sb_secret_test");
  same(mark.headers.get("Authorization"), null);
});

Deno.test("sends nothing without the id of a waiting email", async () => {
  const none = setUp({ waiting: [] });
  same((await none.ask(`?id=${ID}`)).status, 404);
  same(none.calls.length, 1);

  const wrong = setUp();
  for (const query of ["", "?id=1", `?id=${ID}%26x=1`]) {
    same((await wrong.ask(query)).status, 404);
  }
  same((await wrong.ask(`?id=${ID}`, { method: "GET" })).status, 404);
  same(wrong.calls.length, 0);
});

Deno.test("an email that fails is not marked sent, and the answer hides the address", async () => {
  const { ask, calls } = setUp({ mailStatus: 500 });
  const response = await ask(`?id=${ID}`);
  same(response.status, 502);
  same((await response.text()).includes(MAIL.address), false);
  same(calls.length, 2);
});

Deno.test("logs how many emails were sent, for the daily check", () => {
  const lines: string[] = [];
  const { info } = console;
  console.info = (line: string) => lines.push(line);
  try {
    logQuota(new Response("", { headers: { "x-resend-daily-quota": "7", "x-resend-monthly-quota": "120" } }));
    logQuota(new Response(""));
  } finally {
    console.info = info;
  }
  same(lines, ["emails sent: 7 today, 120 this month", "emails sent: ? today, ? this month"]);
});
