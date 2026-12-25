// The contest API. The server keeps the clock and the answers, so a browser can't cheat with either.
//
//   GET  /contest                                the tournaments, and the account's students and tests
//   POST /contest/start   { contest, student }   starts a test, or goes on with one
//   POST /contest/save    { entry, answers }     keeps the answers so far
//   POST /contest/finish  { entry, answers }     ends and grades the test
//   GET  /contest/review?entry=<id>              the grade and every answer, once graded
//   GET  /contest/ranking?contest=<id>           everyone's place, once results are out

import type { Trick } from "../problems/generator.ts";
import { buildTest, type Question, TEST_LENGTH } from "./build.ts";
import { gradeTest } from "./grade.ts";

/** For answers that were sent in time but took a while to arrive. */
const GRACE_MS = 10_000;
/** How long a tournament stays listed after its results. */
const LISTED_MS = 14 * 24 * 3_600_000;
/** The grades that can take each level. */
const GRADES = { elementary: [1, 5], middle: [6, 8] } as const;

export interface Contest {
  id: string;
  title: string;
  level: keyof typeof GRADES;
  plan: string[];
  minutes: number;
  opens_at: string;
  closes_at: string;
  results_at: string;
  hidden: boolean;
  /** Accounts that can use the contest while it is hidden. */
  testers: string[];
  members_only: boolean;
}

export interface Student {
  id: string;
  parent_id: string;
  nickname: string;
  grade: number;
}

export interface Entry {
  id: string;
  contest_id: string;
  student_id: string;
  questions: Question[];
  answers: string[];
  started_at: string;
  finished_at: string | null;
  score: number | null;
  correct: number | null;
  missed: number | null;
}

export type Result = Pick<Entry, "score" | "correct" | "missed"> & { finished_at: string };

export type EntrySummary = Pick<
  Entry,
  "id" | "contest_id" | "student_id" | "finished_at" | "score"
>;

export interface RankedEntry {
  student_id: string;
  score: number;
  missed: number;
  student: Pick<Student, "parent_id" | "nickname" | "grade">;
}

export interface Store {
  /** The account that sent the request, or null when it isn't signed in. */
  userId(request: Request): Promise<string | null>;
  contest(id: string): Promise<Contest | null>;
  /** The newest ones, newest first. */
  contests(): Promise<Contest[]>;
  studentsOf(user: string): Promise<Student[]>;
  entriesOf(students: string[]): Promise<EntrySummary[]>;
  student(id: string): Promise<Student | null>;
  entry(id: string): Promise<Entry | null>;
  entryOf(contest: string, student: string): Promise<Entry | null>;
  isMember(user: string): Promise<boolean>;
  tricks(names: string[]): Promise<Map<string, Trick[]>>;
  /** Null if the student already has an entry. */
  addEntry(entry: Pick<Entry, "contest_id" | "student_id" | "questions">): Promise<Entry | null>;
  /** These two change nothing once the entry is finished. */
  saveAnswers(entry: string, answers: string[]): Promise<void>;
  finish(entry: string, answers: string[], result: Result): Promise<void>;
  unfinished(contest: string): Promise<Entry[]>;
  /** Finished entries only. */
  ranked(contest: string): Promise<RankedEntry[]>;
}

class Refusal extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Cache-Control": "no-store",
};
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS });

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
const readId = (value: unknown) => {
  if (typeof value !== "string" || !UUID.test(value)) throw new Refusal(422, "An id is missing");
  return value;
};

const readAnswers = (value: unknown) => {
  const isAnswer = (x: unknown): x is string => typeof x === "string" && x.length <= 80;
  if (!Array.isArray(value) || value.length > TEST_LENGTH || !value.every(isAnswer))
    throw new Refusal(422, "The answers can't be read");
  return value;
};

const readBody = async (request: Request): Promise<Record<string, unknown>> => {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null) throw new Refusal(422, "The request can't be read");
  return body as Record<string, unknown>;
};

const deadlineOf = (entry: Entry, { minutes }: Contest) =>
  Date.parse(entry.started_at) + minutes * 60_000;

const canTake = ({ grade }: Student, { level }: Contest) => {
  const [lowest, highest] = GRADES[level];
  return grade >= lowest && grade <= highest;
};

const isVisible = ({ hidden, testers }: Contest, user: string | null) =>
  !hidden || (user !== null && testers.includes(user));

export const createHandler = (store: Store, now: () => number = Date.now) => {
  const contestFor = async (id: string, user: string) => {
    const contest = await store.contest(id);
    if (!contest || !isVisible(contest, user))
      throw new Refusal(404, "Contest not found");
    return contest;
  };

  const entryFor = async (id: string, user: string) => {
    const entry = await store.entry(id);
    const student = entry && (await store.student(entry.student_id));
    if (!entry || student?.parent_id !== user) throw new Refusal(404, "Test not found");
    return { entry, contest: await contestFor(entry.contest_id, user) };
  };

  const finish = async (entry: Entry, answers: string[], at: number) => {
    const { score, right, missed } = gradeTest(entry.questions, answers);
    const finished_at = new Date(at).toISOString();
    await store.finish(entry.id, answers, { score, correct: right, missed, finished_at });
  };

  /** What the browser may know during the test: no answers, and the time left by the server's clock. */
  const running = (entry: Entry, contest: Contest) => ({
    entry: entry.id,
    milliseconds_left: Math.max(0, deadlineOf(entry, contest) - now()),
    answers: entry.answers,
    questions: entry.questions.map(({ name: _, answer: __, exact, ...question }) => ({
      ...question,
      estimate: exact !== undefined,
    })),
  });

  /** Works without signing in too, so that anyone can see what is coming. */
  const list = async (user: string | null) => {
    const contests = (await store.contests()).filter(
      (contest) =>
        isVisible(contest, user) && now() < Date.parse(contest.results_at) + LISTED_MS,
    );
    const students = user ? await store.studentsOf(user) : [];
    const entries = students.length ? await store.entriesOf(students.map(({ id }) => id)) : [];
    return {
      now: new Date(now()).toISOString(),
      member: user !== null && (await store.isMember(user)),
      contests: contests.map((contest) => ({
        id: contest.id,
        title: contest.title,
        level: contest.level,
        questions: contest.plan.length,
        minutes: contest.minutes,
        opens_at: contest.opens_at,
        closes_at: contest.closes_at,
        results_at: contest.results_at,
        members_only: contest.members_only,
        students: students.filter((student) => canTake(student, contest)).map((student) => {
          const entry = entries.find(
            (x) => x.contest_id === contest.id && x.student_id === student.id,
          );
          return {
            id: student.id,
            nickname: student.nickname,
            grade: student.grade,
            entry: entry?.id ?? null,
            finished: !!entry?.finished_at,
            score: entry?.score ?? null,
          };
        }),
      })),
    };
  };

  const start = async (request: Request, user: string) => {
    const body = await readBody(request);
    const contest = await contestFor(readId(body.contest), user);
    const student = await store.student(readId(body.student));
    if (student?.parent_id !== user) throw new Refusal(404, "Student not found");

    if (!canTake(student, contest)) throw new Refusal(403, "This contest is for other grades");

    let entry = await store.entryOf(contest.id, student.id);
    if (!entry) {
      if (now() < Date.parse(contest.opens_at)) throw new Refusal(403, "This contest isn't open yet");
      if (now() >= Date.parse(contest.closes_at)) throw new Refusal(403, "This contest has closed");
      if (contest.members_only && !(await store.isMember(user)))
        throw new Refusal(402, "This contest is for members");
      const questions = buildTest(contest.plan, await store.tricks(contest.plan));
      entry =
        (await store.addEntry({ contest_id: contest.id, student_id: student.id, questions })) ??
        // Two taps at once: the first one made the test.
        (await store.entryOf(contest.id, student.id));
      if (!entry) throw new Error("the new entry is missing");
    }
    if (entry.finished_at) throw new Refusal(409, "This student already took the test");
    return running(entry, contest);
  };

  const save = async (request: Request, user: string) => {
    const body = await readBody(request);
    const { entry, contest } = await entryFor(readId(body.entry), user);
    const answers = readAnswers(body.answers);
    if (entry.finished_at || now() > deadlineOf(entry, contest) + GRACE_MS)
      throw new Refusal(409, "This test is over");
    await store.saveAnswers(entry.id, answers);
    return { saved: true };
  };

  const end = async (request: Request, user: string) => {
    const body = await readBody(request);
    const { entry, contest } = await entryFor(readId(body.entry), user);
    const answers = readAnswers(body.answers);
    if (!entry.finished_at) {
      const deadline = deadlineOf(entry, contest);
      // Too late for new answers, so only the ones saved in time count.
      const isLate = now() > deadline + GRACE_MS;
      await finish(entry, isLate ? entry.answers : answers, Math.min(now(), deadline));
    }
    return { finished: true };
  };

  const review = async (url: URL, user: string) => {
    const { entry, contest } = await entryFor(readId(url.searchParams.get("entry")), user);
    if (!entry.finished_at) throw new Refusal(409, "This test isn't graded yet");
    const { questions, answers } = entry;
    return {
      contest: contest.id,
      student: entry.student_id,
      title: contest.title,
      results_at: contest.results_at,
      ...gradeTest(questions, answers),
      /** The trick to learn for each question, or "estimate". */
      tricks: contest.plan,
      questions,
      answers,
    };
  };

  const ranking = async (url: URL, user: string) => {
    const contest = await contestFor(readId(url.searchParams.get("contest")), user);
    if (now() < Date.parse(contest.results_at)) throw new Refusal(403, "The results aren't out yet");
    // Tests that were left open still count, with the answers saved in time.
    for (const entry of await store.unfinished(contest.id))
      await finish(entry, entry.answers, deadlineOf(entry, contest));
    const entries = await store.ranked(contest.id);
    return {
      title: contest.title,
      level: contest.level,
      entries: entries
        .sort((a, b) => b.score - a.score || a.missed - b.missed)
        .map(({ student_id, score, missed, student: { parent_id, nickname, grade } }) => ({
          nickname,
          grade,
          score,
          missed,
          // Only the account's own students can be told apart from the rest.
          student: parent_id === user ? student_id : null,
        })),
    };
  };

  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") return new Response(null, { headers: HEADERS });
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/(functions\/v1\/)?contest/, "").replace(/\/$/, "");
    const route = `${request.method} ${path}`;
    try {
      const user = await store.userId(request);
      if (route === "GET ") return reply(await list(user));
      if (!user) throw new Refusal(401, "Sign in first");
      if (route === "POST /start") return reply(await start(request, user));
      if (route === "POST /save") return reply(await save(request, user));
      if (route === "POST /finish") return reply(await end(request, user));
      if (route === "GET /review") return reply(await review(url, user));
      if (route === "GET /ranking") return reply(await ranking(url, user));
      throw new Refusal(404, "Not Found");
    } catch (error) {
      if (error instanceof Refusal) return reply({ detail: error.message }, error.status);
      console.error(route, error);
      return reply({ detail: "Internal Server Error" }, 500);
    }
  };
};
