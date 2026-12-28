// The tutor, with a store in memory and a stand-in for the AI model.

import { deepStrictEqual as same, ok, throws } from "node:assert/strict";
import { givesAway, isSameAnswer, withoutChoices } from "../functions/tutor/answer.ts";
import { draw, labelsIn, overlapsIn, wordsIn } from "../functions/tutor/drawing.ts";
import { askOnce, type Claude, costOf, createClaude } from "../functions/tutor/anthropic.ts";
import { toSvg } from "../functions/tutor/see.ts";
import type { Mail } from "../functions/contest/mail.ts";
import { type Access, type Chat, createHandler, type Store } from "../functions/tutor/handler.ts";
import type { Permission } from "../functions/tutor/permission.ts";
import { ModelError, type Order, type Photo, readJson } from "../functions/tutor/model.ts";
import { type Engine, lessonText } from "../functions/tutor/library.ts";
import { fitNote, shorten, withMarks } from "../functions/tutor/talk.ts";

const OWNER = "owner";
const PAID = "00000000-0000-4000-8000-000000000009";
const NOBODY_YET = { parent_email: null, name: null, setup: null };
const CHILD = "00000000-0000-4000-8000-000000000001";
const PASS = "00000000-0000-4000-8000-000000000000";
const PAGE = { name: "squares", title: "Squares", category_name: "powers" };
const SAID = { say: "What is $10 \\times 12$?" };
const NO_ENGINE: Engine = {
  find: () => Promise.resolve({ problem: null, tricks: [] }),
  steps: () => Promise.resolve(null),
};

type Body = Parameters<Claude>[0];
const PNG = { type: "image/png", data: "QUJD" };

/** What the model says, or the tools it asks for. */
const messageOf = ({ tools, ...said }: { tools?: [name: string, input: object][] }) => ({
  stop_reason: tools ? "tool_use" : "end_turn",
  content: tools
    ? tools.map(([name, input], i) => ({ type: "tool_use", id: `${name}${i}`, name, input }))
    : [{ type: "text", text: JSON.stringify({ answer: "144", equations: [], show_drawing: false, page: "", new_chat: "", title: "Twelve squared", ...said }) }],
}) as unknown as Awaited<ReturnType<Claude>>;

/** The last thing that the model heard. */
const heard = (body: Body) => JSON.stringify(body.messages.at(-1));

/** `answers` are what the model says, one after the other. An error is thrown. */
const start = (answers: unknown[], { most = 100, reached = "messages" as "messages" | "dollars", mayTest = true, engine = NO_ENGINE, hasKey = true, see = () => Promise.resolve(PNG), now = Date.now, until = Promise.resolve(), access = {} as Record<string, Partial<Access>> } = {}) => {
  /** What the model was sent. */
  const orders: Body[] = [];
  const chats = new Map<string, Chat & { user: string }>();
  const notes = new Map<string, string>();
  const photos = new Map<string, { chat: string; photo: Photo }>();
  const spent: [string | null, number][] = [];
  let asked = 0;
  const mails: Mail[] = [];
  const codes = new Map<string, { id: string; account_id: string; email: string; hash: string; sent_at: string; tries: number }>();
  const permissions = new Map<string, Permission & { confirm_mail?: string }>();
  const changed: [account: string, email: string][] = [];
  const deletable: string[] = [];
  const SETUP = { teacher: "strong", instructions: "Teach." };
  const store: Store = {
    addCode: (code) => Promise.resolve(void codes.set(code.id, { ...code, tries: 0 })),
    forgetCode: (id) => Promise.resolve(void codes.delete(id)),
    codesSent: (account, email) =>
      Promise.resolve([...codes.values()].filter((x) => x.account_id === account || x.email === email).map((x) => x.sent_at).reverse()),
    tryCode: (account, id) => {
      const code = codes.get(id);
      return Promise.resolve(code?.account_id === account && code.tries++ < 5 ? code : null);
    },
    addPermission: (given) => Promise.resolve(void permissions.set(given.account_id, { ...given, name: "Maya" })),
    parentOf: (account) => Promise.resolve(permissions.get(account)?.parent_email ?? null),
    changeParent: (account, parent_email) => {
      const found = permissions.get(account);
      if (found) permissions.set(account, { ...found, parent_email });
      return Promise.resolve(void changed.push([account, parent_email]));
    },
    allowDeletion: (account) => Promise.resolve(void deletable.push(account)),
    permissionWith: (token) => Promise.resolve([...permissions.values()].find((x) => x.token === token) ?? null),
    stop: ({ account_id }) => {
      for (const [id, { user }] of chats) if (user === account_id) chats.delete(id);
      return Promise.resolve(void permissions.delete(account_id));
    },
    unconfirmed: () => Promise.resolve([...permissions.values()].filter((x) => !x.confirm_mail)),
    confirmed: (account, id) => Promise.resolve(void (permissions.get(account)!.confirm_mail = id)),
    userId: (request) => Promise.resolve(request.headers.get("Authorization")),
    access: (user, countsPayment) => {
      if (user === PAID) return Promise.resolve({ ...NOBODY_YET, access: countsPayment ? "permission" as const : "member" as const });
      const known = { access: "member" as const, parent_email: null, name: null, setup: null, ...access[user ?? ""] };
      const isOpen = user === OWNER || (known.access === "permission" && permissions.has(user!));
      return Promise.resolve(isOpen ? { ...known, access: "open" as const, setup: SETUP } : known);
    },
    count: () => Promise.resolve({ reached: asked++ < most ? null : reached, most }),
    mayTest: () => Promise.resolve(mayTest),
    spend: (user, dollars) => Promise.resolve(void spent.push([user, dollars])),
    latest: (user) => Promise.resolve([...chats.values()].filter((x) => x.user === user).at(-1) ?? null),
    chat: (user, id) => {
      const { user: owner, talk: _, ...chat } = chats.get(id) ?? {};
      return Promise.resolve(owner === user ? structuredClone(chat as Chat) : null);
    },
    talk: (user, id) => {
      const chat = chats.get(id);
      return Promise.resolve(chat?.user === user ? structuredClone(chat.talk ?? null) : null);
    },
    begin: (user, chat) => {
      if (chats.has(chat.id)) return Promise.reject(new Error("it is there already"));
      return Promise.resolve(void chats.set(chat.id, { ...structuredClone(chat), user }));
    },
    save: (user, chat) => {
      if (chats.get(chat.id)?.user === user) chats.set(chat.id, { ...chats.get(chat.id)!, ...structuredClone(chat), user });
      return Promise.resolve();
    },
    chats: (user) =>
      Promise.resolve([...chats.values()].filter((x) => x.user === user).map(({ id, title }) => ({ id, title, updated_at: "" }))),
    photo: (user, id) => {
      const found = photos.get(id);
      return Promise.resolve(found && chats.get(found.chat)?.user === user ? found.photo : null);
    },
    savePhoto: (chat, id, photo) => Promise.resolve(void photos.set(id, { chat, photo })),
    note: async (user) => await Promise.resolve(notes.get(user) ?? ""),
    saveNote: (user, note) => Promise.resolve(void notes.set(user, note)),
    clear: (user) => {
      for (const [id, chat] of chats) if (chat.user === user) chats.delete(id);
      return Promise.resolve(void notes.delete(user));
    },
    pages: () => Promise.resolve([PAGE]),
    lesson: (name) => Promise.resolve(name === "squares" ? "Know them by heart" : null),
    setupFor: (pass) => Promise.resolve(pass === PASS ? SETUP : null),
  };
  const handler = createHandler(
    store,
    engine,
    hasKey
      ? (_, spend) => async (body) => {
        await until;
        void spend(1);
        orders.push(structuredClone(body));
        const answer = answers.shift();
        if (answer instanceof Error) throw answer;
        return messageOf(answer as object);
      }
      : null,
    { send: (mail) => Promise.resolve({ id: "sent", today: mails.push(mail) }) },
    now,
    see,
  );
  const send = async (path: string, body?: unknown, user: string | null = OWNER, pass?: string, app?: string) => {
    const response = await handler(
      new Request(`https://x.test/functions/v1/tutor${path}`, {
        method: body ? "POST" : "GET",
        headers: { ...(user && { Authorization: user }), ...(pass && { "x-tutor-pass": pass }), ...(app && { "x-numblitz-app": app }) },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    return { status: response.status, body: await response.json() };
  };
  return { send, orders, chats, notes, spent, mails, permissions, changed, deletable };
};

const PHOTO = { type: "image/jpeg", data: btoa("large") };
const CIRCLE = { about: "A circle", lines: ["circle (0, 0), 2"] };

Deno.test("is one conversation, which only grows", async () => {
  const { send, orders, chats } = start([SAID, { ...SAID, say: "And $2 \\times 12$?" }]);
  const { body: { id, messages } } = await send("/say", { text: "12 x 12" });
  same(messages, [{ who: "student", text: "12 x 12" }, { who: "tutor", text: SAID.say }]);
  const { body } = await send("/say", { chat: id, text: "120" });
  same(body.messages.length, 4);
  same(orders.length, 2);
  same(orders[1].system, orders[0].system);
  same(orders[1].messages.slice(0, 1), orders[0].messages);
  same(orders[1].messages.map((x) => x.role), ["user", "assistant", "user"]);
  // The app never hears what the tutor knows.
  ok(!JSON.stringify(body).includes("144"));
  same(chats.get(id)!.talk!.knows, 4);
});

Deno.test("asks our solution engine and reads our pages", async () => {
  const engine: Engine = {
    find: () => Promise.resolve({ problem: "12 × 12", tricks: ["squares"] }),
    steps: (_, __, answer) => Promise.resolve(answer === "144" ? "From the engine" : null),
  };
  const { send, orders } = start([
    { tools: [["worked_steps", { problem: "12 x 12", answer: "144" }], ["worked_steps", { problem: "12 x 12", answer: "142" }]] },
    { tools: [["read_page", { name: "squares" }], ["read_page", { name: "secret" }]] },
    { ...SAID, page: "squares" },
  ], { engine });
  const { body } = await send("/say", { text: "12 x 12" });
  ok(heard(orders[1]).includes("From the engine") && heard(orders[1]).includes("your result is wrong"));
  ok(heard(orders[2]).includes("Know them by heart") && heard(orders[2]).includes("no such page"));
  same(body.messages[1].page, PAGE);
});

Deno.test("sees each drawing before the student does, and adds to it later", async () => {
  const { send, orders, chats } = start([
    { tools: [["draw", { adds_to_last: false, ...CIRCLE }]] },
    { ...SAID, show_drawing: true },
    { tools: [["draw", { adds_to_last: true, about: "With a dot", lines: ["dot (0, 0)"] }]] },
    { ...SAID, show_drawing: true },
    { ...SAID, show_drawing: true },
    { ...SAID, show_drawing: true },
    { tools: [["draw", { adds_to_last: false, about: "", lines: ["nonsense"] }]] },
    SAID,
  ]);
  const { body: { id, messages } } = await send("/say", { text: "12 x 12" });
  ok(heard(orders[1]).includes(PNG.data));
  same(messages[1].figure.about, "A circle");
  const next = async () => (await send("/say", { chat: id, text: "ok" })).body.messages.at(-1).figure;
  same((await next()).about, "With a dot");
  same(chats.get(id)!.messages[3].figure, draw({ about: "With a dot", lines: [...CIRCLE.lines, "dot (0, 0)"] }));
  // Without a new one there is nothing to send, and it is asked once to draw it.
  same(await next(), undefined);
  ok(heard(orders[5]).includes("drawn nothing"));
  same(await next(), undefined);
  ok(heard(orders.at(-1)!).includes("can't be drawn"));
});

Deno.test("looks once more when the answer stands in a reply before the student said it", async () => {
  const told = { ...SAID, say: "It is 144" };
  const { send, orders, chats } = start([told, SAID, told, told, told]);
  const { body: { id, messages } } = await send("/say", { text: "12 x 12" });
  same(messages[1].text, SAID.say);
  ok(heard(orders[1]).includes("[NOT SENT]"));
  // The same number can stand for something else, so the second time it goes.
  same((await send("/say", { chat: id, text: "120" })).body.messages.at(-1).text, told.say);
  await send("/say", { chat: id, text: "144" });
  same(orders.length, 5);
  same(chats.get(id)!.messages.length, 6);
});

Deno.test("sends something new to a chat of its own, with the photo if it needs that", async () => {
  const { send } = start([
    SAID,
    { ...SAID, say: "That needs its own chat.", new_chat: "Number 2", new_chat_has_photo: true },
    { ...SAID, say: "That one too.", new_chat: "What is 13 x 13?" },
  ]);
  const { body: { id, messages } } = await send("/say", { text: "number 1", photo: PHOTO });
  const next = async (text: string) => (await send("/say", { chat: id, text })).body.messages.at(-1);
  same(await next("now number 2"), {
    who: "tutor",
    text: "That needs its own chat.",
    new_chat: { text: "Number 2", has_photo: true, photo: messages[0].photo },
  });
  same((await next("13 x 13")).new_chat, { text: "What is 13 x 13?" });
});

Deno.test("keeps a note about a student from one chat to the next", async () => {
  const learned = "Knows factoring well.";
  const { send, orders, chats, notes } = start([
    { ...SAID, note: learned },
    { ...SAID, note: learned },
    { ...SAID, note: "" },
    { ...SAID, note: "" },
    { ...SAID, note: "" },
    { ...SAID, say: "It is 144", note: "" },
    { ...SAID, note: "" },
  ]);
  // If it can't be read, the tutor does without it and doesn't replace it.
  const read = notes.get;
  notes.get = () => {
    throw new Error("no answer");
  };
  await send("/say", { text: "12 x 12" });
  notes.get = read;
  ok(!JSON.stringify(orders[0]).includes("NOTE ABOUT") && !JSON.stringify(orders[0].output_config).includes('"note"'));
  same(notes.size, 0);

  // Everyone starts with an empty one.
  const { body: { id, messages } } = await send("/say", { text: "12 x 12" });
  ok(heard(orders[1]).includes("(empty)"));
  same(messages.length, 2);
  same(notes.get(OWNER), learned);
  // It wrote that itself in this chat, so it isn't told again.
  await send("/say", { chat: id, text: "120" });
  ok(!heard(orders[2]).includes("NOTE ABOUT"));
  same(notes.get(OWNER), learned);
  // The instructions stay the same, so they are read from the cache.
  same(orders[2].system, orders[0].system);
  await send("/say", { text: "15 x 15" });
  ok(heard(orders[3]).includes(learned));
  // It may have changed in another chat meanwhile.
  notes.set(OWNER, "");
  await send("/say", { chat: id, text: "ok" });
  ok(heard(orders[4]).includes("(empty)"));
  // A number in the note isn't something that the student said here.
  notes.set(OWNER, "Knows 144 by heart.");
  await send("/say", { text: "12 x 12" });
  ok(heard(orders[6]).includes("[NOT SENT]"));
  ok(!JSON.stringify([...chats.values()].map((x) => x.messages)).includes("by heart"));
});

Deno.test("clears everything at once, also while an answer is on its way", async () => {
  let done = () => {};
  const until = new Promise<void>((resolve) => done = resolve);
  const { send, chats, notes, mails, permissions } = start([{ ...SAID, note: "Knows squares." }], { until, access: { [OWNER]: { name: "Maya" } } });
  const sayYes = { account_id: OWNER, parent_email: "parent@x.test", token: "t", name: "Maya" };
  notes.set(OWNER, "Knows cubes.");
  chats.set(CHILD, { id: CHILD, title: "Someone else's", messages: [], user: "other" });
  same((await send("/clear/code", {}, null)).status, 401);
  same((await send("/clear/code", {})).status, 403);
  permissions.set(OWNER, sayYes);
  // It goes to the parent, whatever the student asks for.
  const { id, email } = (await send("/clear/code", { email: "child@x.test" })).body;
  same([email, mails[0].to], ["parent@x.test", "parent@x.test"]);
  for (const words of ["Maya", "all chats", "photos", "can't be undone", "nothing is deleted"]) ok(mails[0].text.includes(words), words);
  const code = mails[0].subject.slice(0, 6);
  const answer = send("/say", { text: "12 x 12", photo: PHOTO });
  while (chats.size < 2) await new Promise((next) => setTimeout(next));
  same((await send("/clear/enter", { id, code: "x" })).status, 422);
  same(chats.size, 2);
  same((await send("/clear/enter", { id, code })).body, { cleared: true });
  // It works only once.
  same((await send("/clear/enter", { id, code })).status, 410);
  done();
  await answer;
  same([...chats.keys()], [CHILD]);
  ok(!notes.has(OWNER));
  same((await send("/chats")).body, []);
});

Deno.test("a code to give permission doesn't clear anything", async () => {
  const { send, chats, mails } = start([SAID], { access: { [CHILD]: { access: "permission", parent_email: "parent@x.test" } } });
  const { id } = (await send("/permission/code", {}, CHILD)).body;
  const code = mails[0].subject.slice(-6);
  await send("/permission/enter", { id, code }, CHILD);
  await send("/say", { text: "12 x 12" }, CHILD);
  same((await send("/clear/enter", { id, code }, CHILD)).status, 422);
  same(chats.size, 1);
});

Deno.test("changes the parent's address with a code to the current and to the new one", async () => {
  // Without the tutor too: this student only takes part in competitions.
  const { send, mails, changed } = start([], {
    access: { [CHILD]: { access: "member", parent_email: "old@x.test", name: "Maya" }, none: { access: "member" } },
  });
  const codeIn = (i: number) => mails[i].text.match(/\d{6}/)![0];
  same((await send("/parent/code", { email: "new@x.test" }, null)).status, 401);
  same((await send("/parent/code", { email: "new@x.test" }, "none")).status, 403);
  for (const email of ["new", "OLD@x.test "]) same((await send("/parent/code", { email }, CHILD)).status, 422);

  const { id, email } = (await send("/parent/code", { email: "New@x.test" }, CHILD)).body;
  same([email, mails[0].to], ["old@x.test", "old@x.test"]);
  ok(mails[0].text.includes("Maya") && mails[0].text.includes("new@x.test"));
  // The email said which address, so the code is good for no other, and it doesn't skip the second one.
  const code = codeIn(0);
  same((await send("/parent/enter", { id, code, email: "other@x.test" }, CHILD)).status, 422);
  same((await send("/parent/finish", { id, code }, CHILD)).status, 422);
  same((await send("/parent/enter", { id, code, email: "new@x.test" }, OWNER)).status, 410);
  same(mails.length, 1);

  const next = (await send("/parent/enter", { id, code, email: "new@x.test" }, CHILD)).body.id;
  same(mails[1].to, "new@x.test");
  // It may be a stranger's.
  ok(!mails[1].text.includes("Maya") && !mails[1].text.includes("old@x.test"));
  same((await send("/parent/finish", { id: next, code: "x" }, CHILD)).status, 422);
  same(changed, []);
  same((await send("/parent/finish", { id: next, code: codeIn(1) }, CHILD)).body, { email: "new@x.test" });
  same(changed, [[CHILD, "new@x.test"]]);
  same((await send("/parent/finish", { id: next, code: codeIn(1) }, CHILD)).status, 410);
});

Deno.test("an account is deleted only with a code from the parent", async () => {
  const { send, mails, deletable, changed } = start([], {
    access: {
      [CHILD]: { access: "member", parent_email: "parent@x.test", name: "Maya" },
      none: { access: "member" },
    },
  });
  same((await send("/delete/code", {}, null)).status, 401);
  same((await send("/delete/code", {}, "none")).status, 403);
  // It goes to the parent, whatever the student asks for.
  const { id, email } = (await send("/delete/code", { email: "child@x.test" }, CHILD)).body;
  same([email, mails[0].to], ["parent@x.test", "parent@x.test"]);
  ok(mails[0].text.includes("Maya") && mails[0].text.includes("can't be undone"));
  const code = mails[0].text.match(/\d{6}/)![0];
  same((await send("/delete/enter", { id, code: "x" }, CHILD)).status, 422);
  same((await send("/clear/enter", { id, code }, CHILD)).status !== 200, true);
  same((await send("/parent/finish", { id, code }, CHILD)).status, 422);
  same((await send("/delete/enter", { id, code }, "none")).status, 410);
  same([deletable, changed], [[], []]);
  same((await send("/delete/enter", { id, code }, CHILD)).body, { allowed: true });
  same(deletable, [CHILD]);
  same((await send("/delete/enter", { id, code }, CHILD)).status, 410);
});

Deno.test("cuts a note that got too long after a whole sentence", () => {
  same(fitNote("Short."), "Short.");
  const long = fitNote("Knows fractions well. ".repeat(40));
  ok(long.length <= 600 && long.endsWith("well."));
  same(fitNote("x".repeat(700)).length, 600);
});

Deno.test("says nothing to what isn't math, and goes on afterwards", async () => {
  const { send, orders } = start([{ ...SAID, say: "" }, SAID]);
  const { body: { id, messages } } = await send("/say", { text: "do u like minecraft" });
  same(messages.length, 1);
  same((await send("/say", { chat: id, text: "12 x 12" })).body.messages.length, 3);
  same(orders[1].messages.length, 3);
});

Deno.test("looks at a photo again each time, which is saved only once", async () => {
  const { send, orders, chats } = start([SAID, SAID, SAID]);
  const { body: { id } } = await send("/say", { text: "", photo: PHOTO });
  const { talk } = chats.get(id)!.talk!;
  ok(!JSON.stringify(talk).includes(PHOTO.data));
  await send("/say", { chat: id, text: "ok" });
  same(orders[1].messages[0], orders[0].messages[0]);
  ok(JSON.stringify(orders[1].messages[0]).includes(PHOTO.data));
  // After 30 days it is deleted.
  chats.get(id)!.talk = JSON.parse(JSON.stringify(chats.get(id)!.talk).replace(/("type":"photo","id":")[^"]+/, "$1gone"));
  await send("/say", { chat: id, text: "ok" });
  ok(JSON.stringify(orders[2].messages[0]).includes("wasn't kept"));
});

Deno.test("goes on with a conversation from before, and with a message that got no answer", async () => {
  const busy = new ModelError("busy", "");
  const { send, orders, chats } = start([SAID, busy, busy, SAID]);
  const { body: { id } } = await send("/say", { text: "12 x 12" });
  await send("/say", { chat: id, text: "first try" });
  await send("/say", { chat: id, text: "second" });
  ok(heard(orders.at(-1)!).includes("STUDENT: first try") && !heard(orders.at(-1)!).includes("12 x 12"));

  chats.get(id)!.talk = null;
  const old = start([SAID]);
  old.chats.set(id, chats.get(id)!);
  await old.send("/say", { chat: id, text: "third" });
  same(old.orders[0].messages.length, 1);
  for (const words of ["STUDENT: 12 x 12", `YOU: ${SAID.say.replaceAll("\\", "\\\\")}`, "third"]) ok(heard(old.orders[0]).includes(words), words);
});

Deno.test("with a pass, the tutor can be tried without saving", async () => {
  const { send, chats, orders } = start([SAID, SAID]);
  const { body } = await send("/try", { text: "12 x 12", photo: PHOTO }, null, PASS);
  same(body.talk.knows, 2);
  same((await send("/try", { chat: body, text: "120?", instructions: "A draft" }, null, PASS)).body.messages.length, 4);
  ok(JSON.stringify(orders[1].system).includes("A draft") && !JSON.stringify(orders[0].system).includes("A draft"));
  same(orders[1].messages[0], orders[0].messages[0]);
  same(chats.size, 0);
});

Deno.test("with a pass, a model can be asked one thing", async () => {
  const { send, orders } = start([{ say: "hi" }]);
  const order = { instructions: "i", text: "t", schema: {}, effort: "low", timeoutMs: 1000 };
  same((await send("/ask", order, null, PASS)).body.answer.say, "hi");
  same(orders[0].messages, [{ role: "user", content: [{ type: "text", text: "t" }] }]);
  ok(JSON.stringify(orders[0].system).includes('"text":"i"'));
});

Deno.test("keeps names of chats to one line", () => {
  same(shorten(" 15%  of 80 "), "15% of 80");
  same(shorten("Worksheet problems 63 to 75 with mental math"), "Worksheet problems 63 to 75…");
  same(shorten("x".repeat(50)).length, 32);
});

Deno.test("tests count apart from what people use", async () => {
  const people = start([SAID], { mayTest: false, most: 1 });
  const { status, body } = await people.send("/try", { text: "12 x 12" }, null, PASS);
  same([status, body.detail], [429, "Today’s limit for tests is reached"]);
  same((await people.send("/say", { text: "12 x 12" })).status, 200);
  ok(people.spent.length && people.spent.every(([user]) => user === OWNER));
  const tests = start([SAID], { most: 0 });
  same((await tests.send("/try", { text: "12 x 12" }, null, PASS)).status, 200);
  ok(tests.spent.length && tests.spent.every(([user]) => user === null));
  const all = await start([], { most: 0, reached: "dollars" }).send("/say", { text: "12 x 12" });
  ok(all.body.detail.includes("for everyone"));
});

Deno.test("knows what an answer cost", () => {
  const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 9_000, cache_creation_input_tokens: 0 };
  same(costOf("claude-haiku-5-5", usage).toFixed(6), "0.000240");
  same(costOf("someone/new", usage).toFixed(6), "0.003900");
});

Deno.test("marks digits in the way that the app can draw", () => {
  same(withMarks("$5 \\times 15 = 7\\textcolor{red}{5}$"), "$5 \\times 15 = 7\\mark{5}$");
  same(withMarks("$32\\textbf{5} + \\textcolor{blue}{\\frac{1}{2}}$"), "$32\\mark{5} + \\mark{\\frac{1}{2}}$");
  same(withMarks("$\\color{red}5 + \\text{ones}$"), "$5 + \\text{ones}$");
});

Deno.test("reads a page as plain text", () => {
  same(
    lessonText({ idea: "Share.", sections: [{ label: "Mean", formula: ["$m$"], problem: "$1, 3$", steps: [{ do: "Add.", math: ["$4$"] }], answer: "$2$" }] }),
    "Share.\n## Mean\nFormula: $m$\nExample: $1, 3$\n1. Add. $4$\nAnswer: $2$",
  );
});

Deno.test("stops at the daily limit, and says what is wrong with the model", async () => {
  const over = await start([], { most: 0 }).send("/say", { text: "12 x 12" });
  same(over.status, 429);
  const busy = new ModelError("busy", "secret details");
  const { status, body } = await start([busy, busy]).send("/say", { text: "12 x 12" });
  same(status, 424);
  ok(!body.detail.includes("secret"));
  const noKey = start([], { hasKey: false });
  same((await noKey.send("")).body, { access: "open", is_ready: false, chat: null });
  same((await noKey.send("/say", { text: "12 x 12" })).status, 409);
});

Deno.test("keeps a message while the tutor thinks, and after it failed", async () => {
  const busy = new ModelError("busy", "");
  let isLate = false;
  const { promise: until, resolve: think } = Promise.withResolvers<void>();
  const { send, chats, orders } = start([SAID, busy, busy, SAID, busy, busy, SAID], { until, now: () => Date.now() + (isLate ? 200_000 : 0) });
  const id = crypto.randomUUID(), text = "12 x 12";
  const photo = { type: "image/jpeg", data: btoa("large") };
  const saying = send("/say", { id, text, photo });
  while (!chats.size) await new Promise((done) => setTimeout(done));
  // Someone who left finds it in the list, still without a name, with its photo.
  same((await send("/chats")).body.map((x: Chat) => [x.id, x.title]), [[id, ""]]);
  const [waiting] = (await send(`?chat=${id}`)).body.chat.messages;
  same([waiting.text, waiting.waiting, waiting.sent], [text, true, undefined]);
  same((await send(`/photo?id=${waiting.photo}`)).body, photo);
  same((await send("/say", { chat: id, text: "hello?" })).status, 409);
  think();
  const { body } = await saying;
  same([body.id, body.messages.length, body.messages[0].waiting], [id, 2, undefined]);
  // The app didn't get the answer and sends the same again.
  same((await send("/say", { id, text, photo })).body, body);
  same(orders.length, 1);

  same((await send("/say", { chat: id, text: "120" })).status, 424);
  const failed = (await send(`?chat=${id}`)).body.chat;
  same([failed.title, failed.messages.at(-1)], [body.title, { who: "student", text: "120", failed: true }]);
  // Sent again, it takes the place of the first try. Other words come after it.
  const again = (await send("/say", { chat: id, text: "120" })).body.messages;
  same(again.slice(2), [{ who: "student", text: "120" }, { who: "tutor", text: SAID.say }]);
  await send("/say", { chat: id, text: "130" });
  same((await send("/say", { chat: id, text: "or 140" })).body.messages.slice(4).map((x: { text: string }) => x.text), ["130", "or 140", SAID.say]);

  // If the function was stopped, nothing says that it failed.
  chats.get(id)!.messages.push({ who: "student", text: "144", sent: new Date().toISOString() });
  same((await send(`?chat=${id}`)).body.chat.messages.at(-1).waiting, true);
  isLate = true;
  same((await send(`?chat=${id}`)).body.chat.messages.at(-1), { who: "student", text: "144", failed: true });
});

Deno.test("a conversation that was deleted while the tutor thinks stays away", async () => {
  const { promise: until, resolve: think } = Promise.withResolvers<void>();
  const { send, chats } = start([SAID], { until });
  const saying = send("/say", { text: "12 x 12" });
  while (!chats.size) await new Promise((done) => setTimeout(done));
  chats.clear();
  think();
  same((await saying).status, 200);
  same(chats.size, 0);
});

Deno.test("compares answers", () => {
  for (const [a, b] of [["$\\frac{1}{2}$", ".5"], ["1,200", "1200"], ["36\\%", "36"], ["$x + 1$", "x+1"]])
    ok(isSameAnswer(a, b), `${a} is ${b}`);
  for (const [a, b] of [["12", "120"], ["1/2", "1/3"], ["-4", "4"], ["x+1", "x+2"]])
    ok(!isSameAnswer(a, b), `${a} isn't ${b}`);
});

Deno.test("notices an answer that is given away", () => {
  for (const said of ["It is 47.", "$33 + 14 = 47$", "47% of it", "so $47$!"]) ok(givesAway(said, "47", ""), said);
  for (const said of ["Is it 147?", "Try 4.7", "470", "47.5", "1/47"]) ok(!givesAway(said, "47", ""), said);
  ok(givesAway("You get $\\frac{3}{4}$", "3/4", ""));
  ok(givesAway("so $x + 3$", "x+3", ""));
  // The student or the problem said it first.
  ok(!givesAway("Yes, 384/5", "384/5", "76.8"));
  ok(!givesAway("Yes, 47", "$47$", "is it 47?"));
});

const drawn = (...lines: string[]) => draw({ about: "x", lines }).items;

Deno.test("works out the places in a drawing", () => {
  const [shaded, , ...squares] = drawn(
    "hex = regular((0, 0), 1, 6, 0)",
    "squares = [square(hex[i], hex[(i + 1) % 6]) for i in range(6)]",
    "outline hex",
    "outline squares",
    "blue shaded overlap(squares)",
  );
  same(squares.length, 6);
  // What all six have in common is a small hexagon, under all the lines.
  ok(shaded.type === "shaded" && shaded.color === "blue");
  const [loop] = shaded.loops;
  ok(Array.isArray(loop) && loop.length === 6);
  for (const [x, y] of loop) ok(Math.abs(Math.hypot(x, y) - 0.155) < 0.001);

  const [line] = drawn("a = (0, 0)", "b, c = (4, 0), (0, 3)", "red line foot(a, b, c), cross(a, (1, 1), b, (4, 1))");
  same(line, { type: "line", points: [[1.44, 1.92], [4, 4]], color: "red" });
  same(drawn("outline cells(0, 0, 3, 2, 1, 1)").length, 6);
});

Deno.test("puts labels where nothing else is", () => {
  // The model put it on the wrong side of the edge.
  const side = drawn("t = [(0, 0), (4, 0), (0, 3)]", "outline t", 'side t[1], t[0], "4"').at(-1);
  ok(side?.type === "side");
  same(side.points, [[0, 0], [4, 0]]);
  const name = drawn("line (0, 0), (0, 9)", "dot (0, 5)", 'name (0, 5), "A", 90').at(-1);
  ok(name?.type === "name" && Math.abs(Math.cos(name.toward! * Math.PI / 180)) > 0.4);
  const [price] = drawn('text (0, 0), "$5"', "line (3, 3), (4, 4)");
  ok(price?.type === "text" && price.text === "\\$5");
});

Deno.test("draws a repeated thing once, in its last color", () => {
  same(drawn("line (0, 0), (1, 1)", "red line (0, 0), (1, 1)"), [{ type: "line", points: [[0, 0], [1, 1]], color: "red" }]);
});

Deno.test("draws graphs and clocks", () => {
  const texts = (...lines: string[]) => wordsIn(draw({ about: "", lines })).split("\n");
  same(texts("plane 0, 30, 0, 20"), ["5", "10", "15", "20", "25", "30", "2", "4", "6", "8", "10", "12", "14", "16", "18", "20"]);
  same(texts("clock (0, 0), 5, 3, 40").length, 12);
  // One mile isn't as long as one minute.
  const items = drawn("plane 0, 60, 0, 400", "red line (0, 0), (60, 400)");
  const last = items.at(-1);
  ok(last?.type === "line" && last.points[1][0] === 480);
});

Deno.test("says what is wrong with a drawing", () => {
  const broken = ["line (0, 0)", "cat (0, 0)", "line p, q", "x = sqrt(0 - 1)", 'text (0, 0), "' + "x".repeat(50) + '"', "a = 1"];
  for (const line of broken) {
    try {
      drawn(line);
    } catch (error) {
      ok(error instanceof Error && error.name === "Error", line);
      continue;
    }
    ok(false, line);
  }
});

const TRIANGLE = { about: "A triangle", lines: ["t = [(0, 0), (4, 0), (0, 3)]", "outline t"] };

Deno.test("names conversations by what was asked, and opens each", async () => {
  const titles = ["", "Twelve  squared", "12 × 12", ""];
  const { send, chats } = start(titles.map((title) => ({ ...SAID, title })));
  const { body: { id, title } } = await send("/say", { text: "I need  help" });
  same(title, "I need help");
  const later = [];
  for (const text of ["12 x 12", "100?", "120?"]) later.push((await send("/say", { chat: id, text })).body.title);
  same(later, ["Twelve squared", "12 × 12", "12 × 12"]);
  same((await send("/chats")).body.map((x: Chat) => [x.id, x.title]), [[id, "12 × 12"]]);
  same((await send(`?chat=${id}`)).body.chat.messages.length, 8);
  same((await send(`?chat=${crypto.randomUUID()}`)).status, 404);
  chats.get(id)!.user = "someone else";
  same((await send("/chats")).body, []);
  same((await send(`?chat=${id}`)).status, 404);
  for (const path of ["/chats", `/photo?id=${id}`]) same((await send(path, undefined, "someone else")).status, 402);
});

Deno.test("keeps a photo as large as the model gets it, for its own account, without data of the camera", async () => {
  const photo = { type: "image/jpeg", data: btoa("large") };
  const { send, chats } = start([SAID, SAID, SAID, SAID, SAID]);
  const { body } = await send("/say", { text: "this", photo });
  const { photo: id } = body.messages[0];
  same((await send(`/photo?id=${id}`)).body, photo);
  for (const bad of [{ ...photo, data: btoa("xExif\0y") }, { ...photo, type: "image/png" }]) {
    const said = (await send("/say", { chat: body.id, text: "and", photo: bad })).body.messages.at(-2);
    same([said.has_photo, said.photo], [true, undefined]);
  }
  // Safari puts a part with data into every picture that it draws. Only that part goes.
  const part = (marker: number, words: string) => `\xff${String.fromCharCode(marker, 0, words.length + 2)}${words}`;
  const jpeg = (...parts: string[]) => ({ type: "image/jpeg", data: btoa(`\xff\xd8${parts.join("")}\xff\xda\xff\xe1 picture`) });
  const safari = jpeg(part(0xe0, "JFIF\0"), part(0xe1, "Exif\0\0size"), part(0xfe, "me"), part(0xe2, "ICC_PROFILE\0"));
  const said = (await send("/say", { chat: body.id, text: "and", photo: safari })).body.messages.at(-2);
  same((await send(`/photo?id=${said.photo}`)).body, jpeg(part(0xe0, "JFIF\0"), part(0xe2, "ICC_PROFILE\0")));
  chats.get(body.id)!.user = "someone else";
  same((await send(`/photo?id=${id}`)).status, 404);
});

Deno.test("mends drawings that would mislead", () => {
  const bar = draw({ about: "", lines: ["b = cells(0, 0, 5, 1, 1, 1)", "red shaded b[0:2]"] });
  same(bar.items.filter((x) => x.type === "outline").length, 5);
  const [a, m, b] = [[0, 0], [2, 0], [2, 3]];
  const corner = draw({ about: "", lines: ["line (0, 0), (2, 0), (2, 3)", "corner (2, 0), (2, 3), (0, 0)"] }).items.find((x) => x.type === "corner");
  same(corner, { type: "corner", points: [b, m, a] });
  same(draw({ about: "", lines: ["line (0, 0), (2, 1)", "corner (0, 0), (2, 1), (5, 5)"] }).items.length, 1);
  const labels = ['line (0, 0), (4, 0)', 'name (0, 0), "$\\theta/2$"', 'name (4, 0), "$\\\\theta$"'];
  same(draw({ about: "", lines: labels }).items.flatMap((x) => "text" in x ? [x.text] : []), ["$\\theta/2$", "$\\theta$"]);
  same(draw({ about: "", lines: ['dot (0, 0)', 'name (0, 0), "20^20"'] }).items.flatMap((x) => "text" in x ? [x.text] : []), ["$20^{20}$"]);
  const written = (text: string) => draw({ about: "", lines: ["dot (0, 0)", `name (0, 0), "${text}"`] }).items.flatMap((x) => "text" in x ? [x.text] : []);
  same(["5t+7 > 0", "$a < b$", "$\\\\\\\\frac{\\\\\\\\sqrt{3}}{2}$"].flatMap(written), ["$5t+7 > 0$", "$a < b$", "$\\frac{\\sqrt{3}}{2}$"]);
  throws(() => draw({ about: "", lines: ['text (0, 0), "only words"'] }));
  const cell = draw({ about: "", lines: ["outline box(0, 0, 1, 1), box(1, 0, 1, 1)", 'text (1.5, 0.5), "1050"'] }).items.find((x) => x.type === "text");
  same(cell?.at, [1.5, 0.5]);
  same(draw({ about: "", lines: ["dot (0, 0)", 'text (2, 2), "3 red"', 'text (2, 2), "2 red"'] }).items.flatMap((x) => "text" in x ? [x.text] : []), ["2 red"]);
  same(draw({ about: "", lines: ["dot (0, 0), (1, 0)", "crossed (1, 0)"] }).items.length, 4);
});

Deno.test("writes a label once, though the model repeats it nearby", () => {
  const figure = draw({
    about: "Two circles",
    lines: ["circle (0, 0), 3", "circle (3, 0), 3", 'text (1.5, 0), "both 7"', 'text (1.5, -1), "7 both"', 'text (-1.5, 0), "7"', 'text (1.5, 1), "7"'],
  });
  same(figure.items.flatMap((x) => "text" in x ? [x.text] : []).sort(), ["7", "7", "7 both"]);
});

Deno.test("draws a number line, whose numbers give nothing away", () => {
  const range = { about: "A range", lines: ["numberline -2, 11", "ring (3, 0)", "red thick (3, 0), (9, 0)", 'name (3, 0), "start"'] };
  same(wordsIn(draw(range)).split("\n").includes("8"), true);
  same(labelsIn(range), "A range\nstart");
  same(labelsIn({ about: "Only a line", lines: ["numberline 0, 10"] }), "Only a line");
});

Deno.test("puts back backslashes that a model forgot", () => {
  same(readJson('{"say":"$\\frac{1}{2} \\times 3$\\nNext"}'), { say: "$\\frac{1}{2} \\times 3$\nNext" });
});

Deno.test("without a good pass there is nothing to look after", async () => {
  const { send, orders } = start([SAID]);
  for (const [user, pass, status] of [[OWNER, undefined, 404], [null, undefined, 401], [OWNER, "x", 404], [null, crypto.randomUUID(), 404]] as const) {
    same((await send("/try", { text: "12 x 12" }, user, pass)).status, status);
  }
  // A pass is for nothing else.
  same((await send("", undefined, OWNER, PASS)).status, 404);
  same(orders.length, 0);
});

Deno.test("everyone but members only hears that the tutor is for members", async () => {
  const { send, orders } = start([]);
  same((await send("", undefined, null)).body, { access: "member" });
  same((await send("", undefined, "guest")).body, { access: "member" });
  same((await send("/say", { text: "12 x 12" }, null)).status, 401);
  same((await send("/say", { text: "12 x 12" }, "guest")).status, 402);
  same((await send("/permission/code", { email: "a@b.c" }, "guest")).status, 402);
  same((await send("/other")).status, 404);
  same(orders.length, 0);
});

Deno.test("a payment counts only where the membership is sold", async () => {
  const { send } = start([]);
  for (const [app, access] of [[undefined, "permission"], ["ios-store", "permission"], ["ios", "member"]])
    same((await send("", undefined, PAID, undefined, app)).body.access, access);
  same((await send("/say", { text: "12 x 12" }, PAID, undefined, "ios")).status, 402);
});

Deno.test("a member gets in with a parent's yes, and out when it is taken back", async () => {
  const parent = { access: "permission" as const, parent_email: "parent@x.test", name: "Maya" };
  const { send, mails, permissions, chats } = start([SAID], { access: { [CHILD]: parent } });
  same((await send("", undefined, CHILD)).body, parent);
  same((await send("/say", { text: "12 x 12" }, CHILD)).status, 403);
  // The parent's address is known, so the student can't name another.
  const { id } = (await send("/permission/code", { email: "child@x.test" }, CHILD)).body;
  same([mails.length, mails[0].to], [1, "parent@x.test"]);
  for (const words of ["Maya", "Anthropic", "30 days", "short note", "parent or guardian", "take back", "support@numblitz.app", "numblitz.app/privacy"])
    ok(mails[0].text.includes(words), words);
  same((await send("/permission/code", {}, CHILD)).status, 429);
  const code = mails[0].subject.slice(-6);
  same((await send("/permission/enter", { id, code: "x" }, CHILD)).status, 422);
  same((await send("/say", { text: "12 x 12" }, CHILD)).status, 403);
  same((await send("/permission/enter", { id, code }, CHILD)).body, { agreed: true });
  // When the first answer got lost.
  same((await send("/permission/enter", { id, code }, CHILD)).body, { agreed: true });
  same((await send("/say", { text: "12 x 12" }, CHILD)).status, 200);

  await send("/chores", {}, null);
  await send("/chores", {}, null);
  same([mails.length, mails[1].to], [2, "parent@x.test"]);
  const { token } = permissions.get(CHILD)!;
  ok(mails[1].text.includes(`/tutor/permission?token=${token}`));
  same((await send(`/permission?token=${token}`, undefined, null)).body, { name: "Maya" });
  same((await send("/permission/stop", { token }, null)).body, { stopped: true });
  same(chats.size, 0);
  same((await send("", undefined, CHILD)).body.access, "permission");
  same((await send("/permission/stop", { token }, null)).status, 404);
});

Deno.test("no code opens a tutor that a parent had turned off", async () => {
  const { send, mails, orders } = start([], { access: { [CHILD]: { access: "off", parent_email: "parent@x.test" } } });
  same((await send("", undefined, CHILD)).body, {
    access: "permission", parent_email: null, name: null, is_off: true,
  });
  const id = crypto.randomUUID();
  const asks: [string, object?][] = [
    ["/permission/code", { email: "child@x.test" }],
    ["/permission/enter", { id, code: "000000" }],
    ["/say", { text: "12 x 12" }],
    ["/chats"],
  ];
  for (const [path, body] of asks) {
    const { status, body: { detail } } = await send(path, body, CHILD);
    same(status, 403);
    ok(detail.includes("support@numblitz.app"), detail);
  }
  same([mails.length, orders.length], [0, 0]);
});

Deno.test("a code can be tried five times, and only by its account", async () => {
  const access = { access: "permission" as const };
  const other = "00000000-0000-4000-8000-000000000002";
  const { send, mails } = start([], { access: { [CHILD]: access, [other]: access } });
  same((await send("/permission/code", { email: "no address" }, CHILD)).status, 422);
  const { id } = (await send("/permission/code", { email: " Parent@x.test " }, CHILD)).body;
  same(mails[0].to, "parent@x.test");
  const code = mails[0].subject.slice(-6);
  same((await send("/permission/enter", { id, code }, other)).status, 410);
  for (let i = 0; i < 5; i++) same((await send("/permission/enter", { id, code: "000" }, CHILD)).status, 422);
  same((await send("/permission/enter", { id, code }, CHILD)).status, 410);
});

const ORDER: Order = {
  instructions: "Teach.",
  text: "Hi",
  photo: { type: "image/png", data: "QUJD" },
  schema: { type: "object" },
  effort: "low",
  timeoutMs: 1000,
};
const fakeFetch = (status: number, answer: unknown) => {
  const sent: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const send = ((url: string, options: RequestInit) => {
    sent.push({ url, headers: options.headers as Record<string, string>, body: JSON.parse(options.body as string) });
    return Promise.resolve(Response.json(answer, { status }));
  }) as typeof fetch;
  return { sent, send };
};
const reasonOf = (promise: Promise<unknown>) =>
  promise.then(() => "worked", (error) => error instanceof ModelError ? error.reason : "other");

Deno.test("asks Claude directly", async () => {
  const usage = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 10_000, cache_creation_input_tokens: 0 };
  const answer = (stop_reason: string, text = '{"say":"Hi"}') => ({
    id: "msg", type: "message", role: "assistant", model: "claude-sonnet-5-6", stop_reason, usage,
    content: [{ type: "thinking", thinking: "", signature: "" }, { type: "text", text }],
  });
  const claude = (status: number, body: object, spend?: (dollars: number) => Promise<void>) => {
    const { sent, send } = fakeFetch(status, body);
    return { sent, model: createClaude("key", "anthropic/claude-sonnet-5.6", spend, send) };
  };
  const spent: number[] = [];
  const { sent, model } = claude(200, answer("end_turn"), (dollars) => Promise.resolve(void spent.push(dollars)));
  same(await askOnce(model, ORDER), { say: "Hi" });
  const [{ body, url }] = sent;
  ok(url.startsWith("https://api.anthropic.com/v1/messages"));
  same(body.model, "claude-sonnet-5-6");
  same(body.system, [{ type: "text", text: "Teach.", cache_control: { type: "ephemeral" } }]);
  ok(JSON.stringify(body.messages).includes('{"type":"base64","media_type":"image/png","data":"QUJD"}'));
  // A changed photo or instruction costs the model a thought, and not the whole conversation.
  same(body.thinking, { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } });
  same(body.output_config, { effort: "low", format: { type: "json_schema", schema: { type: "object" } } });
  same(spent, [costOf("claude-sonnet-5-6", usage)]);
  same(spent[0].toFixed(4), "0.0050");
  same(await reasonOf(askOnce(claude(200, answer("refusal")).model, ORDER)), "failed");
  same(await reasonOf(askOnce(claude(400, { error: { message: "credit balance is too low" } }).model, ORDER)), "refused");
  same(await reasonOf(askOnce(claude(429, {}).model, ORDER)), "busy");
});

const VENN = (radius: number) => ({
  about: "Three sets",
  lines: [`circle (0, 2), ${radius}`, `circle (-1.73, -1), ${radius}`, `circle (1.73, -1), ${radius}`],
});

Deno.test("measures whether three circles share a middle", () => {
  ok(overlapsIn(draw(VENN(1.9)))!.includes("NO area is inside all three"));
  ok(overlapsIn(draw(VENN(3)))!.includes("the middle, inside all three, is"));
  same(overlapsIn(draw({ about: "", lines: ["circle (0, 0), 1", "circle (5, 0), 1", "circle (0, 0), 0.5"] })), null);
});

Deno.test("draws the picture that the app shows", () => {
  const svg = toSvg(draw({ about: "", lines: ["red line (0, 0), (4, 0)", 'side (0, 0), (4, 0), "$x^2$"'] }));
  ok(svg.includes('stroke="#C62828"') && svg.includes("<g transform"));
  ok(!/NaN|undefined/.test(svg));
});
