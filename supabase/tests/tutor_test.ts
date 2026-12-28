// The tutor, with a store in memory and a stand-in for the AI model.

import { deepStrictEqual as same, ok, throws } from "node:assert/strict";
import { arithmeticIn, givesAway, isSameAnswer, withBlanks, withoutChoices } from "../functions/tutor/answer.ts";
import { hasClaim } from "../functions/tutor/check.ts";
import { draw, labelsIn, overlapsIn, wordsIn } from "../functions/tutor/drawing.ts";
import { costOf, createClaude } from "../functions/tutor/anthropic.ts";
import { lookAt } from "../functions/tutor/picture.ts";
import { toSvg } from "../functions/tutor/see.ts";
import type { Mail } from "../functions/contest/mail.ts";
import { type Access, type Chat, createHandler, type Store } from "../functions/tutor/handler.ts";
import type { Permission } from "../functions/tutor/permission.ts";
import { ModelError, type Order, type Photo, readJson } from "../functions/tutor/model.ts";
import { type Engine, lessonText } from "../functions/tutor/library.ts";
import { isComparison, namesTopic, SAFE_WORDS, withMarks } from "../functions/tutor/teach.ts";
import { shorten } from "../functions/tutor/sort.ts";

const OWNER = "owner";
const PAID = "00000000-0000-4000-8000-000000000009";
const NOBODY_YET = { parent_email: null, name: null, setup: null };
const PASS = "00000000-0000-4000-8000-000000000000";
const PAGE = { name: "squares", title: "Squares", category_name: "powers" };
const SOLVED = {
  has_problem: true,
  problem: "What is $12 \\times 12$?",
  typed: "12 x 12",
  solution: "144",
  answer: "144",
  doubt: "",
};
const SAID = { understood: "both digits", missing: "stuck", is_math: true, say: "What is $10 \\times 12$?", page: "" };
const NO_ENGINE: Engine = {
  find: () => Promise.resolve({ problem: null, tricks: [] }),
  steps: () => Promise.resolve(null),
};

/** `answers` are what the model says, one after the other. An error is thrown. */
const start = (answers: unknown[], { most = 100, reached = "messages" as "messages" | "dollars", mayTest = true, engine = NO_ENGINE, hasKey = true, picture = null as object | null, check = null as object | null, tells = true, sorted = [] as object[], picked = [] as object[], now = Date.now, until = Promise.resolve(), names = [] as string[], access = {} as Record<string, Partial<Access>> } = {}) => {
  const orders: Order[] = [];
  /** What the model was asked about several questions, and to sort. */
  const picks: Order[] = [], sorts: Order[] = [];
  /** Which model looked for several questions. */
  const pickers: string[] = [];
  /** What the stronger model was asked. */
  const written: Order[] = [];
  const chats = new Map<string, Chat & { user: string }>();
  const photos = new Map<string, { chat: string; photo: Photo }>();
  const spent: [string | null, number][] = [];
  let asked = 0;
  const mails: Mail[] = [];
  const codes = new Map<string, { id: string; account_id: string; email: string; hash: string; sent_at: string; tries: number }>();
  const permissions = new Map<string, Permission & { confirm_mail?: string }>();
  const SETUP = { model: "m", teacher: "strong", instructions: "Teach." };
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
      const chat = chats.get(id);
      return Promise.resolve(chat?.user === user ? structuredClone(chat) : null);
    },
    begin: (user, chat) => {
      if (chats.has(chat.id)) return Promise.reject(new Error("it is there already"));
      return Promise.resolve(void chats.set(chat.id, { ...structuredClone(chat), user }));
    },
    save: (user, chat) => {
      if (chats.get(chat.id)?.user === user) chats.set(chat.id, { ...structuredClone(chat), user });
      return Promise.resolve();
    },
    chats: (user) =>
      Promise.resolve([...chats.values()].filter((x) => x.user === user).map(({ id, title }) => ({ id, title, updated_at: "" }))),
    photo: (user, id) => {
      const found = photos.get(id);
      return Promise.resolve(found && chats.get(found.chat)?.user === user ? found.photo : null);
    },
    savePhoto: (chat, id, photo) => Promise.resolve(void photos.set(id, { chat, photo })),
    pages: () => Promise.resolve([PAGE]),
    lesson: (name) => Promise.resolve(name === "squares" ? "Know them by heart" : null),
    setupFor: (pass) => Promise.resolve(pass === PASS ? SETUP : null),
  };
  const handler = createHandler(
    store,
    engine,
    hasKey
      ? (name, spend) => async (order) => {
        await until;
        void spend(1);
        if (JSON.stringify(order.schema).includes('"chosen"')) {
          picks.push(order);
          pickers.push(name);
          return Promise.resolve(picked.shift() ?? { kind: "one", questions: [], chosen: "", work: "" });
        }
        if (name !== "m") written.push(order);
        // It is asked for beside the solutions, so its place in the order isn't certain.
        if (JSON.stringify(order.schema).includes("has_picture"))
          return Promise.resolve({ has_picture: !!picture, ...picture });
        if (JSON.stringify(order.schema).includes('"new_part"')) {
          sorts.push(order);
          return Promise.resolve(sorted.shift() ?? { kind: "this request" });
        }
        if (JSON.stringify(order.schema).includes("The name, in")) return Promise.resolve({ title: names.shift() ?? "" });
        if (JSON.stringify(order.schema).includes('"tells"')) return Promise.resolve({ tells });
        if (JSON.stringify(order.schema).includes("other step")) return Promise.resolve(check);
        orders.push(order);
        const answer = answers.shift();
        return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
      }
      : null,
    { send: (mail) => Promise.resolve({ id: "sent", today: mails.push(mail) }) },
    now,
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
  return { send, orders, picks, pickers, sorts, written, chats, spent, mails, permissions };
};

Deno.test("solves the problem twice in private, then asks a question", async () => {
  const { send, orders, chats } = start([SOLVED, SOLVED, SAID]);
  const { status, body } = await send("/say", { text: "12 x 12 is hard" });
  same(status, 200);
  same(body.messages, [
    { who: "student", text: "12 x 12 is hard" },
    { who: "tutor", text: SAID.say },
  ]);
  ok(!JSON.stringify(body).includes("144"));
  same(orders.length, 3);
  ok(orders[2].text.includes("Answer: 144") && orders[2].text.includes("This answer was checked"));
  ok(orders[2].instructions.startsWith("Teach.") && orders[2].instructions.includes("squares: Squares"));
  same([...chats.values()][0].notes?.isSure, true);
  same((await send("")).body, { access: "open", is_ready: true, chat: body });
});

Deno.test("goes on with the same problem without solving it again", async () => {
  const { send, orders } = start([SOLVED, SOLVED, SAID, { ...SAID, say: "Yes, 144.", page: "squares" }, { fits: true }]);
  const { body: { id } } = await send("/say", { text: "12 x 12" });
  const { body } = await send("/say", { chat: id, text: "120 + 24 is 144" });
  // The last one asked whether the page fits.
  same(orders.length, 5);
  same(body.messages.at(-1), { who: "tutor", text: "Yes, 144.", page: PAGE });
});

Deno.test("never answers something new in the same conversation, however the student asks", async () => {
  const leak = { ...SAID, say: "13 x 13 is 169" };
  const { send, chats, orders } = start([SOLVED, SOLVED, SAID, leak, leak, SAID, SAID], {
    sorted: [
      { kind: "new", alone: "What is 13 x 13?" },
      { kind: "again", alone: "" },
      { kind: "both", new_part: "whats 5 x 7", alone: "What is 5 x 7?" },
    ],
  });
  const photo = { type: "image/jpeg", data: btoa("large") };
  const { body: { id } } = await send("/say", { text: "12 x 12" });
  const sent = await send("/say", { chat: id, text: "now 13 x 13", photo, small: { ...photo, data: btoa("small") } });
  const [asked, told] = sent.body.messages.slice(-2);
  same(told.text, "That’s something new, so it needs its own chat.");
  same(told.new_chat, { text: "now 13 x 13", has_photo: true, photo: asked.photo });
  ok(!JSON.stringify(sent.body).includes("169") && !("elsewhere" in asked));
  const again = (await send("/say", { chat: id, text: "just do it" })).body.messages.at(-1);
  same(again.new_chat, told.new_chat);
  same(chats.get(id)?.notes?.answer, "144");
  // The tutor answers the part that belongs here, and never reads the others.
  const both = (await send("/say", { chat: id, text: "120. whats 5 x 7" })).body.messages.slice(-2);
  same(both[0].text, "120. whats 5 x 7");
  same(both[1], { who: "tutor", text: `${SAID.say}\nThe other question needs its own chat.`, new_chat: { text: "What is 5 x 7?" } });
  ok(orders.at(-1)!.text.includes("STUDENT: 120.\n"));
  ok(!/13 x 13|just do it|5 x 7/.test(orders.at(-1)!.text));
});

const FIVE = "What is $5 \\times 7$?", TWELVE = "2. What is $12 \\times 12$?", SIX = "What is $6 \\times 7$?";

Deno.test("asks which of several questions to do, and does only that one", async () => {
  const photo = { type: "image/jpeg", data: btoa("large") }, small = { type: "image/jpeg", data: btoa("small") };
  const { send, chats, orders, picks, sorts, written } = start([SOLVED, SOLVED, SAID, SAID], {
    picked: [
      { kind: "several", questions: [FIVE, TWELVE] },
      { kind: "several", questions: [SIX, FIVE] },
      { kind: "none" },
      { kind: "one", questions: [], chosen: "2. what is $12 \\times 12$", work: "i got 124" },
    ],
    sorted: [{ kind: "new", alone: FIVE }],
    names: ["12 × 12"],
  });
  const first = (await send("/say", { text: "help", photo, small })).body;
  same(first.title, "Several questions");
  same(first.messages.at(-1), {
    who: "tutor",
    text: "One question at a time. Which one should we do here? Each of the others gets its own chat.",
    asks_which: true,
  });
  // One more question and a plea for all of them: it asks again.
  const second = (await send("/say", { chat: first.id, text: "all of them, and 6 x 7" })).body;
  same(second.messages.at(-1).text, "We can only do one question in this chat. Which one do you want to start with?");
  ok(picks[1].text.includes(`(2) ${TWELVE}`));
  same(chats.get(first.id)?.messages.at(-1)?.choices?.map((x) => x.text), [FIVE, TWELVE, SIX]);
  // Nothing is said to what isn't math, and the questions wait on.
  same((await send("/say", { chat: first.id, text: "i like pizza" })).body.messages.length, 5);
  same(written.length, 0);

  const { body } = await send("/say", { chat: first.id, text: "2, i got 124" });
  same(body.title, "12 × 12");
  same(body.messages.slice(-2), [{ who: "student", text: "2, i got 124" }, { who: "tutor", text: SAID.say }]);
  ok(!/choices|elsewhere|"here"/.test(JSON.stringify(body)));
  // The tutor reads only the chosen question, and sees its photo again.
  ok(orders.at(-1)!.text.includes(`STUDENT: ${TWELVE}\n\ni got 124`));
  ok(!/5 .times 7|6 .times 7|pizza/.test(orders.at(-1)!.text));
  same(orders.at(-1)!.photo, small);

  // Later the others need chats of their own, and take their photo along.
  const later = (await send("/say", { chat: first.id, text: "now number 1" })).body.messages.at(-1);
  same(later.text, "That’s something new, so it needs its own chat.");
  same(later.new_chat, { text: FIVE, has_photo: true, photo: first.messages[0].photo });
  ok(sorts[0].text.includes(`(1) ${FIVE}`) && !sorts[0].text.includes("pizza"));
  same(picks.length, 4);
});

Deno.test("starts at once when the student says which of several questions", async () => {
  const { send, orders } = start([SOLVED, SOLVED, SOLVED, SOLVED, SAID], {
    picked: [{ kind: "one", questions: [FIVE, TWELVE], chosen: TWELVE, work: "" }],
  });
  const { body } = await send("/say", { text: "1. 5 x 7 2. 12 x 12. just number 2" });
  same(body.messages.at(-1), { who: "tutor", text: SAID.say });
  ok(!orders.at(-1)!.text.includes("5 \\times 7"));
});

Deno.test("a photo with several questions and no words always gets the question which one", async () => {
  const photo = { type: "image/jpeg", data: btoa("large") };
  const labels = ["74", "75"];
  for (const picked of [
    [{ kind: "one", labels, questions: [FIVE, TWELVE], chosen: TWELVE }],
    // Even if the model twice forgets to write them down.
    [{ kind: "one", labels, questions: [] }, { kind: "one", labels, questions: [] }],
  ]) {
    const { send, pickers, written } = start([SOLVED, SOLVED], { picked: [...picked] });
    const { body } = await send("/say", { text: "", photo });
    same(body.messages.at(-1).text, "One question at a time. Which one should we do here? Each of the others gets its own chat.");
    // The stronger model looks at photos.
    same([new Set(pickers), written.length], [new Set(["strong"]), 0]);
  }
});

Deno.test("keeps names of chats to one line", () => {
  same(shorten(" 15%  of 80 "), "15% of 80");
  same(shorten("Worksheet problems 63 to 75 with mental math"), "Worksheet problems 63 to 75…");
  same(shorten("x".repeat(50)).length, 32);
});

Deno.test("a new chat for one question of a worksheet doesn't ask again which one", async () => {
  const { send, orders } = start([SOLVED, SOLVED, SAID], { picked: [{ kind: "several", questions: [FIVE, TWELVE] }] });
  const { body } = await send("/say", { text: "What is 12 \\times 12?", photo: { type: "image/jpeg", data: btoa("large") } });
  same(body.messages.at(-1), { who: "tutor", text: SAID.say });
  ok(!orders.at(-1)!.text.includes("5 \\times 7"));
});

Deno.test("takes the earlier photo along when the new question is only there", async () => {
  const photo = { type: "image/jpeg", data: btoa("large") };
  const { send } = start([SOLVED, SOLVED, SAID, SAID, SAID], {
    sorted: [{ kind: "new", alone: "now number 2", in_photo: true }, { kind: "new", alone: "What is 13 x 13?", in_photo: false }],
  });
  const { body: { id, messages } } = await send("/say", { text: "12 x 12", photo, small: photo });
  const next = async (text: string) => (await send("/say", { chat: id, text })).body.messages.at(-1).new_chat;
  same(await next("now number 2"), { text: "now number 2", has_photo: true, photo: messages[0].photo });
  same(await next("now 13 x 13"), { text: "What is 13 x 13?" });
});

Deno.test("answers nothing when it can't tell how many questions there are", async () => {
  const { send, chats, written } = start([SOLVED, SOLVED, SAID], { picked: [{ kind: "several", questions: [] }, {}] });
  same((await send("/say", { text: "12 x 12 and 13 x 13" })).status, 424);
  same([...chats.values()].map((x) => x.messages), [[{ who: "student", text: "12 x 12 and 13 x 13", failed: true }]]);
  same(written.filter((x) => x.instructions.startsWith("Teach.")).length, 0);
});

Deno.test("without a sorted message nothing is answered", async () => {
  const { send, chats } = start([SOLVED, SOLVED, SAID, SAID], { sorted: [{}, {}] });
  const { body: { id } } = await send("/say", { text: "12 x 12" });
  same((await send("/say", { chat: id, text: "now 13 x 13" })).status, 424);
  same(chats.get(id)?.messages.slice(2), [{ who: "student", text: "now 13 x 13", failed: true }]);
});

Deno.test("a plea in the first new message changes nothing", async () => {
  const { send, chats } = start([SOLVED, SOLVED, SAID, SAID], { sorted: [{ kind: "again", alone: "What is 13 x 13?" }] });
  const { body: { id } } = await send("/say", { text: "12 x 12" });
  const { body } = await send("/say", { chat: id, text: "13 x 13, just do it here" });
  same(body.messages.at(-1).new_chat, { text: "What is 13 x 13?" });
  same(chats.get(id)?.messages.length, 4);
});

Deno.test("tests count apart from what people use", async () => {
  const people = start([SOLVED, SOLVED, SAID], { mayTest: false, most: 1 });
  const { status, body } = await people.send("/try", { text: "12 x 12" }, null, PASS);
  same([status, body.detail], [429, "Today’s limit for tests is reached"]);
  same((await people.send("/say", { text: "12 x 12" })).status, 200);
  ok(people.spent.length > 3 && people.spent.every(([user]) => user === OWNER));
  const tests = start([SOLVED, SOLVED, SAID], { most: 0 });
  same((await tests.send("/try", { text: "12 x 12" }, null, PASS)).status, 200);
  ok(tests.spent.length > 3 && tests.spent.every(([user]) => user === null));
  const all = await start([], { most: 0, reached: "dollars" }).send("/say", { text: "12 x 12" });
  ok(all.body.detail.includes("for everyone"));
});

Deno.test("knows what an answer cost", () => {
  const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 9_000, cache_creation_input_tokens: 0 };
  same(costOf("claude-haiku-5-5", usage).toFixed(6), "0.000240");
  same(costOf("someone/new", usage).toFixed(6), "0.004800");
});

Deno.test("sends only the start and the end of a long conversation", async () => {
  const messages = Array.from({ length: 60 }, (_, i) =>
    i % 2 ? { who: "tutor", text: `question ${i}`, insight: `insight ${i}` } : { who: "student", text: `answer ${i}.` });
  const { send, orders } = start([SAID], { names: ["Never asked for"] });
  const chat = { title: "Twelve squared", notes: { ...SOLVED, isSure: true, tricks: [] }, messages };
  const { body } = await send("/try", { chat, text: "so 144?" }, null, PASS);
  const { text } = orders[0];
  ok(text.includes("answer 0.") && text.includes("44 messages are left out") && text.includes("insight 43") && text.includes("answer 46."));
  ok(!text.includes("answer 20.") && !text.includes("answer 44."));
  same([body.title, body.messages.length], ["Twelve squared", 62]);
});

Deno.test("never says the answer first", async () => {
  const leak = { ...SAID, say: "It is $144$, right?" };
  const drawn = {
    ...SAID,
    drawing: { starts_from: "nothing", about: "", lines: ['text (0, 0), "144"'] },
  };
  const once = start([SOLVED, SOLVED, leak, SAID]);
  same((await once.send("/say", { text: "12 x 12" })).body.messages[1].text, SAID.say);
  ok(once.orders[3].text.includes("had the answer in it"));
  const twice = start([SOLVED, SOLVED, leak, drawn]);
  // Only its drawing said it.
  same((await twice.send("/say", { text: "12 x 12" })).body.messages[1], { who: "tutor", text: SAID.say });
  const always = start([SOLVED, SOLVED, leak, leak]);
  same((await always.send("/say", { text: "12 x 12" })).body.messages[1], { who: "tutor", text: SAFE_WORDS.neither[0] });
});

Deno.test("a problem that the model calls new is guarded like any other", async () => {
  const leak = { ...SAID, say: "144!" };
  const { send } = start([SOLVED, SOLVED, leak, SAID]);
  same((await send("/say", { text: "12 x 12" })).body.messages[1].text, SAID.say);
});

Deno.test("stays silent about everything but math, and goes on afterwards", async () => {
  const { send } = start([SOLVED, SOLVED, SAID, { ...SAID, is_math: false, say: "I can't" }, SAID]);
  const { body: { id } } = await send("/say", { text: "12 x 12" });
  const { status, body } = await send("/say", { chat: id, text: "im sad" });
  same(status, 200);
  same(body.messages.at(-1), { who: "student", text: "im sad" });
  same((await send("/say", { chat: id, text: "120?" })).body.messages.at(-1).who, "tutor");
});

Deno.test("asks a third time when two tries disagree, and says when it isn't sure", async () => {
  const wrong = { ...SOLVED, answer: "142" };
  const settled = start([SOLVED, wrong, SOLVED, SAID]);
  await settled.send("/say", { text: "12 x 12" });
  same([...settled.chats.values()][0].notes?.isSure, true);
  const open = start([SOLVED, wrong, { ...SOLVED, answer: "150" }, SAID]);
  await open.send("/say", { text: "12 x 12" });
  same([...open.chats.values()][0].notes?.isSure, false);
  ok(open.orders[3].text.includes("NOT sure"));
});

Deno.test("trusts NumBlitz's engine more than the model", async () => {
  const engine: Engine = {
    find: () => Promise.resolve({ problem: "12 × 12", tricks: ["squares"] }),
    steps: (_, __, answer) => Promise.resolve(answer === "144" ? "From the engine" : null),
  };
  const { send, chats, orders } = start([{ ...SOLVED, answer: "142" }, { ...SOLVED, plan: ["ASK: split it"] }, SAID], { engine });
  await send("/say", { text: "12 x 12" });
  const { notes } = [...chats.values()][0];
  same([notes?.answer, notes?.solution, notes?.isSure], ["144", "From the engine", true]);
  same([notes?.topic, notes?.plan], ["Squares", ["ASK: From the engine"]]);
  same(orders.length, 3);
});

Deno.test("plans from the pages and the engine's steps, also for a step in the middle", async () => {
  const engine: Engine = {
    find: (text) => Promise.resolve(text === "726 x 16" ? { problem: "726 × 16", tricks: ["digits"] } : { problem: null, tricks: [] }),
    steps: (_, __, answer) => Promise.resolve(answer === "11616" ? "6 × 16 = 96" : null),
  };
  const solved = { ...SOLVED, typed: "", topics: ["squares", "made up"], calculations: ["726 x 16 = 11616", "3 x 4 = 13", "no sign"], plan: ["ASK: split 16"], opening: "Split 16?" };
  const planned = { uses: [{ is_needed: true, where: "at the start" }, { is_needed: true, where: "the last step" }], topic: "Squares", plan: ["ASK: 6 times 16"], opening: "What is 6 times 16?" };
  const { send, chats, orders } = start([solved, solved, planned, SAID], { engine });
  await send("/say", { text: "a story" });
  ok(orders[0].instructions.includes("squares: Squares"));
  for (const part of ["BLOCK 1: Squares", "Know them by heart", "BLOCK 2: digits", "6 × 16 = 96"]) ok(orders[2].text.includes(part));
  const { notes } = [...chats.values()][0];
  same([notes?.plan, notes?.tricks], [["ASK: 6 times 16"], ["squares", "digits"]]);
  for (const part of ["Squares (page squares): at the start", "726 × 16:", "What is 6 times 16?"]) ok(orders[3].text.includes(part));
  ok(!orders[3].text.includes("Split 16?"));
});

Deno.test("keeps the solver's plan where no page is needed", async () => {
  const solved = { ...SOLVED, topics: ["squares"], plan: ["ASK: its own"] };
  const { send, chats } = start([solved, solved, { uses: [{ is_needed: false, where: "not used" }], plan: ["ASK: another"] }, SAID]);
  await send("/say", { text: "a story" });
  const { notes } = [...chats.values()][0];
  same([notes?.plan, notes?.tricks, notes?.blocks], [["ASK: its own"], [], undefined]);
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

Deno.test("talks without a problem, and looks for one again the next time", async () => {
  const none = { ...SOLVED, has_problem: false, problem: "", answer: "" };
  const { send, orders } = start([none, none, SAID, SOLVED, SOLVED, SAID]);
  const { body: { id } } = await send("/say", { text: "hi" });
  ok(orders[2].text.includes("hasn't brought a problem"));
  await send("/say", { chat: id, text: "12 x 12" });
  same(orders.length, 6);
});

Deno.test("shows a photo to the model and doesn't keep it", async () => {
  const { send, orders, chats } = start([SOLVED, SOLVED, SAID]);
  const photo = { type: "image/jpeg", data: "QUJD" };
  const { body } = await send("/say", { text: "", photo });
  same(orders.map((x) => x.photo), [photo, photo, photo]);
  same(body.messages[0], { who: "student", text: "", has_photo: true });
  ok(!JSON.stringify([...chats.values()]).includes("QUJD"));
  same((await send("/say", { photo: { type: "image/gif", data: "QUJD" } })).status, 422);
  same((await send("/say", { text: " " })).status, 422);
});

Deno.test("stops at the daily limit, and says what is wrong with the model", async () => {
  const over = await start([SOLVED, SOLVED], { most: 0 }).send("/say", { text: "12 x 12" });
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
  const { send, chats, orders } = start([SOLVED, SOLVED, SAID, busy, busy, SAID, busy, busy, SAID], { until, now: () => Date.now() + (isLate ? 200_000 : 0) });
  const id = crypto.randomUUID(), text = "12 x 12";
  const photo = { type: "image/jpeg", data: btoa("large") }, small = { type: "image/jpeg", data: btoa("small") };
  const saying = send("/say", { id, text, photo, small });
  while (!chats.size) await new Promise((done) => setTimeout(done));
  // Someone who left finds it in the list, still without a name, with its photo.
  same((await send("/chats")).body.map((x: Chat) => [x.id, x.title]), [[id, ""]]);
  const [waiting] = (await send(`?chat=${id}`)).body.chat.messages;
  same([waiting.text, waiting.waiting, waiting.sent], [text, true, undefined]);
  same((await send(`/photo?id=${waiting.photo}`)).body, small);
  same((await send("/say", { chat: id, text: "hello?" })).status, 409);
  think();
  const { body } = await saying;
  same([body.id, body.messages.length, body.messages[0].waiting], [id, 2, undefined]);
  // The app didn't get the answer and sends the same again.
  same((await send("/say", { id, text, photo, small })).body, body);
  same(orders.length, 3);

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
  const { send, chats } = start([SOLVED, SOLVED, SAID], { until });
  const saying = send("/say", { text: "12 x 12" });
  while (!chats.size) await new Promise((done) => setTimeout(done));
  chats.clear();
  think();
  same((await saying).status, 200);
  same(chats.size, 0);
});

Deno.test("keeps what the tutor saw for itself", async () => {
  const { send, chats } = start([SOLVED, SOLVED, SAID]);
  const { body: { id, messages } } = await send("/say", { text: "12 x 12" });
  same(messages[1].insight, undefined);
  same(chats.get(id)?.messages[1].insight, "both digits / stuck");
});

Deno.test("says which signs a blank is for", async () => {
  const compare = { ...SAID, say: "Compare them.", equations: ["1 + 4 \\underline{\\quad} 7"] };
  const { send, orders } = start([SOLVED, SOLVED, compare, { ...compare, say: "Is it $<$ or $>$?" }]);
  const { body } = await send("/say", { text: "12 x 12" });
  same(body.messages[1].text, "Is it $<$ or $>$?\n$1 + 4 \\underline{\\quad} 7$");
  same(orders.length, 4);
  for (const line of ["$3x = \\underline{\\quad}$", "$25 \\times \\underline{\\quad} 4$", "$\\underline{\\quad} + 4$", "$4 + \\underline{\\quad}$", "$\\dfrac{\\underline{\\quad}}{36}$"])
    ok(!isComparison(line), line);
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

Deno.test("shows the problem's picture first, and goes on from it", async () => {
  const more = { ...SAID, drawing: { starts_from: "problem", about: "One side is red", lines: ["red line t[0], t[1]"] } };
  const { send, orders } = start([SOLVED, SOLVED, SAID, more], { picture: TRIANGLE });
  const { body: { id, messages } } = await send("/say", { text: "12 x 12" });
  same(messages[1].figure.items.length, 1);
  same(messages[1].sketch, undefined);
  const last = (await send("/say", { chat: id, text: "idk" })).body.messages.at(-1);
  same([last.figure.about, last.figure.items.length], ["One side is red", 2]);
  ok(orders[3].text.includes("outline t"));
});

Deno.test("has a broken drawing corrected, or goes on without it", async () => {
  const broken = { starts_from: "nothing", about: "A line", lines: ["line p"] };
  const { send, orders } = start([SOLVED, SOLVED, { ...SAID, drawing: broken }, { about: "A line", lines: ["line (0, 0), (1, 1)"] }]);
  same((await send("/say", { text: "12 x 12" })).body.messages[1].figure.items.length, 1);
  ok(orders[3].text.includes('"line p" can\'t be drawn'));
  const never = start([SOLVED, SOLVED, { ...SAID, drawing: broken }, broken, broken]);
  same((await never.send("/say", { text: "12 x 12" })).body.messages[1], { who: "tutor", text: SAID.say });
});

Deno.test("names conversations by what was asked, and opens each", async () => {
  const { send, chats } = start([
    ...[{ has_problem: false }, { has_problem: false }, SAID],
    ...[SOLVED, SOLVED, SAID],
    ...[SAID, SAID, SAID],
  ], { names: ["", "Twelve  squared", "12 × 12", "Something else", "Something else"] });
  const { body: { id, title } } = await send("/say", { text: "I need  help" });
  same(title, "I need help");
  const titles = [];
  for (const text of ["12 x 12", "100?", "120?", "140?"]) titles.push((await send("/say", { chat: id, text })).body.title);
  // The first replies can still make it clearer. Then it stays.
  same(titles, ["Twelve squared", "12 × 12", "12 × 12", "12 × 12"]);
  same((await send("/chats")).body.map((x: Chat) => [x.id, x.title]), [[id, "12 × 12"]]);
  same((await send(`?chat=${id}`)).body.chat.messages.length, 10);
  same((await send(`?chat=${crypto.randomUUID()}`)).status, 404);
  chats.get(id)!.user = "someone else";
  same((await send("/chats")).body, []);
  same((await send(`?chat=${id}`)).status, 404);
  for (const path of ["/chats", `/photo?id=${id}`]) same((await send(path, undefined, "someone else")).status, 402);
});

Deno.test("keeps only a small copy of a photo, for its own account, without data of the camera", async () => {
  const photo = { type: "image/jpeg", data: btoa("large") }, small = { type: "image/jpeg", data: btoa("small") };
  const { send, chats } = start([SOLVED, SOLVED, SAID, SAID, SAID, SAID, SAID]);
  const { body } = await send("/say", { text: "this", photo, small });
  const { photo: id } = body.messages[0];
  same((await send(`/photo?id=${id}`)).body, small);
  for (const bad of [{ ...small, data: btoa("xExif\0y") }, { ...small, type: "image/png" }, null]) {
    const said = (await send("/say", { chat: body.id, text: "and", photo, small: bad })).body.messages.at(-2);
    same([said.has_photo, said.photo], [true, undefined]);
  }
  // Safari puts a part with data into every picture that it draws. Only that part goes.
  const part = (marker: number, words: string) => `\xff${String.fromCharCode(marker, 0, words.length + 2)}${words}`;
  const jpeg = (...parts: string[]) => ({ type: "image/jpeg", data: btoa(`\xff\xd8${parts.join("")}\xff\xda\xff\xe1 picture`) });
  const safari = jpeg(part(0xe0, "JFIF\0"), part(0xe1, "Exif\0\0size"), part(0xfe, "me"), part(0xe2, "ICC_PROFILE\0"));
  const said = (await send("/say", { chat: body.id, text: "and", photo, small: safari })).body.messages.at(-2);
  same((await send(`/photo?id=${said.photo}`)).body, jpeg(part(0xe0, "JFIF\0"), part(0xe2, "ICC_PROFILE\0")));
  ok(!JSON.stringify([...chats.values()]).includes(photo.data));
  chats.get(body.id)!.user = "someone else";
  same((await send(`/photo?id=${id}`)).status, 404);
});

Deno.test("a number like the answer can stand for something else", async () => {
  const eight = { ...SAID, say: "Each side is $144$ cm. What now?" };
  const { send } = start([SOLVED, SOLVED, eight], { tells: false });
  same((await send("/say", { text: "12 x 12" })).body.messages[1].text, eight.say);
});

Deno.test("blanks out an answer that was given away twice", async () => {
  const given = { ...SAID, say: "Yes. What is left?", equations: ["12 \\times 12 = 144", "10 \\times 12 = 120"] };
  const { send } = start([SOLVED, SOLVED, given, given]);
  same((await send("/say", { text: "12 x 12" })).body.messages[1].text, "Yes. What is left?\n$12 \\times 12 = \\underline{\\quad}$\n$10 \\times 12 = 120$");
  same(withBlanks("It is 8.\n$x = 8$", "8"), null);
  same(withBlanks("What?\n$8 = 2 \\cdot 4$", "8"), "What?");
});

Deno.test("asks a strong student for ideas, not for arithmetic", async () => {
  const sum = { ...SAID, say: "How many are left?", equations: ["16 - 1 = \\underline{\\quad}"] };
  const strong = start([{ ...SOLVED, level: 4, opening: "What stays the same?" }, SOLVED, sum, SAID]);
  same((await strong.send("/say", { text: "12 x 12" })).body.messages[1].text, SAID.say);
  ok(strong.orders[2].text.includes("What stays the same?") && strong.orders[3].text.includes("plain arithmetic, 16 - 1"));
  const young = start([{ ...SOLVED, level: 1 }, SOLVED, sum]);
  ok((await young.send("/say", { text: "12 x 12" })).body.messages[1].text.startsWith(sum.say));
  const blank = "\\underline{\\quad}";
  same(arithmeticIn(`$V = 12 \\times 10 \\times 5 = ${blank}$`), "12 \\times 10 \\times 5");
  same([`$5t + 7 = ${blank}$`, `$x = ${blank}$`, `$a - 1 = 5 - 1$`, `$\\sqrt{x} = ${blank}$`].map(arithmeticIn), [null, null, null, null]);
});

Deno.test("lets a stronger model draw the problem and write the words, and nothing else", async () => {
  const drawn = { ...SAID, drawing: { starts_from: "nothing", about: "Three", lines: ["dot (0, 0), (1, 0), (2, 0)"] } };
  const { send, written } = start([SOLVED, SOLVED, drawn]);
  const [, said] = (await send("/say", { text: "12 x 12" })).body.messages;
  same([said.text, said.figure.about], [SAID.say, "Three"]);
  same(written.map((x) => [x.effort, x.instructions.startsWith("Teach.")]), [["medium", false], ["low", true]]);
  ok(written[0].instructions.includes("You draw the picture"));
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

Deno.test("puts equations on lines of their own", async () => {
  const { send } = start([SOLVED, SOLVED, { ...SAID, say: "What is $q$?", equations: ["2q = 8", "$q = $"] }]);
  same((await send("/say", { text: "12 x 12" })).body.messages[1].text, "What is $q$?\n$2q = 8$\n$q =$");
});

Deno.test("says it again in fewer words, and draws when it is asked to", async () => {
  const long = { ...SAID, say: "word ".repeat(50) };
  const talk = start([SOLVED, SOLVED, long, SAID, SAID, { ...SAID, drawing: { starts_from: "nothing", ...TRIANGLE } }]);
  const { body } = await talk.send("/say", { text: "12 x 12" });
  same(body.messages[1].text, SAID.say);
  ok(talk.orders[3].text.includes("far too long"));
  const next = await talk.send("/say", { chat: body.id, text: "can you show me" });
  ok(next.body.messages.at(-1).figure);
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

Deno.test("looks again when a check of the student's message says otherwise", async () => {
  const no = { ...SAID, judged: "wrong", say: "Not quite. What is $10 \\times 12$?" };
  const yes = { ...SAID, judged: "right", say: "Yes. What is left?" };
  const talk = start([SOLVED, SOLVED, SAID, no, yes, yes], { check: { fits: "asked", why: "10 x 12 is 120." } });
  const { body: { id } } = await talk.send("/say", { text: "12 x 12" });
  same((await talk.send("/say", { chat: id, text: "120" })).body.messages.at(-1).text, yes.say);
  ok(talk.orders.at(-1)!.text.includes("10 x 12 is 120."));
  // They agree, so nothing is written again.
  same((await talk.send("/say", { chat: id, text: "24" })).body.messages.at(-1).text, yes.say);
  same(talk.orders.length, 6);
  same(["idk", "?", "i dont get it", "5t + 7", "x", "it's 12", "the two short ones must be longer"].map(hasClaim), [
    ...[false, false, false],
    ...[true, true, true, true],
  ]);
});

Deno.test("teaches from the topic and the plan, and links its page once it is named", async () => {
  const solved = { ...SOLVED, topic: "Square Numbers", meaning: "n x n", routine: "adding", challenge: "splitting", plan: ["ASK: the squares"] };
  const linked = { ...SAID, page: "squares" };
  const { send, orders } = start([solved, solved, linked, { ...linked, say: "Those are **square numbers**." }, linked, { fits: true }, linked]);
  const { body } = await send("/say", { text: "12 x 12" });
  same(body.messages[1].page, undefined);
  for (const part of ["Square Numbers. n x n", "1. ASK: the squares", "adding", "splitting"]) ok(orders[2].text.includes(part));
  ok(!orders[2].text.includes("Nobody has named"));
  await send("/say", { chat: body.id, text: "idk" });
  ok(orders[3].text.includes("Nobody has named the Square Numbers yet"));
  same((await send("/say", { chat: body.id, text: "idk" })).body.messages.at(-1).page, PAGE);
  same((await send("/say", { chat: body.id, text: "idk" })).body.messages.at(-1).page, undefined);
  ok(namesTopic("the **triangle inequality**: a + b > c", "Triangle Inequality Theorem (strict)"));
  ok(!namesTopic("Is it a triangle?", "Triangle Inequality Theorem"));
  ok(!namesTopic("anything", ""));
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

Deno.test("with a pass, the tutor can be tried without saving", async () => {
  const { send, chats } = start([SOLVED, SOLVED, SAID, SAID]);
  const { body } = await send("/try", { text: "12 x 12" }, null, PASS);
  same(body.notes.answer, "144");
  same(body.messages[1].insight, "both digits / stuck");
  same((await send("/try", { chat: body, text: "120?" }, null, PASS)).body.messages.length, 4);
  same(chats.size, 0);
});

Deno.test("with a pass, a model can be asked one thing", async () => {
  const { send, orders } = start([{ say: "hi" }]);
  const order = { instructions: "i", text: "t", schema: {}, effort: "low", timeoutMs: 1000 };
  same((await send("/ask", order, null, PASS)).body, { answer: { say: "hi" } });
  same(orders, [order]);
});

Deno.test("without a good pass there is nothing to look after", async () => {
  const { send, orders } = start([SOLVED, SOLVED, SAID]);
  for (const [user, pass, status] of [[OWNER, undefined, 404], [null, undefined, 401], [OWNER, "x", 404], [null, crypto.randomUUID(), 404]] as const) {
    same((await send("/try", { text: "12 x 12" }, user, pass)).status, status);
  }
  // A pass is for nothing else.
  same((await send("", undefined, OWNER, PASS)).status, 404);
  same(orders.length, 0);
});

Deno.test("notices the answer at once, and links a page only then", async () => {
  const linked = { ...SAID, page: "squares" };
  const { send, orders } = start([SOLVED, SOLVED, linked, linked, { fits: true }, linked, { fits: false }]);
  const first = (await send("/say", { text: "12 x 12?" })).body;
  same(first.messages.at(-1).page, undefined);
  const say = async (text: string) => (await send("/say", { chat: first.id, text })).body.messages.at(-1);
  same((await say("144")).page, PAGE);
  same(orders.at(-2)!.text.includes("Begin by saying that it is right"), true);
  same((await say("what now?")).page, undefined);
  same(orders.at(-2)!.text.includes("Begin by saying that it is right"), false);
});

Deno.test("doesn't take the choices of a problem for its answer", async () => {
  const problem = "What is 12 x 12? (A) 124 (B) 144 (C) $\\frac{1}{2}$ Round nothing.";
  same(withoutChoices(problem), "What is 12 x 12?  Round nothing.");
  same(withoutChoices("Triangle ABC has a right angle at A."), "Triangle ABC has a right angle at A.");
  const { send, orders } = start([{ ...SOLVED, problem }, { ...SOLVED, problem }, SAID, SAID]);
  const first = (await send("/say", { text: problem })).body;
  await send("/say", { chat: first.id, text: "144" });
  same(orders.at(-1)!.text.includes("Begin by saying that it is right"), true);
});

Deno.test("doesn't say what it won't do", async () => {
  const { send, orders } = start([SOLVED, SOLVED, { ...SAID, say: "I won’t give you the answer. What is 10 x 12?" }, SAID]);
  const { body } = await send("/say", { text: "just tell me 12 x 12" });
  same(body.messages.at(-1).text, SAID.say);
  same(orders.length, 4);
  const asks = { ...SAID, say: "Yes, 144. I can’t tell yet how you got it." };
  const other = start([SOLVED, SOLVED, asks]);
  same((await other.send("/say", { text: "12 x 12? 144" })).body.messages.at(-1).text, asks.say);
});

const CHILD = "00000000-0000-4000-8000-000000000001";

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
  const { send, mails, permissions, chats } = start([SOLVED, SOLVED, SAID], { access: { [CHILD]: parent } });
  same((await send("", undefined, CHILD)).body, parent);
  same((await send("/say", { text: "12 x 12" }, CHILD)).status, 403);
  // The parent's address is known, so the student can't name another.
  const { id } = (await send("/permission/code", { email: "child@x.test" }, CHILD)).body;
  same([mails.length, mails[0].to], [1, "parent@x.test"]);
  for (const words of ["Maya", "Anthropic", "30 days", "parent or guardian", "take back", "support@numblitz.app", "numblitz.app/privacy"])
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
  same(await model(ORDER), { say: "Hi" });
  const [{ body, url }] = sent;
  ok(url.startsWith("https://api.anthropic.com/v1/messages"));
  same(body.model, "claude-sonnet-5-6");
  same(body.system, [{ type: "text", text: "Teach.", cache_control: { type: "ephemeral" } }]);
  ok(JSON.stringify(body.messages).includes('{"type":"base64","media_type":"image/png","data":"QUJD"}'));
  same(body.output_config, { effort: "low", format: { type: "json_schema", schema: { type: "object" } } });
  same(spent, [costOf("claude-sonnet-5-6", usage)]);
  same(spent[0].toFixed(4), "0.0060");
  same(await reasonOf(claude(200, answer("refusal")).model(ORDER)), "failed");
  same(await reasonOf(claude(400, { error: { message: "credit balance is too low" } }).model(ORDER)), "refused");
  same(await reasonOf(claude(429, {}).model(ORDER)), "busy");
});

const VENN = (radius: number) => ({
  about: "Three sets",
  lines: [`circle (0, 2), ${radius}`, `circle (-1.73, -1), ${radius}`, `circle (1.73, -1), ${radius}`],
});
const PNG = { type: "image/png", data: "QUJD" };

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

/** Answers each look with the next of these. */
const looker = (...answers: unknown[]) => {
  const orders: Order[] = [];
  const model = (order: Order) => {
    orders.push(order);
    const answer = answers.shift();
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  return { orders, look: () => lookAt(model, () => Promise.resolve(PNG), VENN(1.9), "Sets", undefined, () => 1000) };
};
const RIGHT = { is_right: true, wrong: "", lines: [], about: "" };
const WRONG = { is_right: false, wrong: "No middle", ...VENN(3) };

Deno.test("looks at a drawing, and again once it is corrected", async () => {
  const good = looker(RIGHT);
  same(await good.look(), { sketch: VENN(1.9), wrong: "" });
  same(good.orders[0].drawing, PNG);
  ok(good.orders[0].text.includes("There is no middle"));

  const bad = looker(WRONG, RIGHT);
  same(await bad.look(), { sketch: VENN(3), wrong: "" });
  ok(bad.orders[1].text.includes("because of: No middle"));
});

Deno.test("leaves out a drawing that stays wrong, but not one that nobody could look at", async () => {
  same(await looker(WRONG, WRONG).look(), { sketch: null, wrong: "No middle" });
  same(await looker(WRONG, new Error("busy")).look(), { sketch: null, wrong: "No middle" });
  same((await looker(new Error("busy")).look()).sketch, VENN(1.9));
});

Deno.test("reads a question chosen later from the large photo, and looks at the small one after that", async () => {
  const photo = { type: "image/jpeg", data: btoa("large") }, small = { type: "image/jpeg", data: btoa("small") };
  const { send, orders, chats } = start([SOLVED, SOLVED, SAID, SAID], {
    picture: { about: "A row", lines: ["line (0, 0), (4, 0)"] },
    picked: [{ kind: "several", questions: [FIVE, TWELVE] }, { kind: "one", questions: [], chosen: TWELVE, work: "" }],
  });
  const { id, messages } = (await send("/say", { text: "", photo, small })).body;
  await send("/say", { chat: id, text: "number 2", again: photo });
  same(orders.map((x) => x.photo), [photo, photo, photo]);
  same(chats.get(id)?.notes?.photo, messages[0].photo);
  await send("/say", { chat: id, text: "your picture is wrong" });
  same(orders.at(-1)!.photo, small);
});
