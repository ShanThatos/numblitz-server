// The tutor, with a store in memory and a stand-in for the AI model.

import { deepStrictEqual as same, ok } from "node:assert/strict";
import { givesAway, isSameAnswer } from "../functions/tutor/answer.ts";
import { readDrawing } from "../functions/tutor/drawing.ts";
import { createGateway, readGatewayCredit } from "../functions/tutor/gateway.ts";
import { createGemini } from "../functions/tutor/gemini.ts";
import { type Chat, createHandler, type Store } from "../functions/tutor/handler.ts";
import { ModelError, type Order, readJson } from "../functions/tutor/model.ts";
import type { Engine } from "../functions/tutor/solve.ts";
import { SAFE_WORDS } from "../functions/tutor/teach.ts";

const OWNER = "owner";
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
const SAID = { insight: "stuck", is_math: true, new_problem: false, say: "What is $10 \\times 12$?", page: "" };
const NO_ENGINE: Engine = {
  find: () => Promise.resolve({ problem: null, tricks: [] }),
  steps: () => Promise.resolve(null),
};

/** `answers` are what the model says, one after the other. An error is thrown. */
const start = (answers: unknown[], { most = 100, engine = NO_ENGINE, hasKey = true } = {}) => {
  const orders: Order[] = [];
  const chats = new Map<string, Chat & { user: string }>();
  let asked = 0;
  const store: Store = {
    userId: (request) => Promise.resolve(request.headers.get("Authorization")),
    setup: (user) => Promise.resolve(user === OWNER ? { model: "m", instructions: "Teach." } : null),
    count: () => Promise.resolve(asked++ < most),
    latest: (user) => Promise.resolve([...chats.values()].filter((x) => x.user === user).at(-1) ?? null),
    chat: (user, id) => {
      const chat = chats.get(id);
      return Promise.resolve(chat?.user === user ? structuredClone(chat) : null);
    },
    save: (user, { id, ...rest }) => {
      const key = id ?? crypto.randomUUID();
      chats.set(key, { ...structuredClone(rest), id: key, user });
      return Promise.resolve(key);
    },
    pages: () => Promise.resolve([PAGE]),
    holder: (pass) => Promise.resolve(pass === PASS ? OWNER : null),
  };
  const handler = createHandler(
    store,
    engine,
    hasKey
      ? () => (order) => {
        orders.push(order);
        const answer = answers.shift();
        return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
      }
      : null,
    () => Promise.resolve({ left: 20, spent: 0 }),
  );
  const send = async (path: string, body?: unknown, user: string | null = OWNER, pass?: string) => {
    const response = await handler(
      new Request(`https://x.test/functions/v1/tutor${path}`, {
        method: body ? "POST" : "GET",
        headers: { ...(user && { Authorization: user }), ...(pass && { "x-tutor-pass": pass }) },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    return { status: response.status, body: await response.json() };
  };
  return { send, orders, chats };
};

Deno.test("for everyone else there is no tutor", async () => {
  const { send, orders } = start([SOLVED, SOLVED, SAID]);
  const nothing = { status: 404, body: { detail: "Not Found" } };
  for (const user of [null, "someone"]) {
    same(await send("", undefined, user), nothing);
    same(await send("/say", { text: "12 x 12" }, user), nothing);
    same(await send("/note", { chat: "x", index: 1, note: "x" }, user), nothing);
  }
  same(await send("/other"), nothing);
  same(orders.length, 0);
});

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
  same((await send("")).body, { is_ready: true, chat: body });
});

Deno.test("goes on with the same problem without solving it again", async () => {
  const { send, orders } = start([SOLVED, SOLVED, SAID, { ...SAID, say: "Yes, 144.", page: "squares" }, { fits: true }]);
  const { body: { id } } = await send("/say", { text: "12 x 12" });
  const { body } = await send("/say", { chat: id, text: "120 + 24 is 144" });
  // The last one asked whether the page fits.
  same(orders.length, 5);
  same(body.messages.at(-1), { who: "tutor", text: "Yes, 144.", page: PAGE });
});

Deno.test("solves a new problem in the same conversation", async () => {
  const next = { ...SOLVED, problem: "What is $13 \\times 13$?", answer: "169" };
  const { send, orders, chats } = start([
    SOLVED, SOLVED, SAID,
    { ...SAID, new_problem: true, say: "169" },
    next, next, { ...SAID, new_problem: true, say: "What is $13 \\times 10$?" },
  ]);
  const { body: { id } } = await send("/say", { text: "12 x 12" });
  const { body } = await send("/say", { chat: id, text: "now 13 x 13" });
  same(body.messages.at(-1).text, "What is $13 \\times 10$?");
  same(chats.get(id)?.notes?.answer, "169");
  same(orders.length, 7);
});

Deno.test("never says the answer first", async () => {
  const leak = { ...SAID, say: "It is $144$, right?" };
  const drawn = {
    ...SAID,
    drawing: { width: 50, height: 50, about: "", shapes: [{ kind: "text", look: "plain", points: [5, 5], text: "144" }] },
  };
  const once = start([SOLVED, SOLVED, leak, SAID]);
  same((await once.send("/say", { text: "12 x 12" })).body.messages[1].text, SAID.say);
  ok(once.orders[3].text.includes("had the answer in it"));
  const twice = start([SOLVED, SOLVED, leak, drawn]);
  same((await twice.send("/say", { text: "12 x 12" })).body.messages[1], { who: "tutor", text: SAFE_WORDS });
});

Deno.test("a problem that the model calls new is guarded like any other", async () => {
  const leak = { ...SAID, new_problem: true, say: "144!" };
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
  const { send, chats, orders } = start([{ ...SOLVED, answer: "142" }, SOLVED, SAID], { engine });
  await send("/say", { text: "12 x 12" });
  const { notes } = [...chats.values()][0];
  same([notes?.answer, notes?.solution, notes?.isSure], ["144", "From the engine", true]);
  same(orders.length, 3);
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
  const over = await start([SOLVED, SOLVED], { most: 1 }).send("/say", { text: "12 x 12" });
  same(over.status, 429);
  const busy = new ModelError("busy", "secret details");
  const { status, body } = await start([busy, busy]).send("/say", { text: "12 x 12" });
  same(status, 424);
  ok(!body.detail.includes("secret"));
  const noKey = start([], { hasKey: false });
  same((await noKey.send("")).body, { is_ready: false, chat: null });
  same((await noKey.send("/say", { text: "12 x 12" })).status, 409);
});

Deno.test("keeps the owner's notes on what the tutor said", async () => {
  const { send, chats } = start([SOLVED, SOLVED, SAID]);
  const { body: { id } } = await send("/say", { text: "12 x 12" });
  const { body } = await send("/note", { chat: id, index: 1, note: " Too much help " });
  same(body.messages[1].note, "Too much help");
  same(chats.get(id)?.messages[1].insight, "stuck");
  same((await send("/note", { chat: id, index: 0, note: "x" })).status, 422);
  same((await send("/note", { chat: "nope", index: 1, note: "x" })).status, 404);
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
  ok(!givesAway("Yes, 47", "$47$", "is it 47?"));
});

Deno.test("draws only what can be drawn whole", () => {
  const line = { kind: "line", look: "dashed", points: [0, 0, 50, 0] };
  const drawing = { width: 50, height: 30, about: "A line", shapes: [line] };
  same(readDrawing(drawing), drawing);
  const broken = [
    { ...line, points: [0, 0, 50] },
    { ...line, points: [0, 0, 500, 0] },
    { kind: "circle", look: "plain", points: [10, 10] },
    { kind: "text", look: "plain", points: [10, 10] },
    { kind: "cat", look: "plain", points: [10, 10] },
  ];
  for (const shape of broken) same(readDrawing({ ...drawing, shapes: [line, shape] }), null);
  same(readDrawing(undefined), null);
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

Deno.test("asks a model through the gateway, and lets nobody keep it", async () => {
  const { sent, send } = fakeFetch(200, {
    choices: [{ finish_reason: "stop", message: { content: '{"say":"Hi"}' } }],
  });
  same(await createGateway("key", "a/b", send)(ORDER), { say: "Hi" });
  const [{ headers, body }] = sent;
  same(headers.Authorization, "Bearer key");
  same(body.model, "a/b");
  same(body.providerOptions, { gateway: { zeroDataRetention: true } });
  ok(JSON.stringify(body.messages).includes("data:image/png;base64,QUJD"));
  const cut = fakeFetch(200, { choices: [{ finish_reason: "length", message: { content: "{" } }] });
  same(await reasonOf(createGateway("key", "a/b", cut.send)(ORDER)), "failed");
  same(await reasonOf(createGateway("key", "a/b", fakeFetch(402, {}).send)(ORDER)), "refused");
  same(await reasonOf(createGateway("key", "a/b", fakeFetch(429, {}).send)(ORDER)), "busy");
});

Deno.test("asks Gemini directly, without saving the conversation there", async () => {
  const { sent, send } = fakeFetch(200, {
    status: "completed",
    steps: [
      { type: "thought" },
      { type: "model_output", content: [{ type: "text", text: '{"say":"Hi"}' }] },
    ],
  });
  same(await createGemini("key", "gemini", send)(ORDER), { say: "Hi" });
  same(sent[0].headers["x-goog-api-key"], "key");
  same(sent[0].body.store, false);
  ok(!sent[0].url.includes("key"));
});

Deno.test("puts back backslashes that a model forgot", () => {
  same(readJson('{"say":"$\\frac{1}{2} \\times 3$\\nNext"}'), { say: "$\\frac{1}{2} \\times 3$\nNext" });
});

Deno.test("with a pass, the credit can be read and the tutor tried without saving", async () => {
  const { send, chats } = start([SOLVED, SOLVED, SAID, SAID]);
  same((await send("/credit", undefined, null, PASS)).body, { left: 20, spent: 0 });
  const { body } = await send("/try", { text: "12 x 12" }, null, PASS);
  same(body.notes.answer, "144");
  same(body.messages[1].insight, "stuck");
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
  for (const [user, pass] of [[OWNER, undefined], [null, undefined], [OWNER, "x"], [null, crypto.randomUUID()]] as const) {
    same((await send("/credit", undefined, user, pass)).status, 404);
    same((await send("/try", { text: "12 x 12" }, user, pass)).status, 404);
  }
  // A pass is for nothing else.
  same((await send("", undefined, OWNER, PASS)).status, 404);
  same(orders.length, 0);
});

Deno.test("reads the credit as numbers", async () => {
  const send = () => Promise.resolve(Response.json({ balance: "19.50", token_pass: null, total_used: "0.50" }));
  same(await readGatewayCredit("key", send as typeof fetch), { left: 19.5, spent: 0.5 });
});

Deno.test("notices the answer at once, and links a page only then", async () => {
  const linked = { ...SAID, page: "squares" };
  const { send, orders } = start([SOLVED, SOLVED, linked, linked, { fits: true }, linked, { fits: false }]);
  const first = (await send("/say", { text: "12 x 12?" })).body;
  same(first.messages.at(-1).page, undefined);
  const say = async (text: string) => (await send("/say", { chat: first.id, text })).body.messages.at(-1);
  same((await say("144")).page, PAGE);
  same(orders.at(-2)!.text.includes("begin by saying that it is right"), true);
  same((await say("what now?")).page, undefined);
  same(orders.at(-2)!.text.includes("begin by saying that it is right"), false);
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
