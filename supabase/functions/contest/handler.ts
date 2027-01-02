// These need no sign-in: `GET /contest`, `check`, `code`, `enter`, `make`, and those
// with `mail`. Only the parent's emails have the code and the tokens, and the
// others do nothing that isn't due, however often they are asked.

import { FIGURES } from "../problems/figure.ts";
import { hasFigure, type Trick } from "../problems/generator.ts";
import type { LevelRow } from "../problems/level.ts";
import { secureRandomInt } from "../problems/random.ts";
import {
  buildTest,
  type Level,
  MATH_LENGTH,
  type Question,
  TEST_LENGTH,
  type TestKind,
  type Version,
  withoutNumbers,
} from "./build.ts";
import { gradeQuiz, gradeTest, isAnswered, MATH_POINTS, NUMBER_SENSE_POINTS, type Points } from "./grade.ts";
import { hashOf, HEADERS, readBody, readEmail, Refusal, reply } from "./http.ts";
import { type Mail, type Mailer, MINUTES_TO_ENTER, newsMail, OutOfMail, RefusedMail, signInMail } from "./mail.ts";
import { BUSY_CONNECTION } from "./connection.ts";
import { publicName, readName } from "./names.ts";
import { createParents, type ParentStore } from "./parent.ts";
import type { Methods } from "../problems/steps.ts";
import { solutionsFor } from "./plain.ts";
import { FORGET_MS, missedIn, type Quiz, readContest, readCustomQuiz, readQuiz, tricksToFix } from "./progress.ts";
import { solveTest, type SolvingTopic } from "./solutions.ts";
import { makeWorksheet, MOST_PROBLEMS, MOST_TOPICS, readTopics, type Topic } from "./worksheet.ts";

const GRACE_MS = 10_000;
const MOST_SAVES = 5;
const LISTED_MS = 14 * 24 * 3_600_000;
const DAY_MS = 24 * 3_600_000;
/** So that nobody can fill a stranger's inbox. */
const MOST_CODES_A_DAY = 5;
const SEND_AGAIN_MS = 60_000;
/** The free plan of our mail service sends 100 emails a day. */
const BUSY_MAIL_DAY = 60;
const NEWS_AT_ONCE = 50;
/** So that nobody can guess a code. */
const MOST_TRIES = 5;
const NO_STUDENT = "First we need a parent's permission, and the student's name and grade";
const CODE_REFUSALS: Record<Exclude<CodeUse, "used">, [status: number, message: string]> = {
  wrong: [422, "This code doesn't work. Check the letters and numbers"],
  ended: [410, "This code has expired"],
  full: [409, "This code has been used by as many people as it allows"],
  wait: [429, "Too many tries. Try again tomorrow"],
};
/**
 * The database has the same: the function `private.can_compete`, and a check on
 * each column `grade`.
 */
const GRADES: Record<Level, [number, number]> = { elementary: [3, 5], middle: [6, 8] };
/** The privacy policy names this number. */
export const KEPT_PRACTICES = 10;
export const MOST_PRINTS_A_DAY = 30;
export const MOST_QUIZ_PROBLEMS = 20;
export const MOST_SAVED_QUIZZES = 20;
export const MOST_QUIZZES_A_DAY = 30;
const PRINT_REST_MS = 30 * DAY_MS;
const CHECK_REST_MS = 30_000;
const CHECKED = ["elementary", "middle", "elementary_math", "math", "quiz"] as const;

export interface Contest {
  id: string;
  title: string;
  subject: Subject;
  level: Level;
  minutes: number;
  opens_at: string;
  closes_at: string;
  /** Until then students see only their own score. After the last test, and `GRACE_MS`, are over. */
  results_at: string;
  hidden: boolean;
  testers: string[];
  members_only: boolean;
}

export interface Student {
  id: string;
  account_id: string;
  name: string;
  grade: number;
  parent_email: string;
  agreed_at: string;
}

export interface News extends Pick<Contest, "opens_at"> {
  student_id: string;
  contest_id: string;
  kind: "reminder" | "results";
  name: string;
  parent_email: string;
  mail_token: string;
  tests: Pick<Contest, "subject" | "closes_at" | "minutes">[];
}

export interface Membership {
  free_until: string | null;
  paid_until: string | null;
  is_on: boolean;
  is_live: boolean;
  is_owner: boolean;
  prints_locked: boolean;
}

export type CodeUse = "used" | "wrong" | "ended" | "full" | "wait";

export interface Code {
  id: string;
  email: string;
  hash: string;
  tries: number;
  sent_at: string;
  account_id: string | null;
}

export type Subject = "number_sense" | "math";

export interface Entry {
  id: string;
  contest_id: string | null;
  subject: Subject;
  student_id: string;
  questions: Question[];
  answers: string[];
  seconds: number[];
  started_at: string;
  finished_at: string | null;
  grade: number | null;
  score: number | null;
  correct: number | null;
  missed: number | null;
}

export type Work = Pick<Entry, "answers" | "seconds">;

export type Result = Pick<Entry, "score" | "correct" | "missed"> & { finished_at: string };

export type EntrySummary = Pick<
  Entry,
  "id" | "contest_id" | "student_id" | "finished_at" | "score"
>;

export type PastEntry = Entry & { contest: Contest | null };

export interface PracticeScore {
  subject: Subject;
  taken_at: string;
  score: number;
}

interface PrintBase {
  id: string;
  account_id: string;
  questions: Question[];
  created_at: string;
}
export interface PrintedTest extends PrintBase {
  subject: Subject;
  level: Level;
}
export interface Worksheet extends PrintBase {
  subject: "worksheet";
  level: null;
  topics: Topic[];
  shuffled: boolean;
}
export type Print = PrintedTest | Worksheet;
type NewPrint = Omit<PrintedTest, "id" | "created_at"> | Omit<Worksheet, "id" | "created_at">;

export const PRINT_FILES = ["test", "key", "lessons", "all"] as const;
export type PrintFile = (typeof PRINT_FILES)[number];
/** As zipped base64. Real ones have about 100,000 characters or fewer. */
const MOST_FILE_LENGTH = 400_000;

export type PrintSummary =
  & (Omit<PrintedTest, "account_id" | "questions"> | Omit<Worksheet, "account_id" | "questions">)
  & {
    length: number;
  };

export interface CustomQuiz {
  id: string;
  account_id: string;
  topics: Topic[];
  level: Level;
  shuffled: boolean;
}

export interface QuizEntry {
  id: string;
  quiz: CustomQuiz;
  questions: Question[];
  answers: string[];
  finished_at: string | null;
}

export type QuizSummary = CustomQuiz & {
  created_at: string;
  entries: (Pick<QuizEntry, "id" | "finished_at"> & {
    started_at: string;
    correct: number | null;
    length: number;
  })[];
};

export interface RankedEntry {
  score: number;
  missed: number;
  correct: number;
  grade: number | null;
  student: Pick<Student, "account_id" | "name" | "grade">;
}

export interface Store extends ParentStore {
  userId(request: Request): Promise<string | null>;
  contest(id: string): Promise<Contest | null>;
  contests(): Promise<Contest[]>;
  studentOf(user: string): Promise<Student | null>;
  saveStudent(user: string, student: Pick<Student, "name" | "grade">): Promise<void>;
  forget(student: Pick<Student, "account_id" | "parent_email">): Promise<void>;
  accountWith(email: string): Promise<string | null>;
  childEmail(parentEmail: string): Promise<string | null>;
  /** Finds or makes the account. Gives a single-use token that signs a browser in to it. */
  signIn(email: string): Promise<string>;
  addCode(code: Omit<Code, "tries">): Promise<void>;
  code(id: string): Promise<Code | null>;
  codesFor(email: string): Promise<Pick<Code, "sent_at">[]>;
  countTry(code: Code): Promise<boolean>;
  forgetCode(id: string): Promise<void>;
  forgetCodes(before: string): Promise<void>;
  claimNews(): Promise<News | null>;
  unclaimNews(news: News): Promise<void>;
  setNews(token: string, stopped_at: string | null): Promise<boolean>;
  entriesOf(student: string): Promise<EntrySummary[]>;
  student(id: string): Promise<Student | null>;
  entry(id: string): Promise<Entry | null>;
  entryOf(contest: string, student: string): Promise<Entry | null>;
  membership(user: string): Promise<Membership>;
  useAccessCode(user: string, code: string): Promise<CodeUse>;
  unmade(): Promise<Pick<Contest, "id" | "subject" | "level"> | null>;
  versions(kind: TestKind): Promise<Version[]>;
  recentTests(subject: Subject, level: Level, count: number): Promise<Question[][]>;
  saveQuestions(contest: string, questions: Question[]): Promise<void>;
  questions(contest: string): Promise<Question[] | null>;
  addEntry(
    entry: Pick<Entry, "contest_id" | "subject" | "student_id" | "questions" | "grade">,
  ): Promise<Entry | null>;
  practicesOf(student: string, subject: Subject): Promise<Entry[]>;
  forgetPractices(ids: string[]): Promise<void>;
  practiceScores(student: string): Promise<PracticeScore[]>;
  secretQuestions(now: string): Promise<Question[]>;
  saveAnswers(entry: string, before: string[], work: Work): Promise<boolean>;
  finish(entry: string, work: Work, result: Result): Promise<void>;
  unfinished(contest: string): Promise<Entry[]>;
  ranked(contest: string): Promise<RankedEntry[]>;
  testsOf(student: string): Promise<PastEntry[]>;
  quizzesOf(user: string): Promise<Quiz[]>;
  methods(): Promise<Map<string, Methods>>;
  trickNames(): Promise<string[]>;
  solvingTopics(): Promise<SolvingTopic[]>;
  tricks(): Promise<Map<string, Trick & { hidden: boolean }>>;
  levelRows(tricks: string[]): Promise<LevelRow[]>;
  printsOf(user: string): Promise<PrintSummary[]>;
  print(id: string): Promise<Print | null>;
  printedQuestions(since: string): Promise<Question[]>;
  printFile(id: string, file: PrintFile): Promise<string | null>;
  addPrintFiles(id: string, files: Partial<Record<PrintFile, string>>): Promise<void>;
  addPrint(print: NewPrint): Promise<Print>;
  forgetPrint(id: string): Promise<void>;
  addQuiz(quiz: Omit<CustomQuiz, "id">): Promise<CustomQuiz>;
  quiz(id: string): Promise<CustomQuiz | null>;
  customQuizzesOf(user: string): Promise<QuizSummary[]>;
  forgetQuiz(id: string): Promise<void>;
  addQuizEntry(
    entry: { quiz_id: string; student_id: string; questions: Question[] },
  ): Promise<Pick<QuizEntry, "id"> | null>;
  quizEntry(id: string): Promise<QuizEntry | null>;
  openQuizEntry(quiz: string, student: string): Promise<QuizEntry | null>;
  finishedQuizzes(student: string, since: string): Promise<QuizEntry[]>;
  saveQuizAnswers(entry: string, before: string[], answers: string[]): Promise<boolean>;
  finishQuiz(entry: string, result: { answers: string[]; correct: number; finished_at: string }): Promise<void>;
}

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
const readId = (value: unknown) => {
  if (typeof value !== "string" || !UUID.test(value)) throw new Refusal(422, "An id is missing");
  return value;
};

type Changes = Map<number, string>;

const readChanges = ({ changes }: Record<string, unknown>): Changes => {
  if (typeof changes !== "object" || changes === null) throw new Refusal(422, "The answers can't be read");
  return new Map(
    Object.entries(changes).map(([key, answer]) => {
      const index = Number(key);
      const isQuestion = /^\d+$/.test(key) && index < TEST_LENGTH;
      if (!isQuestion || typeof answer !== "string" || answer.length > 80) {
        throw new Refusal(422, "The answers can't be read");
      }
      return [index, answer];
    }),
  );
};

/** The app has the same rule (lib/tournament/paper.ts). */
const withChanges = (
  { answers, questions, subject }: Pick<Entry, "answers" | "questions"> & { subject: Subject | "quiz" },
  changes: Changes,
) => {
  const next = [...answers];
  for (const [index, answer] of changes) {
    const stays = subject === "number_sense" && isAnswered(next[index]);
    if (stays || index >= questions.length) continue;
    while (next.length < index) next.push("");
    next[index] = answer;
  }
  return next;
};

/**
 * The app counts the seconds, because only it knows which question the student
 * is at. They change no score, so what can't be read is left out.
 */
const withSeconds = (
  { seconds: before, questions }: Pick<Entry, "seconds" | "questions">,
  given: unknown,
  most: number,
) => {
  if (!Array.isArray(given)) return before;
  return questions.map((_, i) => {
    const now: unknown = given[i];
    const isTime = typeof now === "number" && now > 0;
    return Math.max(before[i] ?? 0, isTime ? Math.min(Math.round(now), most) : 0);
  });
};

const isMember = ({ free_until, paid_until }: Membership) => !!free_until || !!paid_until;

const canDraw = (figures: unknown) => Number(figures) >= FIGURES;

/** A page or an app that was opened before a release may not know a new kind of drawing yet. */
const refuseUndrawn = (questions: Question[], figures: unknown) => {
  if (canDraw(figures) || !questions.some(({ figure }) => figure)) return;
  throw new Refusal(409, "This test has new drawings. Reload this page, or close the app and open it again");
};

/**
 * What the browser may know while someone answers. Named one by one, so that nothing new gets out by
 * itself.
 */
const withoutAnswers = (questions: Question[]) =>
  questions.map(({ question, choices, format, units, rtl, any_form, exact, figure }) => ({
    question,
    ...(figure && { figure }),
    choices,
    format,
    units,
    rtl,
    any_form,
    estimate: exact !== undefined,
  }));

const withoutFigures = (versions: Version[]) => versions.filter(({ makers }) => !makers.some(hasFigure));

type Rules = Pick<Contest, "title" | "minutes"> & {
  id: string | null;
  results_at: string | null;
};

const PRACTICE: Record<Subject, Rules & { questions: number }> = {
  number_sense: {
    id: null,
    title: "Number sense practice test",
    questions: TEST_LENGTH,
    minutes: 10,
    results_at: null,
  },
  math: {
    id: null,
    title: "General math practice test",
    questions: MATH_LENGTH,
    minutes: 40,
    results_at: null,
  },
};

const POINTS: Record<Subject, Points> = { number_sense: NUMBER_SENSE_POINTS, math: MATH_POINTS };

const gradeEntry = ({ questions, subject }: Pick<Entry, "questions" | "subject">, answers: string[]) =>
  gradeTest(questions, answers, POINTS[subject]);

const wrongOf = ({ score, correct }: Pick<RankedEntry, "score" | "correct">) =>
  (correct * MATH_POINTS.right - score) / -MATH_POINTS.wrong;

const accuracyOf = ({ correct, missed }: Pick<RankedEntry, "correct" | "missed">) =>
  correct ? correct / (correct + missed) : 0;

const deadlineOf = (entry: Entry, { minutes }: Rules) => Date.parse(entry.started_at) + minutes * 60_000;

const canTake = ({ grade }: Pick<Student, "grade">, { level }: Pick<Contest, "level">) => {
  const [lowest, highest] = GRADES[level];
  return grade >= lowest && grade <= highest;
};

const levelOf = (student: Pick<Student, "grade">): Level =>
  canTake(student, { level: "elementary" }) ? "elementary" : "middle";

const levelTaken = ({ grade }: Pick<Entry, "grade">): Level => grade === null ? "middle" : levelOf({ grade });

const kindOf = (subject: Subject, level: Level): TestKind =>
  subject === "number_sense" ? level : level === "middle" ? "math" : "elementary_math";

const isVisible = ({ hidden, testers }: Contest, user: string | null) =>
  !hidden || (user !== null && testers.includes(user));

/**
 * Never asks what is secret, and nothing that is better avoided either, unless that leaves too few
 * problems: some versions have only a handful.
 */
export const buildClear = (
  versions: Version[],
  kind: TestKind,
  secret: Question[],
  avoided: Question[],
  steps?: Map<string, Methods>,
) => {
  const build = (old: Question[]) => buildTest(versions, kind, old, secureRandomInt, steps);
  try {
    return build([...secret, ...avoided]);
  } catch (error) {
    console.error(error);
    return build(secret);
  }
};

const RECENT_TESTS = 4;

export const createHandler = (
  store: Store,
  mailer: Mailer | null,
  now: () => number = Date.now,
) => {
  const contestFor = async (id: string, user: string) => {
    const contest = await store.contest(id);
    if (!contest || !isVisible(contest, user)) {
      throw new Refusal(404, "We can't find this competition");
    }
    return contest;
  };

  const entryFor = async (id: string, user: string) => {
    const entry = await store.entry(id);
    const student = entry && (await store.student(entry.student_id));
    if (!entry || student?.account_id !== user) throw new Refusal(404, "We can't find this test");
    const contest: Rules = entry.contest_id ? await contestFor(entry.contest_id, user) : PRACTICE[entry.subject];
    return { entry, contest };
  };

  const isOver = (entry: Entry, rules: Rules) => !!entry.finished_at || now() > deadlineOf(entry, rules) + GRACE_MS;

  const isOut = ({ results_at }: Pick<Rules, "results_at">) => !results_at || now() >= Date.parse(results_at);

  const finish = async (entry: Entry, { answers, seconds }: Work, at: number) => {
    const { score, right, missed } = gradeEntry(entry, answers);
    const finished_at = new Date(at).toISOString();
    await store.finish(entry.id, { answers, seconds }, { score, correct: right, missed, finished_at });
  };

  const running = (entry: Entry, contest: Rules) => ({
    entry: entry.id,
    milliseconds_left: Math.max(0, deadlineOf(entry, contest) - now()),
    answers: entry.answers,
    seconds: entry.seconds,
    points: POINTS[entry.subject],
    questions: withoutAnswers(entry.questions),
  });

  const visibleContests = async (user: string | null) =>
    (await store.contests()).filter(
      (contest) => isVisible(contest, user) && now() < Date.parse(contest.results_at) + LISTED_MS,
    );

  const forgetCodes = () => store.forgetCodes(new Date(now() - DAY_MS).toISOString());

  const sendNews = async () => {
    if (!mailer) return;
    for (let sent = 0; sent < NEWS_AT_ONCE; sent++) {
      const news = await store.claimNews();
      if (!news) return;
      try {
        const { today } = await mailer.send(newsMail(news));
        if (today >= BUSY_MAIL_DAY) return;
      } catch (error) {
        console.error(error);
        // One address that doesn't work must not hold up the others, now or in an hour.
        if (error instanceof RefusedMail) continue;
        await store.unclaimNews(news);
        return;
      }
    }
  };

  const setNews = async (url: URL, stopped_at: string | null) => {
    if (!(await store.setNews(readId(url.searchParams.get("token")), stopped_at))) {
      throw new Refusal(404, "This link no longer works");
    }
    return { stopped: stopped_at !== null };
  };

  /**
   * One at a time, because several are more work than Supabase allows for a
   * request.
   */
  const makeTest = async () => {
    const contest = await store.unmade();
    if (!contest) return { made: false };
    const { id, subject, level } = contest;
    const kind = kindOf(subject, level);
    const [versions, steps, recent, printed] = await Promise.all([
      store.versions(kind),
      // Not `methods`: this can wait until the steps can be read, and the choices need them.
      subject === "math" ? store.methods() : undefined,
      store.recentTests(subject, level, RECENT_TESTS),
      store.printedQuestions(new Date(now() - PRINT_REST_MS).toISOString()),
    ]);
    await store.saveQuestions(
      id,
      buildClear(versions, kind, [], [...recent.flat(), ...printed], steps),
    );
    return { made: true };
  };

  const testsOf = async (student: Student, contests: Contest[]) => {
    const isLate = async ({ id, contest_id, finished_at }: EntrySummary) => {
      const contest = !finished_at && contests.find((x) => x.id === contest_id);
      const entry = contest && (await store.entry(id));
      if (!entry || !isOver(entry, contest)) return false;
      await finish(entry, entry, deadlineOf(entry, contest));
      return true;
    };
    const entries = await store.entriesOf(student.id);
    const late = await Promise.all(entries.map(isLate));
    return late.includes(true) ? await store.entriesOf(student.id) : entries;
  };

  const list = async (user: string | null) => {
    await forgetCodes().catch(console.error);
    await parents.sendConfirms().catch(console.error);
    const contests = await visibleContests(user);
    const student = user && (await store.studentOf(user));
    const entries = student ? await testsOf(student, contests) : [];
    const membership = user && (await store.membership(user));
    const listed = (subject: Subject) =>
      contests.filter((contest) => contest.subject === subject).map((contest) => {
        const entry = entries.find(({ contest_id }) => contest_id === contest.id);
        return {
          id: contest.id,
          title: contest.title,
          subject,
          level: contest.level,
          questions: PRACTICE[subject].questions,
          minutes: contest.minutes,
          opens_at: contest.opens_at,
          closes_at: contest.closes_at,
          results_at: contest.results_at,
          members_only: contest.members_only,
          suits: !!student && canTake(student, contest),
          entry: entry ? { id: entry.id, finished: !!entry.finished_at, score: entry.score } : null,
        };
      });
    return {
      member: !!membership && isMember(membership),
      free_until: membership ? membership.free_until : null,
      student: student
        ? {
          name: student.name,
          grade: student.grade,
        }
        : null,
      contests: listed("number_sense"),
      math_contests: listed("math"),
    };
  };

  const readStudent = ({ name: given, grade }: Record<string, unknown>) => {
    const name = readName(given);
    if (!name) throw new Refusal(422, "Check the name. It needs 2 to 40 letters, without numbers");
    const [lowest, highest] = [GRADES.elementary[0], GRADES.middle[1]];
    if (typeof grade !== "number" || !Number.isInteger(grade) || grade < lowest || grade > highest) {
      throw new Refusal(422, `NumBlitz is for grades ${lowest} to ${highest}`);
    }
    return { name, grade };
  };

  const sendMail = async (to: Mailer, mail: Mail) => {
    try {
      await to.send(mail);
    } catch (error) {
      if (error instanceof RefusedMail) throw new Refusal(422, "We can't email this address. Check it");
      if (!(error instanceof OutOfMail)) throw error;
      console.error(error.message);
      const midnight = new Date(Math.ceil(now() / DAY_MS) * DAY_MS);
      const hour = midnight.toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric" });
      throw new Refusal(429, `We can't send more emails today. Try again after ${hour} Central Time`);
    }
  };

  const parents = createParents(store, mailer, sendMail, readId, now);

  const sendCode = async (request: Request, user: string | null) => {
    const body = await readBody(request);
    const email = readEmail(body.email);
    if (!email) throw new Refusal(422, "Check the email address");
    if (!mailer) throw new Refusal(403, "We can't send emails right now");
    const id = crypto.randomUUID();
    const sent = await store.codesFor(email);
    if (sent[0] && now() < Date.parse(sent[0].sent_at) + SEND_AGAIN_MS) {
      throw new Refusal(429, "Wait a minute before asking for another code");
    }
    const today = sent.filter(({ sent_at }) => now() < Date.parse(sent_at) + DAY_MS);
    if (today.length >= MOST_CODES_A_DAY) {
      throw new Refusal(429, "We already sent 5 codes to this address today. Try again tomorrow");
    }
    if (!(await store.mayEmail(request))) throw new Refusal(429, BUSY_CONNECTION);

    const code = secureRandomInt(1_000_000).toString().padStart(6, "0");
    await store.addCode({
      id,
      email,
      hash: await hashOf(id, code),
      sent_at: new Date(now()).toISOString(),
      account_id: user,
    });
    try {
      await sendMail(mailer, signInMail(email, { id, code }));
    } catch (error) {
      // Or else asking again would have to wait for a code that never comes.
      await store.forgetCode(id).catch(console.error);
      throw error;
    }
    return { id };
  };

  const emailToSignIn = async (email: string) =>
    (await store.accountWith(email)) ? email : (await store.childEmail(email)) ?? email;

  /** The same code can come twice, when the first answer got lost. */
  const enter = async (request: Request, user: string | null) => {
    const body = await readBody(request);
    const code = await store.code(readId(body.id));
    if (!code || now() >= Date.parse(code.sent_at) + MINUTES_TO_ENTER * 60_000) {
      throw new Refusal(410, "This code has expired. Ask for a new one");
    }
    if (code.tries >= MOST_TRIES) throw new Refusal(429, "Too many tries. Ask for a new code");
    if (!(await store.countTry(code))) throw new Refusal(409, "Try again");
    if (typeof body.code !== "string" || (await hashOf(code.id, body.code)) !== code.hash) {
      throw new Refusal(422, "That's not the right code. Check our latest email");
    }
    if (code.account_id && code.account_id !== user) throw new Refusal(403, "Sign in again first");

    return { token: code.account_id ? null : await store.signIn(await emailToSignIn(code.email)) };
  };

  const saveStudent = async (request: Request, user: string) => {
    const student = readStudent(await readBody(request));
    if ((await store.parentsYes(user, false)).waits) {
      throw new Refusal(403, "First a parent has to give permission");
    }
    await store.saveStudent(user, student);
    return student;
  };

  const useAccessCode = async (request: Request, user: string) => {
    const given = (await readBody(request)).code;
    const code = typeof given === "string" ? given.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
    const use = await store.useAccessCode(user, code);
    if (use !== "used") throw new Refusal(...CODE_REFUSALS[use]);
    return { free_until: (await store.membership(user)).free_until };
  };

  const start = async (request: Request, user: string) => {
    const body = await readBody(request);
    const contest = await contestFor(readId(body.contest), user);
    const student = await store.studentOf(user);
    if (!student) throw new Refusal(403, NO_STUDENT);
    if (!canTake(student, contest)) throw new Refusal(403, "This test is for other grades");

    let entry = await store.entryOf(contest.id, student.id);
    if (!entry) {
      if (now() < Date.parse(contest.opens_at)) throw new Refusal(403, "This competition isn't open yet");
      if (now() >= Date.parse(contest.closes_at)) throw new Refusal(403, "It's too late to start this test");
      if (contest.members_only && !isMember(await store.membership(user))) {
        throw new Refusal(402, "This competition is for members");
      }
      const others = (await store.contests())
        .filter(({ id, subject, opens_at }) =>
          id !== contest.id && subject === contest.subject &&
          Date.parse(opens_at) === Date.parse(contest.opens_at)
        )
        .map(({ id }) => id);
      const entries = await store.entriesOf(student.id);
      if (entries.some(({ contest_id }) => contest_id !== null && others.includes(contest_id))) {
        throw new Refusal(409, "You already took the test for another grade in this competition");
      }
      const questions = await store.questions(contest.id);
      if (!questions) throw new Refusal(403, "This test isn't ready yet. Try again later");
      refuseUndrawn(questions, body.figures);
      entry = (await store.addEntry({
        contest_id: contest.id,
        subject: contest.subject,
        student_id: student.id,
        questions,
        grade: student.grade,
      })) ??
        // Two taps at once: the first one made the test.
        (await store.entryOf(contest.id, student.id));
      if (!entry) throw new Error("the new entry is missing");
    }
    if (entry.finished_at) throw new Refusal(409, "You already took this test");
    refuseUndrawn(entry.questions, body.figures);
    return running(entry, contest);
  };

  const save = async (request: Request, user: string) => {
    const body = await readBody(request);
    const changes = readChanges(body);
    for (let tries = 0; tries < MOST_SAVES; tries++) {
      const { entry, contest } = await entryFor(readId(body.entry), user);
      if (isOver(entry, contest)) throw new Refusal(409, "This test is over");
      const work = {
        answers: withChanges(entry, changes),
        seconds: withSeconds(entry, body.seconds, contest.minutes * 60),
      };
      if (await store.saveAnswers(entry.id, entry.answers, work)) return { saved: true };
      // A second device saved something in between.
    }
    throw new Error("the answers keep changing");
  };

  const end = async (request: Request, user: string) => {
    const body = await readBody(request);
    const { entry, contest } = await entryFor(readId(body.entry), user);
    const changes = readChanges(body);
    if (!entry.finished_at) {
      await finish(
        entry,
        isOver(entry, contest) ? entry : {
          answers: withChanges(entry, changes),
          seconds: withSeconds(entry, body.seconds, contest.minutes * 60),
        },
        Math.min(now(), deadlineOf(entry, contest)),
      );
    }
    return { finished: true };
  };

  const review = async (url: URL, user: string) => {
    const { entry, contest } = await entryFor(readId(url.searchParams.get("entry")), user);
    if (!entry.finished_at) throw new Refusal(409, "This test isn't graded yet");
    const { questions, answers, seconds, subject } = entry;
    const { score, ...grade } = gradeEntry(entry, answers);
    const { id, title, results_at } = contest;
    const early = { contest: id, title, results_at, score, points: POINTS[entry.subject] };
    if (!isOut(contest)) return { ...early, out: false };
    const [known, topics] = await Promise.all([methods(), solvingTopics()]);
    return {
      ...early,
      out: true,
      ...grade,
      ...solveTest(known, topics, { questions, subject, level: levelTaken(entry) }),
      questions: questions.map(withoutNumbers),
      answers,
      time: Math.round((Date.parse(entry.finished_at) - Date.parse(entry.started_at)) / 1000),
      seconds,
    };
  };

  const ranking = async (url: URL, user: string) => {
    const contest = await contestFor(readId(url.searchParams.get("contest")), user);
    if (now() < Date.parse(contest.results_at)) throw new Refusal(403, "The results aren't out yet");
    for (const entry of await store.unfinished(contest.id)) {
      await finish(entry, entry, deadlineOf(entry, contest));
    }
    const isMath = contest.subject === "math";
    const entries = (await store.ranked(contest.id)).map((entry) => ({
      ...entry,
      missed: isMath ? wrongOf(entry) : entry.missed,
    }));
    return {
      title: contest.title,
      subject: contest.subject,
      level: contest.level,
      entries: entries
        .sort((a, b) => b.score - a.score || (isMath ? accuracyOf(b) - accuracyOf(a) : a.missed - b.missed))
        .map(({ score, missed, grade, student }) => ({
          name: publicName(student.name),
          grade: grade ?? student.grade,
          score,
          missed,
          you: student.account_id === user,
        })),
    };
  };

  const readTests = async (tests: Entry[]) => {
    const missed = tests.flatMap((test) => {
      const at = test.finished_at ?? test.started_at;
      const questions = missedIn(test.questions, test.answers);
      const isRecent = now() - Date.parse(at) < FORGET_MS;
      return isRecent && questions.length ? [{ at, questions, subject: test.subject, level: levelTaken(test) }] : [];
    });
    if (!missed.length) return [];
    const [known, topics] = await Promise.all([methods(), solvingTopics()]);
    return missed.map(({ at, ...test }) => readContest(at, solveTest(known, topics, test).tricks));
  };

  const progressOf = async (student: Student) => {
    const [tests, quizzes, names, older, custom] = await Promise.all([
      store.testsOf(student.id),
      store.quizzesOf(student.account_id),
      store.trickNames(),
      store.practiceScores(student.id),
      store.finishedQuizzes(student.id, new Date(now() - FORGET_MS).toISOString()),
    ]);
    const past = tests.flatMap(({ contest, ...test }) => contest && isOut(contest) ? [{ ...test, contest }] : []);
    const pastOf = (subject: Subject) =>
      past.filter((test) => test.subject === subject).map((test) => ({
        entry: test.id,
        opens_at: test.contest.opens_at,
        score: gradeEntry(test, test.answers).score,
      }));
    const practices = tests.filter(({ contest }) => !contest);
    const practiced = practices.filter((test) => isOver(test, PRACTICE[test.subject]));
    const practiceOf = (subject: Subject) => {
      const isSubject = (test: { subject: Subject }) => test.subject === subject;
      const { questions, minutes } = PRACTICE[subject];
      return {
        questions,
        minutes,
        running: practiced.filter(isSubject).length < practices.filter(isSubject).length,
        tests: practiced.filter(isSubject).flatMap((test) => {
          const { reached, score } = gradeEntry(test, test.answers);
          return reached ? [{ entry: test.id, started_at: test.started_at, score }] : [];
        }),
        older: older.filter(isSubject).map(({ taken_at, score }) => ({ taken_at, score })),
      };
    };
    return {
      member: true,
      name: student.name,
      to_fix: tricksToFix(
        [
          ...await readTests([...past, ...practiced]),
          ...quizzes.map(readQuiz),
          ...custom.flatMap(({ finished_at, questions, answers }) => readCustomQuiz(finished_at!, questions, answers)),
        ],
        (name) => names.includes(name),
        now(),
      ).map((trick) => ({ trick })),
      tests: pastOf("number_sense"),
      math_tests: pastOf("math"),
      practice: practiceOf("number_sense"),
      math_practice: practiceOf("math"),
    };
  };

  const memberOf = async (user: string) => {
    const student = await store.studentOf(user);
    return student && isMember(await store.membership(user)) ? student : null;
  };

  const refuseStranger = async (user: string, what: string): Promise<Student> => {
    const student = await memberOf(user);
    if (student) return student;
    if (isMember(await store.membership(user))) throw new Refusal(403, NO_STUDENT);
    throw new Refusal(402, `${what} are for members`);
  };

  const practice = async (request: Request, user: string) => {
    const { subject = "number_sense", figures } = await readBody(request);
    if (subject !== "number_sense" && subject !== "math") {
      throw new Refusal(422, "There is no practice test for this");
    }
    const student = await refuseStranger(user, "Practice tests");
    const isMath = subject === "math";
    const rules = PRACTICE[subject];
    const tests = await store.practicesOf(student.id, subject);
    const [latest, oldest] = [tests.at(0), tests.at(KEPT_PRACTICES - 1)];
    if (latest && !latest.finished_at) {
      if (!isOver(latest, rules)) {
        refuseUndrawn(latest.questions, figures);
        return running(latest, rules);
      }
      await finish(latest, latest, deadlineOf(latest, rules));
    }
    if (oldest && now() < Date.parse(oldest.started_at) + DAY_MS) {
      throw new Refusal(
        429,
        `You already took ${KEPT_PRACTICES} practice tests today. Come back tomorrow`,
      );
    }

    const level = levelOf(student);
    const kind = kindOf(subject, level);
    const [versions, secret, steps] = await Promise.all([
      store.versions(kind),
      store.secretQuestions(new Date(now()).toISOString()),
      isMath ? methods() : undefined,
    ]);
    const drawn = canDraw(figures) ? versions : withoutFigures(versions);
    const questions = buildTest(drawn, kind, secret, secureRandomInt, steps);
    const { id: student_id, grade } = student;
    const entry = (await store.addEntry({ contest_id: null, subject, student_id, questions, grade })) ??
      // Two taps at once: the first one made the test.
      (await store.practicesOf(student.id, subject)).at(0);
    if (!entry || entry.finished_at) throw new Error("the new practice test is missing");
    const old = tests.slice(KEPT_PRACTICES - 1).map(({ id }) => id);
    if (old.length) await store.forgetPractices(old).catch(console.error);
    return running(entry, rules);
  };

  const isPrintLocked = (membership: Membership) => membership.prints_locked && !isMember(membership);

  const refuseTooMany = async (user: string) => {
    const dayAgo = now() - DAY_MS;
    const made = (await store.printsOf(user)).filter((x) => Date.parse(x.created_at) > dayAgo);
    if (made.length >= MOST_PRINTS_A_DAY) {
      throw new Refusal(429, `You made ${MOST_PRINTS_A_DAY} prints since yesterday. Please try again tomorrow`);
    }
  };

  const methods = () =>
    store.methods().catch((error) => {
      console.error(error);
      return new Map<string, Methods>();
    });

  const solvingTopics = () =>
    store.solvingTopics().catch((error) => {
      console.error(error);
      return [];
    });

  const showPrint = ({ account_id: _, questions, ...print }: Print) => ({
    ...print,
    questions: questions.map(withoutNumbers),
  });

  const printOf = async (id: unknown, user: string) => {
    const print = await store.print(readId(id));
    if (print?.account_id !== user) throw new Refusal(404, "We can't find this test");
    return print;
  };

  const readPrintFile = (value: string) => {
    const file = PRINT_FILES.find((x) => x === value);
    if (!file) throw new Refusal(422, "There is no such file");
    return file;
  };

  const savePrintFiles = async (request: Request, user: string) => {
    const { id, files } = await readBody(request);
    const print = await printOf(id, user);
    const stored: Partial<Record<PrintFile, string>> = {};
    for (const [name, pdf] of Object.entries(files ?? {})) {
      const file = readPrintFile(name);
      // Every zipped file starts like this.
      if (typeof pdf !== "string" || pdf.length > MOST_FILE_LENGTH || !/^H4sI[\w+/]+=*$/.test(pdf)) {
        throw new Refusal(422, "This isn't a PDF of a test");
      }
      stored[file] = pdf;
    }
    if (Object.keys(stored).length) await store.addPrintFiles(print.id, stored);
    return { done: true };
  };

  const prints = async (url: URL, user: string) => {
    const id = url.searchParams.get("id");
    if (id === null) {
      const [prints, membership] = await Promise.all([store.printsOf(user), store.membership(user)]);
      return {
        tests: prints.filter(({ subject }) => subject !== "worksheet"),
        worksheets: prints.filter(({ subject }) => subject === "worksheet"),
        locked: isPrintLocked(membership),
      };
    }
    const print = await printOf(id, user);
    const file = url.searchParams.get("file");
    if (file !== null) return { pdf: await store.printFile(print.id, readPrintFile(file)) };
    refuseUndrawn(print.questions, url.searchParams.get("figures"));
    if (print.subject === "worksheet") return showPrint(print);
    // Without the steps this must fail, because the website stores the solutions that it draws.
    const [known, topics] = await Promise.all([store.methods(), store.solvingTopics()]);
    const { solutions } = solveTest(known, topics, { ...print, level: print.level ?? "middle" });
    return {
      ...showPrint(print),
      solutions,
    };
  };

  const readPick = async (body: Record<string, unknown>, most: number) => {
    const topics = readTopics(body.topics, most);
    if (!topics) throw new Refusal(422, `Pick 1 to ${MOST_TOPICS} topics, and at most ${most} problems`);
    const level: Level = body.level === "elementary" ? "elementary" : "middle";
    const [tricks, levelRows] = await Promise.all([
      store.tricks(),
      level === "elementary" ? store.levelRows(topics.map(({ name }) => name)) : null,
    ]);
    if (topics.some(({ name }) => tricks.get(name)?.hidden !== false)) {
      throw new Refusal(422, "One of these topics is gone. Please pick again");
    }
    const shuffled = body.shuffled === true;
    return {
      topics,
      level,
      shuffled,
      make: () => makeWorksheet(tricks, topics, shuffled, canDraw(body.figures), levelRows),
    };
  };

  const worksheetFrom = async (body: Record<string, unknown>, user: string): Promise<NewPrint> => {
    const { topics, shuffled, make } = await readPick(body, MOST_PROBLEMS);
    return { account_id: user, subject: "worksheet", level: null, topics, shuffled, questions: make() };
  };

  const testFrom = async (body: Record<string, unknown>, user: string): Promise<NewPrint> => {
    const { subject = "number_sense" } = body;
    if (subject !== "number_sense" && subject !== "math") {
      throw new Refusal(422, "There are no such tests to print");
    }
    const isMath = subject === "math";
    const { level } = body;
    if (level !== "elementary" && level !== "middle") throw new Refusal(422, "Pick a level");
    const kind = kindOf(subject, level);
    const [versions, steps, secret, old] = await Promise.all([
      store.versions(kind),
      isMath ? methods() : undefined,
      store.secretQuestions(new Date(now()).toISOString()),
      store.secretQuestions(new Date(now() - PRINT_REST_MS).toISOString()),
    ]);
    const drawn = canDraw(body.figures) ? versions : withoutFigures(versions);
    const questions = buildClear(drawn, kind, secret, old, steps);
    return { account_id: user, subject, level, questions };
  };

  const makeUnsaved = async (kind: TestKind | "quiz") => {
    if (kind === "quiz") {
      const names = [...await store.tricks()].filter(([, { hidden }]) => !hidden).map(([name]) => name);
      const topics = Array.from({ length: Math.min(MOST_TOPICS, names.length) }, () => ({
        name: names.splice(secureRandomInt(names.length), 1)[0],
        count: MOST_PROBLEMS / MOST_TOPICS,
      }));
      return (await readPick({ topics, figures: FIGURES }, MOST_PROBLEMS)).make();
    }
    const [versions, steps, secret] = await Promise.all([
      store.versions(kind),
      store.methods(),
      store.secretQuestions(new Date(now()).toISOString()),
    ]);
    return buildTest(versions, kind, secret, secureRandomInt, steps);
  };

  const checks = new Map<string, { at: number; length: Promise<number> }>();
  /** Anyone can ask, so the answer says only that it worked, and is kept for a while. */
  const check = async (url: URL) => {
    const kind = CHECKED.find((x) => x === url.searchParams.get("kind"));
    if (!kind) throw new Refusal(422, `kind must be one of ${CHECKED.join(", ")}`);
    let last = checks.get(kind);
    if (!last || now() - last.at > CHECK_REST_MS) {
      last = { at: now(), length: makeUnsaved(kind).then(({ length }) => length) };
      checks.set(kind, last);
    }
    return { questions: await last.length };
  };

  const makePrint = async (request: Request, user: string) => {
    const body = await readBody(request);
    if (isPrintLocked(await store.membership(user))) {
      throw new Refusal(402, "Tests to print are for members");
    }
    await refuseTooMany(user);
    return showPrint(await store.addPrint(await (body.topics ? worksheetFrom : testFrom)(body, user)));
  };

  const deletePrint = async (request: Request, user: string) => {
    const { id } = await readBody(request);
    await store.forgetPrint((await printOf(id, user)).id);
    return { done: true };
  };

  const lastUse = ({ created_at, entries }: QuizSummary) => Date.parse(entries.at(0)?.started_at ?? created_at);

  const quizzes = async (user: string) => ({
    quizzes: (await store.customQuizzesOf(user)).sort((a, b) => lastUse(b) - lastUse(a)).map((
      { id, topics, level, shuffled, entries },
    ) => ({
      id,
      topics,
      level,
      shuffled,
      taken: entries.map(({ id, started_at, finished_at, correct, length }) => ({
        entry: id,
        started_at,
        finished: !!finished_at,
        correct,
        length,
      })),
    })),
  });

  const saveQuiz = async (request: Request, user: string) => {
    const body = await readBody(request);
    await refuseStranger(user, "Custom quizzes");
    const { topics, level, shuffled } = await readPick(body, MOST_QUIZ_PROBLEMS);
    if ((await store.customQuizzesOf(user)).length >= MOST_SAVED_QUIZZES) {
      throw new Refusal(409, `You have ${MOST_SAVED_QUIZZES} custom quizzes. Delete one to save another`);
    }
    return { id: (await store.addQuiz({ account_id: user, topics, level, shuffled })).id };
  };

  const quizFor = async (id: unknown, user: string) => {
    const quiz = await store.quiz(readId(id));
    if (quiz?.account_id !== user) throw new Refusal(404, "We can't find this quiz");
    return quiz;
  };

  const startQuiz = async (request: Request, user: string) => {
    const { id, figures } = await readBody(request);
    const quiz = await quizFor(id, user);
    const student = await store.studentOf(user);
    let entry = student && (await store.openQuizEntry(quiz.id, student.id));
    if (!entry) {
      const member = await refuseStranger(user, "Custom quizzes");
      const dayAgo = now() - DAY_MS;
      const today = (await store.customQuizzesOf(user)).flatMap(({ entries }) => entries)
        .filter(({ started_at }) => Date.parse(started_at) > dayAgo);
      if (today.length >= MOST_QUIZZES_A_DAY) {
        throw new Refusal(429, `You took ${MOST_QUIZZES_A_DAY} custom quizzes since yesterday. Come back tomorrow`);
      }
      const questions = (await readPick({ ...quiz, figures }, MOST_QUIZ_PROBLEMS)).make();
      await store.addQuizEntry({ quiz_id: quiz.id, student_id: member.id, questions });
      // Also after two taps at once, when the first one made it.
      entry = await store.openQuizEntry(quiz.id, member.id);
      if (!entry) throw new Error("the new quiz is missing");
    }
    refuseUndrawn(entry.questions, figures);
    return { entry: entry.id, answers: entry.answers, questions: withoutAnswers(entry.questions) };
  };

  const quizEntryFor = async (id: unknown, user: string) => {
    const entry = await store.quizEntry(readId(id));
    if (entry?.quiz.account_id !== user) throw new Refusal(404, "We can't find this quiz");
    return entry;
  };

  const saveQuizAnswers = async (request: Request, user: string) => {
    const body = await readBody(request);
    const changes = readChanges(body);
    for (let tries = 0; tries < MOST_SAVES; tries++) {
      const entry = await quizEntryFor(body.entry, user);
      if (entry.finished_at) throw new Refusal(409, "This quiz is over");
      const answers = withChanges({ ...entry, subject: "quiz" }, changes);
      if (await store.saveQuizAnswers(entry.id, entry.answers, answers)) return { saved: true };
      // A second device saved something in between.
    }
    throw new Error("the answers keep changing");
  };

  const endQuiz = async (request: Request, user: string) => {
    const body = await readBody(request);
    const entry = await quizEntryFor(body.entry, user);
    const changes = readChanges(body);
    if (!entry.finished_at) {
      const answers = withChanges({ ...entry, subject: "quiz" }, changes);
      const { right } = gradeQuiz(entry.questions, answers);
      await store.finishQuiz(entry.id, { answers, correct: right, finished_at: new Date(now()).toISOString() });
    }
    return { finished: true };
  };

  const reviewQuiz = async (url: URL, user: string) => {
    const { finished_at, answers, quiz, questions } = await quizEntryFor(url.searchParams.get("entry"), user);
    if (!finished_at) throw new Refusal(409, "This quiz isn't finished yet");
    const known = await methods();
    return {
      quiz: quiz.id,
      topics: quiz.topics,
      ...gradeQuiz(questions, answers),
      tricks: questions.map(({ name }) => name),
      questions: questions.map(withoutNumbers),
      answers,
      solutions: questions.map((question) => solutionsFor(known, question)),
    };
  };

  const deleteQuiz = async (request: Request, user: string) => {
    const { id } = await readBody(request);
    await store.forgetQuiz((await quizFor(id, user)).id);
    return { done: true };
  };

  const progress = async (user: string) => {
    const student = await memberOf(user);
    if (student) return await progressOf(student);
    return { member: false, needs_student: isMember(await store.membership(user)) };
  };

  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") return new Response(null, { headers: HEADERS });
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/(functions\/v1\/)?contest/, "").replace(/\/$/, "");
    const route = `${request.method} ${path}`;
    try {
      if (route === "GET /parent/allow") return reply(await parents.asking(url));
      if (route === "POST /parent/allow") return reply(await parents.allow(request));
      if (route === "GET /parent/page") return reply(await parents.page(url));
      if (route === "POST /parent/link") return reply(await parents.sendLink(request));
      if (route === "POST /parent/change") return reply(await parents.change(request));
      if (route === "POST /mail") {
        await sendNews();
        return reply({ done: true });
      }
      if (route === "GET /check") return reply(await check(url));
      if (route === "POST /make") return reply(await makeTest());
      if (route === "POST /mail-stop") {
        return reply(await setNews(url, new Date(now()).toISOString()));
      }
      if (route === "POST /mail-allow") return reply(await setNews(url, null));
      const user = await store.userId(request);
      if (route === "GET ") return reply(await list(user));
      if (route === "POST /code") return reply(await sendCode(request, user));
      if (route === "POST /enter") return reply(await enter(request, user));
      if (!user) throw new Refusal(401, "Sign in first");
      if (route === "GET /parent") return reply(await parents.state(user));
      if (route === "POST /parent/ask") return reply(await parents.ask(request, user));
      if (route === "POST /parent/enter") return reply(await parents.enter(request, user));
      if (route === "POST /student") return reply(await saveStudent(request, user));
      if (route === "POST /access") return reply(await useAccessCode(request, user));
      if (route === "POST /start") return reply(await start(request, user));
      if (route === "POST /practice") return reply(await practice(request, user));
      if (route === "POST /save") return reply(await save(request, user));
      if (route === "POST /finish") return reply(await end(request, user));
      if (route === "GET /review") return reply(await review(url, user));
      if (route === "GET /ranking") return reply(await ranking(url, user));
      if (route === "GET /progress") return reply(await progress(user));
      if (route === "GET /prints") return reply(await prints(url, user));
      if (route === "POST /prints/delete") return reply(await deletePrint(request, user));
      if (route === "POST /prints/files") return reply(await savePrintFiles(request, user));
      if (route === "POST /prints") return reply(await makePrint(request, user));
      if (route === "GET /quizzes") return reply(await quizzes(user));
      if (route === "POST /quizzes") return reply(await saveQuiz(request, user));
      if (route === "POST /quizzes/start") return reply(await startQuiz(request, user));
      if (route === "POST /quizzes/save") return reply(await saveQuizAnswers(request, user));
      if (route === "POST /quizzes/delete") return reply(await deleteQuiz(request, user));
      if (route === "POST /quizzes/finish") return reply(await endQuiz(request, user));
      if (route === "GET /quizzes/review") return reply(await reviewQuiz(url, user));
      throw new Refusal(404, "Not Found");
    } catch (error) {
      if (error instanceof Refusal) return reply({ detail: error.message }, error.status);
      console.error(route, error);
      return reply({ detail: "Internal Server Error" }, 500);
    }
  };
};
