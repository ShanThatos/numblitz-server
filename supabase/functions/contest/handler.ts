// The contest API. The server keeps the clock and the answers, so a browser can't cheat with either.
//
//   GET  /contest                        the tournaments, and the account's student and tests
//   POST /contest/student                { name, grade, email }   signs up, and asks the parent
//   POST /contest/ask                    sends the parent's email again
//   GET  /contest/permission?token=      whom the parent's email is about
//   POST /contest/permission { token }   the parent says yes
//   POST /contest/forget     { token }   the parent deletes the student
//   POST /contest/start      { contest }          starts a test, or goes on with one
//   POST /contest/save       { entry, answers }   keeps the answers so far
//   POST /contest/finish     { entry, answers }   ends and grades the test
//   GET  /contest/review?entry=          the grade, and every answer once results are out
//   GET  /contest/ranking?contest=       everyone's place, once results are out
//
// The parent's requests need no sign-in: only the parent's email has the token.

import { buildTest, type Level, type Question, TEST_LENGTH, type Version } from "./build.ts";
import { gradeTest } from "./grade.ts";
import { askMail, confirmMail, DAYS_TO_ANSWER, type Mailer } from "./mail.ts";
import { publicName, readName } from "./names.ts";

/** For answers that were sent in time but took a while to arrive. */
const GRACE_MS = 10_000;
/** How long a tournament stays listed after its results. */
const LISTED_MS = 14 * 24 * 3_600_000;
const DAY_MS = 24 * 3_600_000;
/** So that nobody can fill a stranger's inbox. */
const MOST_ASKS = 5;
const ASK_AGAIN_MS = 60_000;
/** The grades that can take each level. */
const GRADES: Record<Level, [number, number]> = { elementary: [1, 5], middle: [6, 8] };

export interface Contest {
  id: string;
  title: string;
  level: Level;
  minutes: number;
  opens_at: string;
  closes_at: string;
  results_at: string;
  hidden: boolean;
  /** Accounts that can use the contest while it is hidden. */
  testers: string[];
  members_only: boolean;
}

/** Each account has one student. */
export interface Student {
  id: string;
  account_id: string;
  name: string;
  grade: number;
  parent_email: string;
  /** Sent to the parent only: whoever has it may say yes, or delete the student. */
  token: string;
  /** When the parent said yes. Until then the student can't take a test. */
  agreed_at: string | null;
  asked_at: string | null;
  asks: number;
  /** The second email, which goes out a day after the yes. */
  confirm_mail: string | null;
}

export type NewStudent = Pick<Student, "account_id" | "name" | "grade" | "parent_email">;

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
  score: number;
  missed: number;
  student: Pick<Student, "account_id" | "name" | "grade">;
}

export interface Store {
  /** The account that sent the request, or null when it isn't signed in. */
  userId(request: Request): Promise<string | null>;
  contest(id: string): Promise<Contest | null>;
  /** The newest ones, newest first. */
  contests(): Promise<Contest[]>;
  studentOf(user: string): Promise<Student | null>;
  studentWith(token: string): Promise<Student | null>;
  /** Also replaces a student whose parent hasn't said yes. Null if the parent has. */
  signUp(student: NewStudent): Promise<Student | null>;
  asked(student: string, asks: number, at: string): Promise<void>;
  agree(student: string, at: string, confirmMail: string): Promise<void>;
  forget(student: string): Promise<void>;
  /** Deletes the students whose parent was last asked before this time, and never answered. */
  forgetUnanswered(before: string): Promise<void>;
  entriesOf(student: string): Promise<EntrySummary[]>;
  student(id: string): Promise<Student | null>;
  entry(id: string): Promise<Entry | null>;
  entryOf(contest: string, student: string): Promise<Entry | null>;
  isMember(user: string): Promise<boolean>;
  /** The contests that still need their questions. */
  unmade(): Promise<Pick<Contest, "id" | "level">[]>;
  versions(level: Level): Promise<Version[]>;
  /** Changes nothing if the contest has questions. */
  saveQuestions(contest: string, questions: Question[]): Promise<void>;
  /** What everyone in the contest is asked. */
  questions(contest: string): Promise<Question[] | null>;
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

const readEmail = (value: unknown) =>
  typeof value === "string" && value.length <= 200 && /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(value.trim())
    ? value.trim().toLowerCase()
    : null;

/** Without a way to send mail, nobody can sign up. */
export const createHandler = (
  store: Store,
  mailer: Mailer | null,
  now: () => number = Date.now,
) => {
  const contestFor = async (id: string, user: string) => {
    const contest = await store.contest(id);
    if (!contest || !isVisible(contest, user))
      throw new Refusal(404, "Contest not found");
    return contest;
  };

  const entryFor = async (id: string, user: string) => {
    const entry = await store.entry(id);
    const student = entry && (await store.student(entry.student_id));
    if (!entry || student?.account_id !== user) throw new Refusal(404, "Test not found");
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

  const visibleContests = async (user: string | null) =>
    (await store.contests()).filter(
      (contest) =>
        isVisible(contest, user) && now() < Date.parse(contest.results_at) + LISTED_MS,
    );

  /**
   * The law wants an unanswered sign-up deleted. This runs whenever someone opens the tournament
   * page or an email's link, and the daily check of the website opens that page.
   */
  const forgetUnanswered = () =>
    store.forgetUnanswered(new Date(now() - DAYS_TO_ANSWER * DAY_MS).toISOString());

  /**
   * Makes the test of each new contest once, so that everyone gets the same questions. A contest
   * must stay hidden until someone has read them.
   */
  const makeTests = async () => {
    for (const { id, level } of await store.unmade())
      await store.saveQuestions(id, buildTest(await store.versions(level), level));
  };

  /** Works without signing in too, so that anyone can see what is coming. */
  const list = async (user: string | null) => {
    await forgetUnanswered().catch(console.error);
    await makeTests().catch(console.error);
    const contests = await visibleContests(user);
    const student = user && (await store.studentOf(user));
    const entries = student ? await store.entriesOf(student.id) : [];
    return {
      member: user !== null && (await store.isMember(user)),
      open: !!mailer && contests.some(({ closes_at }) => now() < Date.parse(closes_at)),
      student: student
        ? {
          name: student.name,
          grade: student.grade,
          email: student.parent_email,
          agreed: !!student.agreed_at,
        }
        : null,
      contests: contests.map((contest) => {
        const entry = entries.find(({ contest_id }) => contest_id === contest.id);
        return {
          id: contest.id,
          title: contest.title,
          level: contest.level,
          questions: TEST_LENGTH,
          minutes: contest.minutes,
          opens_at: contest.opens_at,
          closes_at: contest.closes_at,
          results_at: contest.results_at,
          members_only: contest.members_only,
          /** Whether it is for the student's grade. */
          suits: !!student && canTake(student, contest),
          entry: entry
            ? { id: entry.id, finished: !!entry.finished_at, score: entry.score }
            : null,
        };
      }),
    };
  };

  const ask = async (student: Student) => {
    if (!mailer) throw new Refusal(403, "Sign-ups aren't open yet");
    if (student.asks >= MOST_ASKS) throw new Refusal(429, "We already sent this email 5 times");
    if (student.asked_at && now() < Date.parse(student.asked_at) + ASK_AGAIN_MS)
      throw new Refusal(429, "Wait a minute before sending it again");
    await mailer.send(askMail(student));
    await store.asked(student.id, student.asks + 1, new Date(now()).toISOString());
    return { asked: true };
  };

  const signUp = async (request: Request, user: string) => {
    const body = await readBody(request);
    if (!mailer || !(await list(user)).open) throw new Refusal(403, "Sign-ups aren't open yet");
    const name = readName(body.name);
    if (!name) throw new Refusal(422, "Check the name");
    const { grade } = body;
    if (typeof grade !== "number" || !Number.isInteger(grade) || grade < 1 || grade > 8)
      throw new Refusal(422, "Pick a grade from 1 to 8");
    const parent_email = readEmail(body.email);
    if (!parent_email) throw new Refusal(422, "Check the email address");
    const student = await store.signUp({ account_id: user, name, grade, parent_email });
    if (!student) throw new Refusal(409, "This account already has a student");
    return ask(student);
  };

  const askAgain = async (user: string) => {
    const student = await store.studentOf(user);
    if (!student) throw new Refusal(404, "Sign up first");
    if (student.agreed_at) throw new Refusal(409, "The parent already said yes");
    return ask(student);
  };

  const studentWith = async (token: unknown) => {
    const id = readId(token);
    await forgetUnanswered();
    const student = await store.studentWith(id);
    if (!student) throw new Refusal(404, "This link no longer works");
    return student;
  };

  const permission = async (url: URL) => {
    const { name, grade, agreed_at } = await studentWith(url.searchParams.get("token"));
    return { name, grade, agreed: !!agreed_at };
  };

  const agree = async (request: Request) => {
    const student = await studentWith((await readBody(request)).token);
    if (!student.agreed_at) {
      if (!mailer) throw new Refusal(403, "Sign-ups aren't open yet");
      // First the email, because the law wants it for every yes.
      const mail = await mailer.send(confirmMail(student, new Date(now() + DAY_MS)));
      await store.agree(student.id, new Date(now()).toISOString(), mail);
    }
    return { agreed: true };
  };

  const forget = async (request: Request) => {
    const student = await studentWith((await readBody(request)).token);
    await store.forget(student.id);
    if (student.confirm_mail) await mailer?.cancel(student.confirm_mail);
    return { forgotten: true };
  };

  const start = async (request: Request, user: string) => {
    const body = await readBody(request);
    const contest = await contestFor(readId(body.contest), user);
    const student = await store.studentOf(user);
    if (!student) throw new Refusal(403, "Sign up first");
    if (!student.agreed_at) throw new Refusal(403, "A parent has to say yes first");
    if (!canTake(student, contest)) throw new Refusal(403, "This contest is for other grades");

    let entry = await store.entryOf(contest.id, student.id);
    if (!entry) {
      if (now() < Date.parse(contest.opens_at)) throw new Refusal(403, "This contest isn't open yet");
      if (now() >= Date.parse(contest.closes_at)) throw new Refusal(403, "This contest has closed");
      if (contest.members_only && !(await store.isMember(user)))
        throw new Refusal(402, "This contest is for members");
      const questions = await store.questions(contest.id);
      if (!questions) throw new Refusal(403, "This contest isn't ready yet");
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
    const { marks, ...grade } = gradeTest(questions, answers);
    // Others may still take the same test, so the answers wait. Testers don't have to.
    const isOut = contest.hidden || now() >= Date.parse(contest.results_at);
    return {
      contest: contest.id,
      title: contest.title,
      results_at: contest.results_at,
      ...grade,
      marks: isOut ? marks : [],
      /** The trick to learn for each question, "estimate" or "warmup". */
      tricks: isOut ? questions.map(({ name }) => name) : [],
      questions: isOut ? questions : [],
      answers: isOut ? answers : [],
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
        .map(({ score, missed, student: { account_id, name, grade } }) => ({
          name: publicName(name),
          grade,
          score,
          missed,
          you: account_id === user,
        })),
    };
  };

  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") return new Response(null, { headers: HEADERS });
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/(functions\/v1\/)?contest/, "").replace(/\/$/, "");
    const route = `${request.method} ${path}`;
    try {
      if (route === "GET /permission") return reply(await permission(url));
      if (route === "POST /permission") return reply(await agree(request));
      if (route === "POST /forget") return reply(await forget(request));
      const user = await store.userId(request);
      if (route === "GET ") return reply(await list(user));
      if (!user) throw new Refusal(401, "Sign in first");
      if (route === "POST /student") return reply(await signUp(request, user));
      if (route === "POST /ask") return reply(await askAgain(user));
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
