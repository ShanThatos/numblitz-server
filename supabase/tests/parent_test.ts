import { deepStrictEqual as same, match, ok } from "node:assert/strict";
import { Refusal } from "../functions/contest/http.ts";
import type { Mail } from "../functions/contest/mail.ts";
import { OutOfMail } from "../functions/contest/mail.ts";
import { createParents } from "../functions/contest/parent.ts";
import { createParentStore } from "./parent_store.ts";

const HOUR = 3_600_000;
const ID = "00000000-0000-4000-8000-000000000001";

const setUp = () => {
  let time = Date.parse("2027-02-01T15:00:00Z");
  const now = () => time;
  const kept = createParentStore(now);
  kept.accounts.set(ID, { email: "maya@example.com", made: time });
  const mails: Mail[] = [];
  const mailbox = { isFull: false, today: 0 };
  const mailer = {
    send: (mail: Mail) =>
      mailbox.isFull
        ? Promise.reject(new OutOfMail("daily_quota_exceeded"))
        : Promise.resolve({ id: `mail ${mails.push(mail)}`, today: ++mailbox.today }),
  };
  const readId = (value: unknown) => {
    if (typeof value !== "string") throw new Refusal(422, "An id is missing");
    return value;
  };
  const parents = createParents(kept.store, mailer, async (to, mail) => void (await to.send(mail)), readId, now);
  const post = (body: unknown) => new Request("https://x.test", { method: "POST", body: JSON.stringify(body) });
  const at = (query: string) => new URL(`https://x.test/?${query}`);
  const refused = async (work: Promise<unknown>) => {
    try {
      await work;
    } catch (error) {
      if (error instanceof Refusal) return error.status;
      throw error;
    }
    return "not refused";
  };
  const codeOf = (mail: Mail) => /Your code is (\d{6})/.exec(mail.text)![1];
  const linkOf = (mail: Mail) => /\?(?:link|token)=(\S+)/.exec(mail.text)![1];
  return {
    ...kept,
    parents,
    mails,
    mailbox,
    post,
    at,
    refused,
    codeOf,
    linkOf,
    wait: (ms: number) => void (time += ms),
    ask: (email = "mom@example.com") => parents.ask(post({ email }), ID),
    agree: async () => {
      const { id } = await parents.ask(post({ email: "mom@example.com" }), ID);
      await parents.enter(post({ id, code: codeOf(mails.at(-1)!) }), ID);
      time += 25 * HOUR;
      await parents.sendConfirms();
      return linkOf(mails.at(-1)!);
    },
  };
};

Deno.test("a new account waits until the parent's code comes", async () => {
  const { parents, ask, mails, codeOf, post, refused, waiting, requests } = setUp();
  same(await parents.state(ID), { state: "none", email: null, waits: true });
  const { id, needs_code } = await ask();
  same(needs_code, true);
  same(mails[0].to, "mom@example.com");
  same(await parents.state(ID), {
    state: "asked",
    email: "mom@example.com",
    waits: true,
    is_adult: false,
    id,
    needs_code: true,
  });
  const code = codeOf(mails[0]);
  same(await refused(parents.enter(post({ id, code: code === "000000" ? "111111" : "000000" }), ID)), 422);
  same(await refused(parents.enter(post({ id, code }), "someone else")), 410);
  ok(waiting.has(ID));
  same(await parents.enter(post({ id, code }), ID), { agreed: true });
  same(await parents.enter(post({ id, code }), ID), { agreed: true });
  same([waiting.has(ID), requests.length], [false, 0]);
  same(await parents.state(ID), { state: "agreed", email: "mom@example.com", waits: false, is_adult: false });
  same(await refused(ask()), 409);
});

Deno.test("the first email says what the law wants", async () => {
  const { ask, mails, parents } = setUp();
  await parents.state(ID);
  await ask();
  const [{ text }] = mails;
  // 16 CFR 312.4(c)(1): where the address is from, that the yes is needed, what we save and why, who gets it,
  // that the tutor can be left out, the policy, how to say yes, and what happens without an answer.
  for (
    const words of [
      /maya@example\.com signed up/,
      /your email as their parent/,
      /need a parent’s permission/,
      /name, grade, sign-in email/,
      /others see a first name and initial/,
      /Anthropic/,
      /turn the tutor off and keep everything else/,
      /numblitz\.app\/privacy/,
      /parent\/allow\?token=/,
      /delete both email addresses within 7 days/,
    ]
  ) match(text, words);
  const old = setUp();
  old.accounts.set(ID, { email: "maya@example.com", made: 0 });
  await old.ask();
  match(old.mails[0].text, /delete this request within 7 days/);
  same(old.waiting.size, 0);
});

Deno.test("whoever just signed in with the parent's address types no second code", async () => {
  const { ask, parents, post, refused, wait } = setUp();
  const { id, needs_code } = await ask("Maya@Example.com ");
  same(needs_code, false);
  wait(25 * HOUR);
  same(await refused(parents.enter(post({ id }), ID)), 422);
  wait(-25 * HOUR);
  same(await parents.enter(post({ id }), ID), { agreed: true });
});

Deno.test("nobody can guess a code or fill an inbox", async () => {
  const { ask, parents, post, refused, wait } = setUp();
  const { id } = await ask();
  for (let i = 0; i < 5; i++) same(await refused(parents.enter(post({ id, code: "nope" }), ID)), 422);
  same(await refused(parents.enter(post({ id, code: "nope" }), ID)), 429);
  same(await refused(ask()), 429);
  for (let i = 0; i < 4; i++) {
    wait(2 * 60_000);
    await ask();
  }
  wait(2 * 60_000);
  same(await refused(ask()), 429);
});

Deno.test("a parent somewhere else agrees with the link, which works for a week", async () => {
  const { ask, parents, mails, at, post, refused, linkOf } = setUp();
  await ask();
  const token = linkOf(mails[0]);
  same(await parents.asking(at(`token=${token}`)), { account: "maya@example.com" });
  same((await parents.state(ID)).state, "asked");
  same(await parents.allow(post({ token })), { agreed: true });
  same((await parents.state(ID)).state, "agreed");
  same(await refused(parents.allow(post({ token }))), 404);

  const late = setUp();
  await late.ask();
  late.wait(8 * 24 * HOUR);
  same(await late.refused(late.parents.allow(late.post({ token: late.linkOf(late.mails[0]) }))), 404);
});

Deno.test("once a parent is known, nobody else can be named", async () => {
  const { ask, parents, mails, store } = setUp();
  const parentsYes = store.parentsYes;
  store.parentsYes = async (...given) => ({ ...await parentsYes(...given), parent_email: "Dad@example.com" });
  await ask("friend@example.com");
  same(mails[0].to, "dad@example.com");
  same((await parents.state(ID)).email, "dad@example.com");
});

Deno.test("the page opens from the second email for 48 hours, and then emails a new link", async () => {
  const { agree, parents, at, post, refused, mails, wait, linkOf } = setUp();
  const link = await agree();
  same(mails.length, 2);
  await parents.sendConfirms();
  same(mails.length, 2);
  same((await parents.page(at(`link=${link}`))).students[0].name, "Maya Patel");
  wait(49 * HOUR);
  same(await refused(parents.page(at(`link=${link}`))), 410);
  same(await refused(parents.change(post({ link, student: ID, tutor: false }))), 410);
  same(await parents.sendLink(post({ link })), { sent: true });
  same(mails.at(-1)!.to, "mom@example.com");
  ok(await parents.page(at(`link=${linkOf(mails.at(-1)!)}`)));
  same(await parents.sendLink(post({ email: "mom@example.com" })), { sent: true });
  same(await parents.sendLink(post({ email: "stranger@example.com" })), { sent: true });
  same(mails.length, 3);
  same(await refused(parents.page(at("link=other"))), 404);
});

Deno.test("a parent decides on the page, only about their own students", async () => {
  const { agree, parents, post, refused, yeses } = setUp();
  const link = await agree();
  const change = async (what: object) => (await parents.change(post({ link, student: ID, ...what }))).students[0];
  same((await change({ tutor: false })).tutor, { is_on: false, needs_yes: false, has_data: true });
  same((await change({ clear_tutor: true })).tutor, { is_on: false, needs_yes: false, has_data: false });
  same((await change({ mails: false })).mails, false);
  same(await refused(change({})), 422);
  same(await refused(parents.change(post({ link, student: "another", tutor: true }))), 404);
  same(await change({ delete_account: true }), undefined);
  same(yeses.size, 0);
});

Deno.test("an adult gets the same facts, and a code even for the address they signed in with", async () => {
  const { parents, post, mails, codeOf, refused, wait } = setUp();
  await parents.state(ID);
  const { id, needs_code } = await parents.ask(post({ email: "friend@example.com", is_adult: true }), ID);
  same([needs_code, mails[0].to], [true, "maya@example.com"]);
  match(mails[0].text, /as an adult who uses it alone/);
  match(mails[0].text, /Anthropic gets the chats/);
  ok(!mails[0].text.includes("/parent/allow"));
  same(await refused(parents.enter(post({ id }), ID)), 422);
  await parents.enter(post({ id, code: codeOf(mails[0]) }), ID);
  same((await parents.state(ID)).is_adult, true);
  wait(25 * HOUR);
  await parents.sendConfirms();
  match(mails[1].text, /delete the tutor chats or the whole account/);
  ok(!mails[1].text.includes("your student"));
  match(mails[1].text, /We save your name.*\n\nIn competitions.*\n\nThe tutor is Claude/);
});

Deno.test("an older yes gets the same second email, which claims no more than the parent said", async () => {
  const { parents, mails, older } = setUp();
  const yes = { account_id: ID, email: "mom@example.com", name: "Maya Patel", is_adult: false };
  older.push({ ...yes, agreed_to: "competitions" }, { ...yes, agreed_to: "tutor" });
  for (let i = 0; i < 2; i++) await parents.sendConfirms();
  same([mails.length, older.length], [2, 0]);
  match(mails[0].text, /for Maya to take part in NumBlitz virtual competitions in number sense and general math\./);
  match(mails[1].text, /for Maya to use the AI math tutor on NumBlitz\./);
  for (const { text } of mails) match(text, /numblitz\.app\/parent\?link=/);
  same(mails.map(({ text }) => [/others see/.test(text), /Anthropic/.test(text)]), [[true, false], [false, true]]);
});

Deno.test("sends the second emails a few at a time, and leaves emails for codes", async () => {
  const { parents, mails, mailbox, older, links } = setUp();
  for (let i = 0; i < 25; i++) {
    older.push({ account_id: `x${i}`, email: `x${i}@b.co`, name: null, is_adult: false, agreed_to: "competitions" });
  }
  await parents.sendConfirms();
  same(mails.length, 10);
  mailbox.today = 57;
  await parents.sendConfirms();
  same(mails.length, 13);
  mailbox.isFull = true;
  await parents.sendConfirms();
  same([mails.length, links.length], [13, 13]);
  Object.assign(mailbox, { isFull: false, today: 0 });
  for (let i = 0; i < 3; i++) await parents.sendConfirms();
  same([mails.length, older.length], [25, 0]);
});

Deno.test("a busy connection gets no more emails, and never learns whose parent someone is", async () => {
  const { ask, agree, parents, post, refused, connection, mails, requests } = setUp();
  connection.isBusy = true;
  same(await refused(ask()), 429);
  same([mails.length, requests.length], [0, 0]);
  connection.isBusy = false;
  await agree();
  connection.isBusy = true;
  for (const email of ["mom@example.com", "stranger@example.com"]) {
    same(await refused(parents.sendLink(post({ email }))), 429);
  }
});
