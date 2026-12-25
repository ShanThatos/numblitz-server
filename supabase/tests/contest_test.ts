// Contests, with made-up tricks and a store in memory.

import { deepStrictEqual as same, ok, throws } from "node:assert/strict";
import {
  buildTest,
  planTest,
  type Question,
  type Section,
  TEST_LENGTH,
} from "../functions/contest/build.ts";
import { isGoodEstimate, makeEstimate } from "../functions/contest/estimate.ts";
import { gradeTest, isCorrectAnswer } from "../functions/contest/grade.ts";
import { SECTIONS as REAL_SECTIONS } from "../functions/contest/sections.ts";
import {
  type Contest,
  createHandler,
  type Entry,
  type Store,
  type Student,
} from "../functions/contest/handler.ts";
import type { Mail } from "../functions/contest/mail.ts";
import { publicName, readName } from "../functions/contest/names.ts";
import type { Trick } from "../functions/problems/generator.ts";
import { secureRandomInt } from "../functions/problems/random.ts";

const NAMES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const TRICKS = new Map(
  NAMES.map((name, i): [string, Trick[]] => [
    name,
    [{
      name: `${name}_part`,
      code: `@var x = rand(1, 400)\n@question {x} + ${i}\n@answer {x + ${i}}`,
      format: "auto",
      units: "",
      rtl: false,
    }],
  ]),
);
const SECTIONS: Section[] = [
  { from: 1, to: 40, tricks: NAMES.slice(0, 7) },
  { from: 30, to: 80, tricks: NAMES.slice(1) },
];

Deno.test("plans a test by its sections, with estimates and without near repeats", () => {
  for (let run = 0; run < 50; run++) {
    const plan = planTest(SECTIONS);
    same(plan.length, TEST_LENGTH);
    plan.forEach((name, i) => {
      same(name === "estimate", (i + 1) % 10 === 0);
      if (name === "estimate") return;
      ok(!plan.slice(Math.max(0, i - 5), i).includes(name), `${name} came back too soon`);
      if (i + 1 < 30) ok(name !== "h");
      if (i + 1 > 40) ok(name !== "a");
    });
  }
  throws(() => planTest([{ from: 1, to: 80, tricks: ["a"] }]));
});

Deno.test("gives students the same tricks with different numbers", () => {
  const plan = planTest(SECTIONS);
  const [one, two] = [buildTest(plan, TRICKS), buildTest(plan, TRICKS)];
  same(one.map((x) => x.name), plan);
  same(two.map((x) => x.name), plan);
  same(new Set(one.map((x) => x.question)).size, TEST_LENGTH);
  ok(one.filter((x, i) => x.question === two[i].question).length < 10);
  throws(() => buildTest(["missing"], TRICKS), /missing/);
});

Deno.test("knows the exact answer of every estimate", () => {
  for (let level = 0; level < 8; level++) {
    for (let run = 0; run < 500; run++) {
      const { question, exact } = makeEstimate(level, secureRandomInt);
      const [first, ...rest] = question.match(/\d+/g)!.map(Number);
      const expected = question.includes("sqrt")
        ? first ** 0.5
        : question.includes("^")
          ? first * first
          : question.includes("div")
            ? first / rest[0]
            : question.includes("times")
              ? first * rest[0]
              : rest.reduce((a, b) => a + b, first);
      ok(Math.abs(exact - expected) < 1e-6, question);
    }
  }
});

Deno.test("accepts whole numbers within 5% as estimates", () => {
  for (const [given, exact, expected] of [
    [950, 1000, true],
    [1050, 1000, true],
    [949, 1000, false],
    [1051, 1000, false],
    [1000.5, 1000, false],
    [-1000, 1000, false],
  ] as const) same(isGoodEstimate(given, exact), expected, `${given}`);
});

const question = (answer: string, exact?: number): Question => ({
  name: "a",
  question: "?",
  choices: null,
  answer,
  format: "number",
  units: "",
  rtl: false,
  ...(exact !== undefined && { exact }),
});

Deno.test("reads answers like the app does", () => {
  for (const [given, expected, right] of [
    ["$0.50$", "$.5$", true],
    ["$007$", "$7$", true],
    ["$-0$", "$0$", true],
    ["$2\\frac{04}{21}$", "$2\\frac{4}{21}$", true],
    ["$\\frac{2}{4}$", "$\\frac{1}{2}$", false],
    ["B", "B", true],
    ["$-7$", "$7$", false],
  ] as const) same(isCorrectAnswer(given, expected), right, given);
});

Deno.test("takes points off for misses, but not after the last answer", () => {
  const questions = Array.from({ length: 80 }, (_, i) => question(`$${i}$`));
  const answers = Array.from({ length: 46 }, (_, i) => (i < 3 ? "$$" : i < 5 ? "$99$" : `$${i}$`));
  const grade = gradeTest(questions, answers);
  same(
    [grade.score, grade.right, grade.missed, grade.reached],
    [185, 41, 5, 46],
  );
  same(grade.marks.slice(2, 6), ["skipped", "wrong", "wrong", "right"]);
  same(grade.marks[46], "not reached");
  same(gradeTest(questions, []).score, 0);
  same(gradeTest([question("$1000$", 1000)], ["$960$"]).score, 5);
  same(gradeTest([question("$1000$", 1000)], ["$900$"]).score, -4);
});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const HOUR = 3_600_000;
const OPENS = Date.parse("2027-02-20T13:00:00Z");

const setUp = (changes: Partial<Contest> = {}) => {
  let time = OPENS;
  let member = false;
  const contest: Contest = {
    id: id(1),
    title: "Practice contest",
    level: "elementary",
    plan: planTest(SECTIONS),
    minutes: 10,
    opens_at: new Date(OPENS).toISOString(),
    closes_at: new Date(OPENS + 37 * HOUR).toISOString(),
    results_at: new Date(OPENS + 38 * HOUR).toISOString(),
    hidden: false,
    testers: [],
    members_only: false,
    ...changes,
  };
  const student = (n: number, account_id: string, name: string): Student => ({
    id: id(n),
    account_id,
    name,
    grade: 5,
    parent_email: `${account_id}@example.com`,
    token: id(n + 50),
    agreed_at: contest.opens_at,
    asked_at: contest.opens_at,
    asks: 1,
    confirm_mail: null,
  });
  const students = [student(11, "ann", "Maya Patel"), student(12, "bob", "Leo")];
  const mails: Mail[] = [];
  const cancelled: string[] = [];
  const entries: Entry[] = [];
  const find = <T extends { id: string }>(list: T[], id: string) =>
    Promise.resolve(structuredClone(list.find((x) => x.id === id) ?? null));
  const update = (id: string, values: Partial<Entry>) => {
    const entry = entries.find((x) => x.id === id && !x.finished_at);
    if (entry) Object.assign(entry, values);
    return Promise.resolve();
  };
  const store: Store = {
    userId: (request) => Promise.resolve(request.headers.get("Authorization")),
    contest: (id) => find([contest], id),
    contests: () => Promise.resolve([contest]),
    studentOf: (user) =>
      Promise.resolve(structuredClone(students.find((x) => x.account_id === user) ?? null)),
    studentWith: (token) =>
      Promise.resolve(structuredClone(students.find((x) => x.token === token) ?? null)),
    signUp: (values) => {
      let found = students.find((x) => x.account_id === values.account_id);
      if (found?.agreed_at) return Promise.resolve(null);
      if (!found) {
        found = student(20 + students.length, values.account_id, values.name);
        Object.assign(found, { agreed_at: null, asks: 0 });
        students.push(found);
      }
      Object.assign(found, values, { asked_at: null, token: crypto.randomUUID() });
      return Promise.resolve(structuredClone(found));
    },
    asked: (id, asks, asked_at) =>
      Promise.resolve(void Object.assign(students.find((x) => x.id === id)!, { asks, asked_at })),
    agree: (id, agreed_at, confirm_mail) =>
      Promise.resolve(
        void Object.assign(students.find((x) => x.id === id)!, { agreed_at, confirm_mail }),
      ),
    forget: (id) =>
      Promise.resolve(void students.splice(students.findIndex((x) => x.id === id), 1)),
    forgetUnanswered: (before) => {
      const kept = students.filter((x) => x.agreed_at || !x.asked_at || x.asked_at >= before);
      return Promise.resolve(void students.splice(0, students.length, ...kept));
    },
    entriesOf: (id) => Promise.resolve(entries.filter((x) => x.student_id === id)),
    student: (id) => find(students, id),
    entry: (id) => find(entries, id),
    entryOf: (_, student) =>
      Promise.resolve(structuredClone(entries.find((x) => x.student_id === student) ?? null)),
    isMember: () => Promise.resolve(member),
    tricks: () => Promise.resolve(TRICKS),
    addEntry: (entry) => {
      if (entries.some((x) => x.student_id === entry.student_id)) return Promise.resolve(null);
      const added: Entry = {
        ...entry,
        id: id(100 + entries.length),
        answers: [],
        started_at: new Date(time).toISOString(),
        finished_at: null,
        score: null,
        correct: null,
        missed: null,
      };
      entries.push(added);
      return Promise.resolve(structuredClone(added));
    },
    saveAnswers: (id, answers) => update(id, { answers }),
    finish: (id, answers, result) => update(id, { answers, ...result }),
    unfinished: () => Promise.resolve(entries.filter((x) => !x.finished_at)),
    ranked: () =>
      Promise.resolve(
        entries.filter((x) => x.finished_at).map((x) => ({
          score: x.score!,
          missed: x.missed!,
          student: students.find((s) => s.id === x.student_id)!,
        })),
      ),
  };
  const handle = createHandler(
    store,
    {
      send: (mail) => Promise.resolve(`mail ${mails.push(mail)}`),
      cancel: (id) => Promise.resolve(void cancelled.push(id)),
    },
    () => time,
  );
  const call = async (user: string | null, path: string, body?: unknown) => {
    const response = await handle(
      new Request(`https://x.test/functions/v1/contest${path}`, {
        method: body ? "POST" : "GET",
        headers: user ? { Authorization: user } : {},
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    return { status: response.status, body: await response.json() };
  };
  return {
    call,
    entries,
    students,
    mails,
    cancelled,
    wait: (milliseconds: number) => time += milliseconds,
    join: () => member = true,
    start: (user: string) => call(user, "/start", { contest: contest.id }),
  };
};

const rightAnswers = (entry: Entry, count: number) =>
  entry.questions.slice(0, count).map((x) => x.answer);

Deno.test("runs a contest from start to ranking", async () => {
  const { call, entries, start, wait } = setUp();
  const started = await start("ann");
  same(started.status, 200);
  same(started.body.milliseconds_left, 600_000);
  same(started.body.questions.length, 80);
  // The answers and the names of the tricks stay on the server.
  for (const sent of started.body.questions)
    same(Object.keys(sent).sort(), ["choices", "estimate", "format", "question", "rtl", "units"]);

  const entry = started.body.entry;
  same((await call("ann", `/review?entry=${entry}`)).status, 409);
  wait(60_000);
  same((await call("ann", "/save", { entry, answers: rightAnswers(entries[0], 5) })).status, 200);
  const again = await start("ann");
  same([again.body.entry, again.body.milliseconds_left], [entry, 540_000]);
  same(again.body.answers.length, 5);

  same((await call("ann", "/finish", { entry, answers: rightAnswers(entries[0], 9) })).status, 200);
  // A second try can't improve the score.
  await call("ann", "/finish", { entry, answers: rightAnswers(entries[0], 80) });
  const review = (await call("ann", `/review?entry=${entry}`)).body;
  same([review.score, review.reached], [45, 9]);
  ok(review.questions[0].answer);
  same((await start("ann")).status, 409);

  // Bob leaves his test open. The answers saved in time still count.
  const other = (await start("bob")).body.entry;
  await call("bob", "/save", { entry: other, answers: rightAnswers(entries[1], 12) });
  same((await call("ann", `/ranking?contest=${id(1)}`)).status, 403);
  wait(38 * HOUR);
  same((await call("ann", `/ranking?contest=${id(1)}`)).body.entries, [
    { name: "Leo", grade: 5, score: 60, missed: 0, you: false },
    { name: "Maya P.", grade: 5, score: 45, missed: 0, you: true },
  ]);
});

Deno.test("doesn't count answers sent after time is up", async () => {
  const { call, entries, start, wait } = setUp();
  const { entry } = (await start("ann")).body;
  await call("ann", "/save", { entry, answers: rightAnswers(entries[0], 2) });
  wait(600_000 + 11_000);
  same((await call("ann", "/save", { entry, answers: rightAnswers(entries[0], 80) })).status, 409);
  await call("ann", "/finish", { entry, answers: rightAnswers(entries[0], 80) });
  same(entries[0].score, 10);
});

Deno.test("keeps people out of what isn't theirs", async () => {
  const { call, start } = setUp();
  same((await call(null, `/ranking?contest=${id(1)}`)).status, 401);
  same((await start("cat")).status, 403);
  const { entry } = (await start("ann")).body;
  for (const path of ["/save", "/finish"])
    same((await call("bob", path, { entry, answers: [] })).status, 404);
  same((await call("bob", `/review?entry=${entry}`)).status, 404);
});

Deno.test("lists tournaments with the account's own test", async () => {
  const { call, entries, start, wait } = setUp();
  const listed = async (user: string | null) => (await call(user, "")).body.contests;
  const out = (await call(null, "")).body;
  same([out.student, out.contests[0].entry, out.contests[0].plan], [null, null, undefined]);
  const { entry } = (await start("ann")).body;
  same((await listed("ann"))[0].entry, { id: entry, finished: false, score: null });
  same((await listed("bob"))[0].entry, null);
  await call("ann", "/finish", { entry, answers: rightAnswers(entries[0], 3) });
  same((await listed("ann"))[0].entry, { id: entry, finished: true, score: 15 });
  wait(38 * HOUR + 14 * 24 * HOUR);
  same(await listed("ann"), []);

  const hidden = setUp({ hidden: true, testers: ["ann"] });
  for (const [user, count] of [[null, 0], ["bob", 0], ["ann", 1]] as const)
    same((await hidden.call(user, "")).body.contests.length, count);
});

Deno.test("keeps older students out of an easier test", async () => {
  const { call, start } = setUp({ level: "middle" });
  same((await start("ann")).status, 403);
  same((await call("ann", "")).body.contests[0].suits, false);
});

Deno.test("asks a parent before a student can play", async () => {
  const { call, cancelled, mails, start, students, wait } = setUp();
  const signUp = { name: " Mary Ann  Smith ", grade: 4, email: "Dana@Example.com" };
  same((await call(null, "/student", signUp)).status, 401);
  same((await call("cat", "/ask", {})).status, 404);
  same((await call("cat", "/student", signUp)).status, 200);
  same((await call("cat", "")).body.student, {
    name: "Mary Ann Smith",
    grade: 4,
    email: "dana@example.com",
    agreed: false,
  });
  same((await start("cat")).status, 403);

  // The first email stops working once a mistake in it is put right.
  const linkIn = (mail: Mail) => /token=([\w-]+)/.exec(mail.text)![1];
  same((await call("cat", "/ask", {})).status, 429);
  await call("cat", "/student", { ...signUp, email: "dan@example.com" });
  same(mails.map(({ to }) => to), ["dana@example.com", "dan@example.com"]);
  same((await call(null, `/permission?token=${linkIn(mails[0])}`)).status, 404);
  const token = linkIn(mails[1]);
  same((await call(null, `/permission?token=${token}`)).body, {
    name: "Mary Ann Smith",
    grade: 4,
    agreed: false,
  });
  for (let i = 0; i < 5; i++) {
    wait(60_000);
    same((await call("cat", "/ask", {})).status, i < 3 ? 200 : 429);
  }

  mails.length = 0;
  for (let i = 0; i < 2; i++) same((await call(null, "/permission", { token })).status, 200);
  same(mails.length, 1);
  ok(mails[0].at);
  same((await start("cat")).status, 200);
  // Afterwards only the parent can change anything.
  same((await call("cat", "/student", signUp)).status, 409);

  same((await call(null, "/forget", { token })).status, 200);
  same(cancelled, ["mail 1"]);
  same(students.length, 2);
  same((await call("cat", "")).body.student, null);
});

Deno.test("forgets sign-ups that no parent answers", async () => {
  const { call, mails, students, wait } = setUp({
    closes_at: new Date(OPENS + 400 * HOUR).toISOString(),
    results_at: new Date(OPENS + 401 * HOUR).toISOString(),
  });
  await call("cat", "/student", { name: "Zoe", grade: 4, email: "a@b.co" });
  const token = /token=([\w-]+)/.exec(mails[0].text)![1];
  wait(7 * 24 * HOUR);
  same((await call(null, `/permission?token=${token}`)).status, 200);
  wait(1);
  same((await call(null, "/permission", { token })).status, 404);
  same(students.length, 2);
});

Deno.test("takes sign-ups only with a name, a grade and an email, for a tournament", async () => {
  const { call, wait } = setUp();
  const good = { name: "Zoë O’Neil-Díaz Jr.", grade: 8, email: "a@b.co" };
  for (const bad of [
    { name: "Free money at http://x.co" },
    { name: "Visit evil.com now" },
    { name: "x".repeat(41) },
    { name: "<b>Al</b>" },
    { grade: 9 },
    { grade: "5" },
    { email: "a@b" },
    { email: "a@b.co, c@d.co" },
  ]) same((await call("cat", "/student", { ...good, ...bad })).status, 422, JSON.stringify(bad));
  same((await call("cat", "/student", good)).status, 200);
  same(readName(good.name), "Zoë O'Neil-Díaz Jr.");
  wait(38 * HOUR);
  same((await call("dan", "/student", good)).status, 403);
  same((await setUp({ hidden: true }).call("cat", "/student", good)).status, 403);
});

Deno.test("shows others a first name and an initial", () => {
  for (const [name, shown] of [
    ["Maya Patel", "Maya P."],
    ["Mary Ann smith", "Mary S."],
    ["Leo", "Leo"],
  ]) same(publicName(name), shown);
});

Deno.test("refuses requests it can't read", async () => {
  const { call, start } = setUp();
  const { entry } = (await start("ann")).body;
  for (const answers of [undefined, "7", [7], Array(81).fill("$1$"), ["1".repeat(81)]])
    same((await call("ann", "/save", { entry, answers })).status, 422);
  same((await call("ann", "/review?entry=1&or=(id)")).status, 422);
  same((await call("ann", "/nothing")).status, 404);
});

Deno.test("opens contests only at the right time, to the right people", async () => {
  const early = setUp();
  early.wait(-1);
  same((await early.start("ann")).status, 403);
  const late = setUp();
  late.wait(37 * HOUR);
  same((await late.start("ann")).status, 403);

  const hidden = setUp({ hidden: true, testers: ["ann"] });
  same((await hidden.start("ann")).status, 200);
  same((await hidden.start("bob")).status, 404);

  const members = setUp({ members_only: true });
  same((await members.start("ann")).status, 402);
  members.join();
  same((await members.start("ann")).status, 200);
});

Deno.test("can always plan a test for each level", () => {
  for (const sections of Object.values(REAL_SECTIONS))
    for (let run = 0; run < 200; run++) same(planTest(sections).length, TEST_LENGTH);
});
