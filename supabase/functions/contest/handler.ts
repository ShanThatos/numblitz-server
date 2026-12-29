// The contest API. The server keeps the clock and the answers, so a browser can't cheat with either.
//
//   GET  /contest                        the tournaments, and the account's student and tests
//   POST /contest/code   { name, grade, email }   only for iPhone apps up to 1.4.0: emails the parent a code that
//                                        registers a student for competitions. Nobody else registers any more
//   POST /contest/code   { email }                emails a code that signs in, also for the first time
//   POST /contest/enter  { id, code }             takes the code: the parent's yes, or a sign-in
//   POST /contest/student { name, grade }         saves who uses the account, once a parent said yes
//   /contest/parent …                    a parent's yes to everything, and the parent's page: see parent.ts
//   GET  /contest/permission?token=      whom the parent's email is about
//   POST /contest/access { code }        gives the account the membership for free, until a date
//   POST /contest/forget     { token }   the parent deletes the student and the account
//   POST /contest/mail                   sends the reminders and results emails that are due
//   POST /contest/make                   makes the questions of one contest that has none yet
//   POST /contest/mail-stop?token=       the parent stops those two emails, and nothing else
//   POST /contest/mail-allow?token=      the parent wants them again
//   POST /contest/start      { contest }          starts a test, or goes on with one
//   POST /contest/practice   { subject }          for members: starts a practice test, or goes on
//                                        with one. The subject is number_sense if it is left out
//   POST /contest/save       { entry, changes, seconds }   keeps new and changed answers, by question
//                                        counting from 0. An answer in number sense stays. The
//                                        seconds are for each question so far, and can be left out
//   POST /contest/finish     { entry, changes, seconds }   ends and grades the test
//   GET  /contest/review?entry=          the score, and all the rest once results are out. A
//                                        practice test has no results to wait for
//   GET  /contest/ranking?contest=       everyone's place, once results are out
//   GET  /contest/progress               for members: the tricks to work on, and past scores
//   GET  /contest/prints                 the tests that the account made to print
//   GET  /contest/prints?id=             one of them, with its questions and answers, and a test's steps
//   GET  /contest/prints?id=&file=       its stored PDF, or null: "test", "key", "all" or, for a
//                                        worksheet, "lessons"
//   POST /contest/prints/files { id, files }  stores the PDFs, which the browser draws
//   POST /contest/prints     { level }   makes another, general math with { subject: "math" } too
//   POST /contest/prints     { topics, shuffled, level }  makes a worksheet with problems of these
//                                        topics: [{ name, count }], at most 5 with 50 problems. For the
//                                        level "elementary" only those that its tests could ask
//   POST /contest/prints/delete { id }   deletes one, with its files
//   GET  /contest/quizzes                the custom quizzes that the account saved, and each time one was taken
//   POST /contest/quizzes    { topics, shuffled, level }  for members: saves one, with at most 20 problems
//   POST /contest/quizzes/start  { id }   takes one with new questions, or goes on with it
//   POST /contest/quizzes/save   { entry, changes }  keeps new and changed answers. Any can change
//   POST /contest/quizzes/finish { entry, changes }  ends and grades it
//   GET  /contest/quizzes/review?entry=  every question with its answer and solution
//   POST /contest/quizzes/delete { id }   deletes one, with its results
//
// A client that can show drawings says so with `figures: 1` in the body or `&figures=1` in the address of
// `start`, `practice`, `prints` and `quizzes`. Others get no question that needs one.
//
// The first four and those with `mail` need no sign-in: only the parent's emails have the code and
// the tokens, and `mail` sends nothing that isn't due, however often it is asked. `make` needs none
// either: it says only whether it made one, and does nothing once all have questions.

import { FIGURES } from "../problems/figure.ts";
import { hasFigure, type Trick } from "../problems/generator.ts";
import type { LevelRow } from "../problems/level.ts";
import { secureRandomInt } from "../problems/random.ts";
import {
  buildTest,
  type Level,
  MATH_LENGTH,
  type Question,
  RECENT_TESTS,
  TEST_LENGTH,
  type TestKind,
  type Version,
  withoutNumbers,
} from "./build.ts";
import { gradeQuiz, gradeTest, isAnswered, MATH_POINTS, NUMBER_SENSE_POINTS, type Points } from "./grade.ts";
import { hashOf, HEADERS, readBody, readEmail, Refusal, reply } from "./http.ts";
import {
  codeMail,
  confirmMail,
  type Mail,
  type Mailer,
  MINUTES_TO_ENTER,
  newsMail,
  OutOfMail,
  RefusedMail,
  signInMail,
} from "./mail.ts";
import { publicName, readName } from "./names.ts";
import { createParents, type ParentStore } from "./parent.ts";
import { type Methods, sendSolutions } from "../problems/steps.ts";
import { solutionsFor } from "./plain.ts";
import { FORGET_MS, type Quiz, readContest, readCustomQuiz, readQuiz, tricksToFix } from "./progress.ts";
import { makeWorksheet, MOST_PROBLEMS, MOST_TOPICS, readTopics, type Topic } from "./worksheet.ts";

/** For answers that were sent in time but took a while to arrive. */
const GRACE_MS = 10_000;
/** How often to try when another device saves at the same moment. */
const MOST_SAVES = 5;
/** How long a tournament stays listed after its results. */
const LISTED_MS = 14 * 24 * 3_600_000;
const DAY_MS = 24 * 3_600_000;
/** So that nobody can fill a stranger's inbox. */
const MOST_CODES_A_DAY = 5;
const SEND_AGAIN_MS = 60_000;
/** The free plan of our mail service sends 100 emails a day. Above this, the codes come first. */
const BUSY_MAIL_DAY = 60;
/** So that whoever opens the page doesn't wait long. */
const CONFIRMS_AT_ONCE = 10;
/** More than a day's worth on the free plan. The job that asks for them waits a minute at most. */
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
 * The grades that can take each level. NumBlitz is for no others. The database has the same: the
 * function `private.can_compete`, and a check on each column `grade`.
 */
const GRADES: Record<Level, [number, number]> = { elementary: [3, 5], middle: [6, 8] };
/**
 * How many practice tests of each subject we keep of each student. A new one replaces the oldest,
 * unless that one is less than a day old. So this is also the most that a student can take in a day.
 * Of the older ones we keep the date and the score, for the progress page.
 */
export const KEPT_PRACTICES = 10;
/** Of each account, against abuse. People only hear of it when they reach it. */
export const MOST_PRINTS_A_DAY = 30;
/** Custom quizzes on screen: how many problems each has, and how many an account keeps, so that the list stays short (both the owner's wishes). */
export const MOST_QUIZ_PROBLEMS = 20;
export const MOST_SAVED_QUIZZES = 20;
/** Taken, against abuse. */
export const MOST_QUIZZES_A_DAY = 30;
/** For this long, printed tests don't repeat a contest that is over, nor a new contest a printed test. */
const PRINT_REST_MS = 30 * DAY_MS;

export interface Contest {
  id: string;
  title: string;
  subject: Subject;
  level: Level;
  minutes: number;
  opens_at: string;
  /** The last moment to start. Tests go on for `minutes` after it. */
  closes_at: string;
  /** Until then students see only their own score. After the last test, and `GRACE_MS`, are over. */
  results_at: string;
  hidden: boolean;
  /** Accounts that can use the contest while it is hidden. */
  testers: string[];
  members_only: boolean;
}

/** Each account has one student, from the parent's yes and a name and grade on. That is all it takes to compete. */
export interface Student {
  id: string;
  account_id: string;
  name: string;
  grade: number;
  parent_email: string;
  /** Sent to the parent only: whoever has it may delete the student and the account. */
  token: string;
  /** When the parent said yes. */
  agreed_at: string;
  /** The id of the second email, which goes out a day after the yes. */
  confirm_mail: string | null;
}

export type NewStudent = Pick<
  Student,
  "account_id" | "name" | "grade" | "parent_email" | "token" | "agreed_at"
>;

/** An email about a competition that is due: a reminder before it, or a note once results are out. */
export interface News extends Pick<Contest, "opens_at"> {
  student_id: string;
  contest_id: string;
  kind: "reminder" | "results";
  name: string;
  parent_email: string;
  /** Can only stop or allow these emails. */
  mail_token: string;
  /** The tests of the competition for this student, number sense first. */
  tests: Pick<Contest, "subject" | "closes_at" | "minutes">[];
}

/**
 * What an account may do. The database function `membership_of` works it out: see the migration
 * `add_memberships` in numblitz-app.
 */
export interface Membership {
  /** When free access ends. Null without free access. */
  free_until: string | null;
  /** Until when a payment counts. Null for those who don't pay. */
  paid_until: string | null;
  /** Whether this account sees the membership. While it is off, only testers do. */
  is_on: boolean;
  /** Whether everyone does, so that people can really pay. */
  is_live: boolean;
  /** Whether it can give others free access. */
  is_owner: boolean;
  /** Whether only members can make tests to print. */
  prints_locked: boolean;
}

/** What came of using an access code. "wait" is for too many wrong ones in a day. */
export type CodeUse = "used" | "wrong" | "ended" | "full" | "wait";

/** A code that we emailed. Kept for a day at most. */
export interface Code {
  id: string;
  email: string;
  hash: string;
  tries: number;
  sent_at: string;
  /** Who asked for it, if they were signed in. */
  account_id: string | null;
  /** The student to register. Null when the code only signs in. */
  name: string | null;
  grade: number | null;
}

/** What a test is about. A competition is all the contests that open at the same time. */
export type Subject = "number_sense" | "math";

export interface Entry {
  id: string;
  /** Null for a practice test. */
  contest_id: string | null;
  subject: Subject;
  student_id: string;
  questions: Question[];
  answers: string[];
  /** How long the student spent on each question so far. Empty when the app didn't say. */
  seconds: number[];
  started_at: string;
  finished_at: string | null;
  /** The student's grade at that time. Null for older tests. */
  grade: number | null;
  score: number | null;
  correct: number | null;
  missed: number | null;
}

/** What a student did in a test. */
export type Work = Pick<Entry, "answers" | "seconds">;

export type Result = Pick<Entry, "score" | "correct" | "missed"> & { finished_at: string };

export type EntrySummary = Pick<
  Entry,
  "id" | "contest_id" | "student_id" | "finished_at" | "score"
>;

/** A test with what it takes to tell whether its results are out. */
export type PastEntry = Entry & { contest: Contest | null };

/** All that is left of a practice test that made room for a newer one. */
export interface PracticeScore {
  subject: Subject;
  taken_at: string;
  score: number;
}

/** What people print. The questions are saved, so that it and its key can be printed again. */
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
/** Problems of the topics that someone picked, for any grade. */
export interface Worksheet extends PrintBase {
  subject: "worksheet";
  level: null;
  topics: Topic[];
  shuffled: boolean;
}
export type Print = PrintedTest | Worksheet;
type NewPrint = Omit<PrintedTest, "id" | "created_at"> | Omit<Worksheet, "id" | "created_at">;

/** The PDFs: the test or worksheet, the key with the solutions, a worksheet's explanations, and all together. */
export const PRINT_FILES = ["test", "key", "lessons", "all"] as const;
export type PrintFile = (typeof PRINT_FILES)[number];
/** As zipped base64. Real ones have about 100,000 characters or fewer. */
const MOST_FILE_LENGTH = 400_000;

/** `length` is the number of questions. */
export type PrintSummary = (Omit<PrintedTest, "account_id" | "questions"> | Omit<Worksheet, "account_id" | "questions">) & {
  length: number;
};

/**
 * What someone picked for a quiz on screen. Only the plan is saved, and each time it is taken it has
 * new questions (the owner's wish, December 29, 2026).
 */
export interface CustomQuiz {
  id: string;
  account_id: string;
  topics: Topic[];
  level: Level;
  shuffled: boolean;
}

/** One time that a student took a custom quiz. There is no clock. */
export interface QuizEntry {
  id: string;
  quiz: CustomQuiz;
  questions: Question[];
  answers: string[];
  finished_at: string | null;
}

export type QuizSummary = CustomQuiz & {
  created_at: string;
  /** Newest first. `length` is the number of questions. */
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
  /** At the time of the test. */
  grade: number | null;
  student: Pick<Student, "account_id" | "name" | "grade">;
}

export interface Store extends ParentStore {
  /** The account that sent the request, or null when it isn't signed in. */
  userId(request: Request): Promise<string | null>;
  contest(id: string): Promise<Contest | null>;
  /** The newest ones, newest first. */
  contests(): Promise<Contest[]>;
  studentOf(user: string): Promise<Student | null>;
  studentWith(token: string): Promise<Student | null>;
  /** Null if the account has a student already. */
  addStudent(student: NewStudent): Promise<Student | null>;
  /** Saves the name and grade of whoever uses the account, for competitions too. */
  saveStudent(user: string, student: Pick<Student, "name" | "grade">): Promise<void>;
  /** Deletes the student's whole account with all its scores, and the codes sent to the parent. */
  forget(student: Pick<Student, "account_id" | "parent_email">): Promise<void>;
  /** The account that signs in with this email address. */
  accountWith(email: string): Promise<string | null>;
  /** What the account of this parent's child signs in with. Null unless there is exactly one. */
  childEmail(parentEmail: string): Promise<string | null>;
  /** Finds or makes the account, and a single-use token that signs a browser in to it. */
  signIn(email: string): Promise<{ account: string; token: string }>;
  addCode(code: Omit<Code, "tries">): Promise<void>;
  code(id: string): Promise<Code | null>;
  /** Newest first. */
  codesFor(email: string): Promise<Pick<Code, "sent_at" | "name">[]>;
  /** Counts one more try. False if another try came in between. */
  countTry(code: Code): Promise<boolean>;
  /** For a code that couldn't be sent. */
  forgetCode(id: string): Promise<void>;
  /** Deletes the codes sent before this time, with the names in them. */
  forgetCodes(before: string): Promise<void>;
  /** Students whose parent agreed before this time and has no second email yet, oldest first. */
  unconfirmed(before: string, count: number): Promise<Student[]>;
  /**
   * The next email that is due, marked as sent. The database decides, and has the switch that keeps
   * these emails off: see the migration `add_competition_mail` in numblitz-app.
   */
  claimNews(): Promise<News | null>;
  /** For an email that couldn't be sent, so that it goes out later. */
  unclaimNews(news: News): Promise<void>;
  /** Stops these emails to a parent, or allows them again with null. False if nobody has the token. */
  setNews(token: string, stopped_at: string | null): Promise<boolean>;
  entriesOf(student: string): Promise<EntrySummary[]>;
  student(id: string): Promise<Student | null>;
  entry(id: string): Promise<Entry | null>;
  entryOf(contest: string, student: string): Promise<Entry | null>;
  membership(user: string): Promise<Membership>;
  useAccessCode(user: string, code: string): Promise<CodeUse>;
  changeStudent(
    id: string,
    values: Pick<Student, "confirm_mail">,
  ): Promise<void>;
  /** The next contest without questions. */
  unmade(): Promise<Pick<Contest, "id" | "subject" | "level"> | null>;
  versions(kind: TestKind): Promise<Version[]>;
  /** The latest tests of a subject and level, newest first. */
  recentTests(subject: Subject, level: Level, count: number): Promise<Question[][]>;
  /** Changes nothing if the contest has questions. */
  saveQuestions(contest: string, questions: Question[]): Promise<void>;
  /** What everyone in the contest is asked. */
  questions(contest: string): Promise<Question[] | null>;
  /** Null if the student already has an entry, or a practice test of the subject that isn't finished. */
  addEntry(
    entry: Pick<Entry, "contest_id" | "subject" | "student_id" | "questions" | "grade">,
  ): Promise<Entry | null>;
  /** The practice tests of a student in a subject, newest first. */
  practicesOf(student: string, subject: Subject): Promise<Entry[]>;
  /** Keeps only the date and the score of each. */
  forgetPractices(ids: string[]): Promise<void>;
  /** Of the practice tests that made room, oldest first. */
  practiceScores(student: string): Promise<PracticeScore[]>;
  /** What the contests ask whose results come out after this time, hidden ones too. */
  secretQuestions(now: string): Promise<Question[]>;
  /**
   * Changes nothing once the entry is finished, or when its answers aren't `before` any more, such
   * as after a save from a second device. False then.
   */
  saveAnswers(entry: string, before: string[], work: Work): Promise<boolean>;
  /** Changes nothing once the entry is finished. */
  finish(entry: string, work: Work, result: Result): Promise<void>;
  unfinished(contest: string): Promise<Entry[]>;
  /** Finished entries only. */
  ranked(contest: string): Promise<RankedEntry[]>;
  /** All tests of a student, practice tests too, oldest first. */
  testsOf(student: string): Promise<PastEntry[]>;
  /** The latest quizzes and practices that the account saved. */
  quizzesOf(user: string): Promise<Quiz[]>;
  /** How to work out problems, for the tricks that have it: see steps.ts of the problems function. */
  methods(): Promise<Map<string, Methods>>;
  /** The names of the tricks that have a page. */
  trickNames(): Promise<string[]>;
  /** All tricks, also the hidden ones. */
  tricks(): Promise<Map<string, Trick & { hidden: boolean }>>;
  /** How hard the problems of these tricks are for elementary school. */
  levelRows(tricks: string[]): Promise<LevelRow[]>;
  /** What the account made to print, newest first. */
  printsOf(user: string): Promise<PrintSummary[]>;
  print(id: string): Promise<Print | null>;
  /** The questions of an account's latest tests of this kind, newest first. */
  recentPrints(user: string, test: Pick<PrintedTest, "subject" | "level">, count: number): Promise<Question[][]>;
  /** What the latest tests made after this time ask, whoever made them. Worksheets don't count. */
  printedQuestions(since: string): Promise<Question[]>;
  printFile(id: string, file: PrintFile): Promise<string | null>;
  /** Keeps the ones that are stored already. */
  addPrintFiles(id: string, files: Partial<Record<PrintFile, string>>): Promise<void>;
  addPrint(print: NewPrint): Promise<Print>;
  /** With its files. */
  forgetPrint(id: string): Promise<void>;
  addQuiz(quiz: Omit<CustomQuiz, "id">): Promise<CustomQuiz>;
  quiz(id: string): Promise<CustomQuiz | null>;
  /** Of an account, newest first. */
  customQuizzesOf(user: string): Promise<QuizSummary[]>;
  /** With what was taken of it. */
  forgetQuiz(id: string): Promise<void>;
  /** Null if the student is in the middle of this quiz. */
  addQuizEntry(entry: { quiz_id: string; student_id: string; questions: Question[] }): Promise<Pick<QuizEntry, "id"> | null>;
  quizEntry(id: string): Promise<QuizEntry | null>;
  /** The one that isn't finished. */
  openQuizEntry(quiz: string, student: string): Promise<QuizEntry | null>;
  /** The ones that a student finished after this time. */
  finishedQuizzes(student: string, since: string): Promise<QuizEntry[]>;
  /** As `saveAnswers`. */
  saveQuizAnswers(entry: string, before: string[], answers: string[]): Promise<boolean>;
  /** Changes nothing once the entry is finished. */
  finishQuiz(entry: string, result: { answers: string[]; correct: number; finished_at: string }): Promise<void>;
}

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
const readId = (value: unknown) => {
  if (typeof value !== "string" || !UUID.test(value)) throw new Refusal(422, "An id is missing");
  return value;
};

/** By question, counting from 0. An empty answer takes one back. */
type Changes = Map<number, string>;

const readChanges = ({ changes, answers }: Record<string, unknown>): Changes => {
  // Pages opened before January 2027 send all answers in order, and "" or "$$" for a skipped one.
  const entries: [string, unknown][] = Array.isArray(answers)
    ? answers.map((x, i): [string, unknown] => [i.toString(), x])
      .filter(([, x]) => typeof x !== "string" || isAnswered(x))
    : typeof changes === "object" && changes !== null
    ? Object.entries(changes)
    : [["", null]];
  return new Map(entries.map(([key, answer]) => {
    const index = Number(key);
    const isQuestion = /^\d+$/.test(key) && index < TEST_LENGTH;
    if (!isQuestion || typeof answer !== "string" || answer.length > 80)
      throw new Refusal(422, "The answers can't be read");
    return [index, answer];
  }));
};

/**
 * Number sense is written with a pen, so an answer that was entered stays. In general math and custom
 * quizzes any answer can change. The app has the same rule (lib/tournament/paper.ts).
 */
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
 * The app counts the seconds, because only it knows which question the student is at. They change no
 * score, so what can't be read is left out. A total never goes down, such as on a second device.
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

/**
 * What people paid for doesn't count in iPhone apps that say "ios": Apple allows that only if the app
 * sells it too (App Review Guideline 3.1.3(b)), and those don't. The first version that sells it must
 * say "ios-store". Free access counts everywhere.
 */
const isMember = ({ free_until, paid_until }: Membership, app: string | null) =>
  !!free_until || (!!paid_until && app !== "ios");

const canDraw = (figures: unknown) => Number(figures) >= FIGURES;

/**
 * Older apps, and pages that were opened before a release. An iPhone app fetches its new code while it
 * is open and uses it from the next start, so the message says how to get there, and the way around it.
 */
const refuseUndrawn = (questions: Question[], figures: unknown, app: string | null) => {
  if (canDraw(figures) || !questions.some(({ figure }) => figure)) return;
  throw new Refusal(
    409,
    app
      ? "This test has drawings, so the app needs its newest update. Close NumBlitz completely, open it, wait a " +
        "minute, then close and open it once more. You can also take the test in a browser at numblitz.app"
      : "This test has drawings, so this page needs to be newer. Reload it, then open the test again",
  );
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

const withoutFigures = (versions: Version[]) =>
  versions.filter(({ makers }) => !makers.some(hasFigure));

/** What a test needs to know about its contest. */
type Rules = Pick<Contest, "title" | "minutes"> & {
  id: string | null;
  results_at: string | null;
};

/** Nobody else takes the same practice test, so its results are out at once. */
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

/** In general math, where only right and wrong answers change the score. */
const wrongOf = ({ score, correct }: Pick<RankedEntry, "score" | "correct">) =>
  (correct * MATH_POINTS.right - score) / -MATH_POINTS.wrong;

/** The part of the answers that are right, which breaks ties in TMSCA's general math contests. */
const accuracyOf = ({ correct, missed }: Pick<RankedEntry, "correct" | "missed">) =>
  correct ? correct / (correct + missed) : 0;

const deadlineOf = (entry: Entry, { minutes }: Rules) =>
  Date.parse(entry.started_at) + minutes * 60_000;

const canTake = ({ grade }: Pick<Student, "grade">, { level }: Pick<Contest, "level">) => {
  const [lowest, highest] = GRADES[level];
  return grade >= lowest && grade <= highest;
};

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
  recent: Question[][],
  secret: Question[],
  avoided: Question[],
  steps?: Map<string, Methods>,
) => {
  const build = (old: Question[]) => buildTest(versions, kind, recent, old, secureRandomInt, steps);
  try {
    return build([...secret, ...avoided]);
  } catch (error) {
    console.error(error);
    return build(secret);
  }
};

/** Without a way to send mail, nobody can register or sign in with a code. */
export const createHandler = (
  store: Store,
  mailer: Mailer | null,
  now: () => number = Date.now,
) => {
  const contestFor = async (id: string, user: string) => {
    const contest = await store.contest(id);
    if (!contest || !isVisible(contest, user))
      throw new Refusal(404, "We can't find this competition");
    return contest;
  };

  const entryFor = async (id: string, user: string) => {
    const entry = await store.entry(id);
    const student = entry && (await store.student(entry.student_id));
    if (!entry || student?.account_id !== user) throw new Refusal(404, "We can't find this test");
    const contest: Rules = entry.contest_id
      ? await contestFor(entry.contest_id, user)
      : PRACTICE[entry.subject];
    return { entry, contest };
  };

  /** Too late for more answers. The ones saved in time count, even if the test was left open. */
  const isOver = (entry: Entry, rules: Rules) =>
    !!entry.finished_at || now() > deadlineOf(entry, rules) + GRACE_MS;

  const isOut = ({ results_at }: Pick<Rules, "results_at">) =>
    !results_at || now() >= Date.parse(results_at);

  const finish = async (entry: Entry, { answers, seconds }: Work, at: number) => {
    const { score, right, missed } = gradeEntry(entry, answers);
    const finished_at = new Date(at).toISOString();
    await store.finish(entry.id, { answers, seconds }, { score, correct: right, missed, finished_at });
  };

  /** What the browser may know during the test: no answers, and the time left by the server's clock. */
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
      (contest) =>
        isVisible(contest, user) && now() < Date.parse(contest.results_at) + LISTED_MS,
    );

  const isAnyOpen = (contests: Contest[]) =>
    contests.some(({ closes_at }) => now() < Date.parse(closes_at));

  /**
   * The law wants the name and email deleted when no parent says yes. This runs whenever someone
   * opens the tournament page, and the daily check of the website opens that page.
   */
  const forgetCodes = () => store.forgetCodes(new Date(now() - DAY_MS).toISOString());

  /**
   * The law wants a second email to the parent, some time after the yes. An hourly job asks for the
   * list, so that these go out even when nobody opens the page.
   */
  const sendConfirms = async () => {
    if (!mailer) return;
    const before = new Date(now() - DAY_MS).toISOString();
    for (const student of await store.unconfirmed(before, CONFIRMS_AT_ONCE)) {
      try {
        const { id, today } = await mailer.send(confirmMail(student));
        await store.changeStudent(student.id, { confirm_mail: id });
        if (today >= BUSY_MAIL_DAY) return;
      } catch (error) {
        // One address that doesn't work must not hold up the others.
        console.error(error);
        if (error instanceof OutOfMail) return;
      }
    }
  };

  /** Few enough that codes can still go out: the database counts them, and `BUSY_MAIL_DAY` helps. */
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
    if (!(await store.setNews(readId(url.searchParams.get("token")), stopped_at)))
      throw new Refusal(404, "This link no longer works");
    return { stopped: stopped_at !== null };
  };

  /**
   * Makes the test of a new contest once, so that everyone gets the same questions. One at a time, because
   * several are more work than Supabase allows for a request. A contest stays hidden until someone has read them.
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
      // A whole class may have seen these, with their answers.
      store.printedQuestions(new Date(now() - PRINT_REST_MS).toISOString()),
    ]);
    await store.saveQuestions(id, buildClear(versions, kind, recent, [], printed, steps));
    return { made: true };
  };

  /** Tests that were left open are graded once their time is over, so that the student sees a score. */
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

  /** Works without signing in too, so that anyone can see what is coming. */
  const list = async (user: string | null, app: string | null) => {
    await forgetCodes().catch(console.error);
    await sendConfirms().catch(console.error);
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
          /** Whether it is for the student's grade. */
          suits: !!student && canTake(student, contest),
          entry: entry
            ? { id: entry.id, finished: !!entry.finished_at, score: entry.score }
            : null,
        };
      });
    return {
      member: !!membership && isMember(membership, app),
      /** When free access ends. Null without free access. */
      free_until: membership ? membership.free_until : null,
      open: !!mailer && isAnyOpen(contests),
      student: student
        ? {
          name: student.name,
          grade: student.grade,
        }
        : null,
      contests: listed("number_sense"),
      // Apart, because iPhone apps from before 2027 show one test for each competition.
      math_contests: listed("math"),
    };
  };

  const readStudent = ({ name: given, grade }: Record<string, unknown>) => {
    const name = readName(given);
    if (!name) throw new Refusal(422, "Check the name. It needs 2 to 40 letters, without numbers");
    const [lowest, highest] = [GRADES.elementary[0], GRADES.middle[1]];
    // iPhone apps up to 1.3.0 offer other grades too, and show this message.
    if (typeof grade !== "number" || !Number.isInteger(grade) || grade < lowest || grade > highest)
      throw new Refusal(422, `NumBlitz is for grades ${lowest} to ${highest}`);
    return { name, grade };
  };

  const sendMail = async (to: Mailer, mail: Mail) => {
    try {
      await to.send(mail);
    } catch (error) {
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
    const student = body.name === undefined ? null : readStudent(body);
    const email = readEmail(body.email);
    if (!email) throw new Refusal(422, "Check the email address");
    if (!mailer) throw new Refusal(403, "We can't send emails right now");
    const id = crypto.randomUUID();
    if (student) {
      const account = user ?? (await store.accountWith(email));
      if (!isAnyOpen(await visibleContests(account))) throw new Refusal(403, "Registration isn't open yet");
      if (user && (await store.studentOf(user)))
        throw new Refusal(409, "This account already has a student. Each student needs a separate account");
    }

    const sent = await store.codesFor(email);
    // Someone new gets a code for the account, and seconds later one for the parent's permission.
    const latest = sent.find(({ name }) => (name === null) === !student);
    if (latest && now() < Date.parse(latest.sent_at) + SEND_AGAIN_MS)
      throw new Refusal(429, "Wait a minute before asking for another code");
    const today = sent.filter(({ sent_at }) => now() < Date.parse(sent_at) + DAY_MS);
    if (today.length >= MOST_CODES_A_DAY)
      throw new Refusal(429, "We already sent 5 codes to this address today. Try again tomorrow");

    const code = secureRandomInt(1_000_000).toString().padStart(6, "0");
    await store.addCode({
      id,
      email,
      hash: await hashOf(id, code),
      sent_at: new Date(now()).toISOString(),
      account_id: user,
      name: student?.name ?? null,
      grade: student?.grade ?? null,
    });
    try {
      await sendMail(
        mailer,
        student ? codeMail({ ...student, email, hasAccount: !!user }, { id, code }) : signInMail(email, { id, code }),
      );
    } catch (error) {
      // Or else asking again would have to wait for a code that never comes.
      await store.forgetCode(id).catch(console.error);
      throw error;
    }
    return { id };
  };

  /** A parent who signs in with their own email wants their child's account, not a second one. */
  const emailToSignIn = async (email: string) =>
    (await store.accountWith(email)) ? email : (await store.childEmail(email)) ?? email;

  /** The same code can come twice, when the first answer got lost. */
  const enter = async (request: Request, user: string | null) => {
    const body = await readBody(request);
    const code = await store.code(readId(body.id));
    if (!code || now() >= Date.parse(code.sent_at) + MINUTES_TO_ENTER * 60_000)
      throw new Refusal(410, "This code has expired. Ask for a new one");
    if (code.tries >= MOST_TRIES) throw new Refusal(429, "Too many tries. Ask for a new code");
    if (!(await store.countTry(code))) throw new Refusal(409, "Try again");
    if (typeof body.code !== "string" || (await hashOf(code.id, body.code)) !== code.hash)
      throw new Refusal(422, "That's not the right code. Check our latest email");
    if (code.account_id && code.account_id !== user) throw new Refusal(403, "Sign in again first");

    // Who was signed in when asking keeps that account.
    const { account, token } = code.account_id
      ? { account: code.account_id, token: null }
      : await store.signIn(code.name === null ? await emailToSignIn(code.email) : code.email);
    let student = await store.studentOf(account);
    if (!student && code.name !== null && code.grade !== null) {
      if (!mailer) throw new Refusal(403, "Registration isn't open yet");
      const added = await store.addStudent({
        account_id: account,
        name: code.name,
        grade: code.grade,
        parent_email: code.email,
        token: crypto.randomUUID(),
        agreed_at: new Date(now()).toISOString(),
      });
      student = added ?? (await store.studentOf(account));
    }
    if (student && code.name !== null) await store.saveStudent(account, student);
    return { token, student: student?.name ?? null };
  };

  const saveStudent = async (request: Request, user: string) => {
    const student = readStudent(await readBody(request));
    if ((await store.parentsYes(user, false)).waits)
      throw new Refusal(403, "First a parent has to give permission");
    await store.saveStudent(user, student);
    return student;
  };

  const studentWith = async (token: unknown) => {
    const student = await store.studentWith(readId(token));
    if (!student) throw new Refusal(404, "This link no longer works");
    return student;
  };

  const permission = async (url: URL) => {
    const { name, grade } = await studentWith(url.searchParams.get("token"));
    return { name, grade };
  };

  const forget = async (request: Request) => {
    const student = await studentWith((await readBody(request)).token);
    await store.forget(student);
    return { forgotten: true };
  };

  const useAccessCode = async (request: Request, user: string) => {
    const given = (await readBody(request)).code;
    const code = typeof given === "string" ? given.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
    const use = await store.useAccessCode(user, code);
    if (use !== "used") throw new Refusal(...CODE_REFUSALS[use]);
    return { free_until: (await store.membership(user)).free_until };
  };

  const start = async (request: Request, user: string, app: string | null) => {
    const body = await readBody(request);
    const contest = await contestFor(readId(body.contest), user);
    const student = await store.studentOf(user);
    // iPhone apps up to 1.4.0 register at this point, and never ask to start without it.
    if (!student) throw new Refusal(403, NO_STUDENT);
    if (!canTake(student, contest)) throw new Refusal(403, "This test is for other grades");

    let entry = await store.entryOf(contest.id, student.id);
    if (!entry) {
      if (now() < Date.parse(contest.opens_at)) throw new Refusal(403, "This competition isn't open yet");
      if (now() >= Date.parse(contest.closes_at)) throw new Refusal(403, "It's too late to start this test");
      if (contest.members_only && !isMember(await store.membership(user), app))
        throw new Refusal(402, "This competition is for members");
      // Changing the grade must not give a second test.
      const others = (await store.contests())
        .filter(({ id, subject, opens_at }) =>
          id !== contest.id && subject === contest.subject &&
          Date.parse(opens_at) === Date.parse(contest.opens_at)
        )
        .map(({ id }) => id);
      const entries = await store.entriesOf(student.id);
      if (entries.some(({ contest_id }) => contest_id !== null && others.includes(contest_id)))
        throw new Refusal(409, "You already took the test for another grade in this competition");
      const questions = await store.questions(contest.id);
      if (!questions) throw new Refusal(403, "This test isn't ready yet. Try again later");
      // Before the clock starts.
      refuseUndrawn(questions, body.figures, app);
      entry =
        (await store.addEntry({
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
    refuseUndrawn(entry.questions, body.figures, app);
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
    const { questions, answers, seconds } = entry;
    const { score, ...grade } = gradeEntry(entry, answers);
    const { id, title, results_at } = contest;
    const early = { contest: id, title, results_at, score, points: POINTS[entry.subject] };
    // Others may still take the same test.
    if (!isOut(contest)) return { ...early, out: false };
    const known = await methods();
    return {
      ...early,
      out: true,
      ...grade,
      /** The trick to learn for each question. Those without a page are a "warmup" or an "estimate". */
      tricks: questions.map(({ name }) => name),
      questions: questions.map(withoutNumbers),
      answers,
      /** From start to finish. */
      time: Math.round((Date.parse(entry.finished_at) - Date.parse(entry.started_at)) / 1000),
      /** For each question, or empty for tests from before we counted them. */
      seconds,
      /** For every question, how to work it out, or null where only the answer helps. */
      ...sendSolutions(questions.map((question) => solutionsFor(known, question))),
    };
  };

  const ranking = async (url: URL, user: string) => {
    const contest = await contestFor(readId(url.searchParams.get("contest")), user);
    if (now() < Date.parse(contest.results_at)) throw new Refusal(403, "The results aren't out yet");
    // Tests that were left open still count, with the answers saved in time.
    for (const entry of await store.unfinished(contest.id))
      await finish(entry, entry, deadlineOf(entry, contest));
    const isMath = contest.subject === "math";
    const entries = (await store.ranked(contest.id)).map((entry) => ({
      ...entry,
      // Skipping is free in general math, so only wrong answers break a tie.
      missed: isMath ? wrongOf(entry) : entry.missed,
    }));
    return {
      title: contest.title,
      subject: contest.subject,
      level: contest.level,
      entries: entries
        .sort((a, b) =>
          b.score - a.score || (isMath ? accuracyOf(b) - accuracyOf(a) : a.missed - b.missed)
        )
        .map(({ score, missed, grade, student }) => ({
          name: publicName(student.name),
          grade: grade ?? student.grade,
          score,
          missed,
          you: student.account_id === user,
        })),
    };
  };

  const progressOf = async (student: Student) => {
    const [tests, quizzes, names, older, custom] = await Promise.all([
      store.testsOf(student.id),
      store.quizzesOf(student.account_id),
      store.trickNames(),
      store.practiceScores(student.id),
      store.finishedQuizzes(student.id, new Date(now() - FORGET_MS).toISOString()),
    ]);
    // Until the results are out, a list of mistakes would tell others the questions.
    const past = tests.flatMap(({ contest, ...test }) =>
      contest && isOut(contest) ? [{ ...test, contest }] : []
    );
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
          // One that was only opened says nothing.
          return reached ? [{ entry: test.id, started_at: test.started_at, score }] : [];
        }),
        /** Those that made room for newer ones. They can't be opened any more. */
        older: older.filter(isSubject).map(({ taken_at, score }) => ({ taken_at, score })),
      };
    };
    return {
      member: true,
      name: student.name,
      to_fix: tricksToFix(
        [
          ...[...past, ...practiced].map((test) =>
            readContest(test.finished_at ?? test.started_at, test.questions, test.answers)
          ),
          ...quizzes.map(readQuiz),
          ...custom.flatMap(({ finished_at, questions, answers }) =>
            readCustomQuiz(finished_at!, questions, answers)
          ),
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

  /** Nothing else is asked of a member: no registering (the owner's wish, December 29, 2026). */
  const memberOf = async (user: string, app: string | null) => {
    const student = await store.studentOf(user);
    return student && isMember(await store.membership(user), app) ? student : null;
  };

  /** `what` is for members. A member without a student hears what is missing. */
  const refuseStranger = async (user: string, app: string | null, what: string): Promise<Student> => {
    const student = await memberOf(user, app);
    if (student) return student;
    if (isMember(await store.membership(user), app)) throw new Refusal(403, NO_STUDENT);
    throw new Refusal(402, `${what} are for members`);
  };

  const practice = async (request: Request, user: string, app: string | null) => {
    const { subject = "number_sense", figures } = await readBody(request);
    if (subject !== "number_sense" && subject !== "math")
      throw new Refusal(422, "There is no practice test for this");
    const student = await refuseStranger(user, app, "Practice tests");
    const isMath = subject === "math";
    const rules = PRACTICE[subject];
    const tests = await store.practicesOf(student.id, subject);
    const [latest, oldest] = [tests.at(0), tests.at(KEPT_PRACTICES - 1)];
    if (latest && !latest.finished_at) {
      if (!isOver(latest, rules)) {
        refuseUndrawn(latest.questions, figures, app);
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

    const level: Level = canTake(student, { level: "elementary" }) ? "elementary" : "middle";
    const kind = kindOf(subject, level);
    const [versions, secret, steps] = await Promise.all([
      store.versions(kind),
      store.secretQuestions(new Date(now()).toISOString()),
      isMath ? methods() : undefined,
    ]);
    const recent = tests.slice(0, RECENT_TESTS).map(({ questions }) => questions);
    const drawn = canDraw(figures) ? versions : withoutFigures(versions);
    const questions = buildTest(drawn, kind, recent, secret, secureRandomInt, steps);
    const { id: student_id, grade } = student;
    const entry = (await store.addEntry({ contest_id: null, subject, student_id, questions, grade })) ??
      // Two taps at once: the first one made the test.
      (await store.practicesOf(student.id, subject)).at(0);
    if (!entry || entry.finished_at) throw new Error("the new practice test is missing");
    const old = tests.slice(KEPT_PRACTICES - 1).map(({ id }) => id);
    // The test can start without this, and the next one tries again.
    if (old.length) await store.forgetPractices(old).catch(console.error);
    return running(entry, rules);
  };

  /** The ones made before can always be printed again. */
  const isPrintLocked = (membership: Membership) =>
    membership.prints_locked && !isMember(membership, null);

  const refuseTooMany = async (user: string) => {
    const dayAgo = now() - DAY_MS;
    const made = (await store.printsOf(user)).filter((x) => Date.parse(x.created_at) > dayAgo);
    if (made.length >= MOST_PRINTS_A_DAY)
      throw new Refusal(429, `You made ${MOST_PRINTS_A_DAY} prints since yesterday. Please try again tomorrow`);
  };

  const methods = () =>
    store.methods().catch((error) => {
      // Everything else matters more than the steps.
      console.error(error);
      return new Map<string, Methods>();
    });

  const showPrint = ({ account_id: _, questions, ...print }: Print) =>
    ({ ...print, questions: questions.map(withoutNumbers) });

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

  /** Only the account that sent the files ever gets them back. */
  const savePrintFiles = async (request: Request, user: string) => {
    const { id, files } = await readBody(request);
    const print = await printOf(id, user);
    const stored: Partial<Record<PrintFile, string>> = {};
    for (const [name, pdf] of Object.entries(files ?? {})) {
      const file = readPrintFile(name);
      // Every zipped file starts like this.
      if (typeof pdf !== "string" || pdf.length > MOST_FILE_LENGTH || !/^H4sI[\w+/]+=*$/.test(pdf))
        throw new Refusal(422, "This isn't a PDF of a test");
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
    refuseUndrawn(print.questions, url.searchParams.get("figures"), null);
    // A worksheet comes with the explanations of its topics instead (the owner's wish).
    if (print.subject === "worksheet") return showPrint(print);
    // Without the steps this must fail, because the website stores the solutions that it draws.
    const known = await store.methods();
    return {
      ...showPrint(print),
      /** For each question, how to work it out, or null without steps. */
      ...sendSolutions(print.questions.map((question) => solutionsFor(known, question))),
    };
  };

  /** Problems of the topics that someone picked, on paper or on screen. */
  const readPick = async (body: Record<string, unknown>, most: number) => {
    const topics = readTopics(body.topics, most);
    if (!topics) throw new Refusal(422, `Pick 1 to ${MOST_TOPICS} topics, and at most ${most} problems`);
    const level: Level = body.level === "elementary" ? "elementary" : "middle";
    const [tricks, levelRows] = await Promise.all([
      store.tricks(),
      level === "elementary" ? store.levelRows(topics.map(({ name }) => name)) : null,
    ]);
    // Hidden tricks are unfinished, or parts of a group.
    if (topics.some(({ name }) => tricks.get(name)?.hidden !== false))
      throw new Refusal(422, "One of these topics is gone. Please pick again");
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
    if (subject !== "number_sense" && subject !== "math")
      throw new Refusal(422, "There are no such tests to print");
    const isMath = subject === "math";
    // The website from before 2027-01 names no level for general math, which was only for middle school.
    const { level = isMath ? "middle" : undefined } = body;
    if (level !== "elementary" && level !== "middle") throw new Refusal(422, "Pick a level");
    const kind = kindOf(subject, level);
    const [versions, steps, recent, secret, old] = await Promise.all([
      store.versions(kind),
      isMath ? methods() : undefined,
      store.recentPrints(user, { subject, level }, RECENT_TESTS),
      store.secretQuestions(new Date(now()).toISOString()),
      store.secretQuestions(new Date(now() - PRINT_REST_MS).toISOString()),
    ]);
    const drawn = canDraw(body.figures) ? versions : withoutFigures(versions);
    const questions = buildClear(drawn, kind, recent, secret, old, steps);
    return { account_id: user, subject, level, questions };
  };

  const makePrint = async (request: Request, user: string) => {
    const body = await readBody(request);
    if (isPrintLocked(await store.membership(user)))
      throw new Refusal(402, "Tests to print are for members");
    await refuseTooMany(user);
    return showPrint(await store.addPrint(await (body.topics ? worksheetFrom : testFrom)(body, user)));
  };

  const deletePrint = async (request: Request, user: string) => {
    const { id } = await readBody(request);
    await store.forgetPrint((await printOf(id, user)).id);
    return { done: true };
  };

  const lastUse = ({ created_at, entries }: QuizSummary) => Date.parse(entries.at(0)?.started_at ?? created_at);

  /** The one that was made or taken last comes first. */
  const quizzes = async (user: string) => ({
    quizzes: (await store.customQuizzesOf(user)).sort((a, b) => lastUse(b) - lastUse(a)).map(({ id, topics, level, shuffled, entries }) => ({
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

  const saveQuiz = async (request: Request, user: string, app: string | null) => {
    const body = await readBody(request);
    await refuseStranger(user, app, "Custom quizzes");
    const { topics, level, shuffled } = await readPick(body, MOST_QUIZ_PROBLEMS);
    if ((await store.customQuizzesOf(user)).length >= MOST_SAVED_QUIZZES)
      throw new Refusal(409, `You have ${MOST_SAVED_QUIZZES} custom quizzes. Delete one to save another`);
    return { id: (await store.addQuiz({ account_id: user, topics, level, shuffled })).id };
  };

  const quizFor = async (id: unknown, user: string) => {
    const quiz = await store.quiz(readId(id));
    if (quiz?.account_id !== user) throw new Refusal(404, "We can't find this quiz");
    return quiz;
  };

  const startQuiz = async (request: Request, user: string, app: string | null) => {
    const { id, figures } = await readBody(request);
    const quiz = await quizFor(id, user);
    const student = await store.studentOf(user);
    let entry = student && (await store.openQuizEntry(quiz.id, student.id));
    if (!entry) {
      const member = await refuseStranger(user, app, "Custom quizzes");
      const dayAgo = now() - DAY_MS;
      const today = (await store.customQuizzesOf(user)).flatMap(({ entries }) => entries)
        .filter(({ started_at }) => Date.parse(started_at) > dayAgo);
      if (today.length >= MOST_QUIZZES_A_DAY)
        throw new Refusal(429, `You took ${MOST_QUIZZES_A_DAY} custom quizzes since yesterday. Come back tomorrow`);
      const questions = (await readPick({ ...quiz, figures }, MOST_QUIZ_PROBLEMS)).make();
      await store.addQuizEntry({ quiz_id: quiz.id, student_id: member.id, questions });
      // Also after two taps at once, when the first one made it.
      entry = await store.openQuizEntry(quiz.id, member.id);
      if (!entry) throw new Error("the new quiz is missing");
    }
    refuseUndrawn(entry.questions, figures, app);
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

  const progress = async (user: string, app: string | null) => {
    const student = await memberOf(user, app);
    if (student) return await progressOf(student);
    // The website then leads a member to the parent's permission, not to the membership.
    return { member: false, needs_student: isMember(await store.membership(user), app) };
  };

  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") return new Response(null, { headers: HEADERS });
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/(functions\/v1\/)?contest/, "").replace(/\/$/, "");
    const route = `${request.method} ${path}`;
    try {
      if (route === "GET /permission") return reply(await permission(url));
      if (route === "POST /forget") return reply(await forget(request));
      if (route === "GET /parent/allow") return reply(await parents.asking(url));
      if (route === "POST /parent/allow") return reply(await parents.allow(request));
      if (route === "GET /parent/page") return reply(await parents.page(url));
      if (route === "POST /parent/link") return reply(await parents.sendLink(request));
      if (route === "POST /parent/change") return reply(await parents.change(request));
      if (route === "POST /mail") {
        await sendNews();
        return reply({ done: true });
      }
      if (route === "POST /make") return reply(await makeTest());
      if (route === "POST /mail-stop")
        return reply(await setNews(url, new Date(now()).toISOString()));
      if (route === "POST /mail-allow") return reply(await setNews(url, null));
      const user = await store.userId(request);
      const app = request.headers.get("x-numblitz-app");
      if (route === "GET ") return reply(await list(user, app));
      if (route === "POST /code") return reply(await sendCode(request, user));
      if (route === "POST /enter") return reply(await enter(request, user));
      if (!user) throw new Refusal(401, "Sign in first");
      if (route === "GET /parent") return reply(await parents.state(user));
      if (route === "POST /parent/ask") return reply(await parents.ask(request, user));
      if (route === "POST /parent/enter") return reply(await parents.enter(request, user));
      if (route === "POST /student") return reply(await saveStudent(request, user));
      if (route === "POST /access") return reply(await useAccessCode(request, user));
      if (route === "POST /start") return reply(await start(request, user, app));
      if (route === "POST /practice") return reply(await practice(request, user, app));
      if (route === "POST /save") return reply(await save(request, user));
      if (route === "POST /finish") return reply(await end(request, user));
      if (route === "GET /review") return reply(await review(url, user));
      if (route === "GET /ranking") return reply(await ranking(url, user));
      if (route === "GET /progress") return reply(await progress(user, app));
      if (route === "GET /prints") return reply(await prints(url, user));
      if (route === "POST /prints/delete") return reply(await deletePrint(request, user));
      if (route === "POST /prints/files") return reply(await savePrintFiles(request, user));
      if (route === "POST /prints") return reply(await makePrint(request, user));
      if (route === "GET /quizzes") return reply(await quizzes(user));
      if (route === "POST /quizzes") return reply(await saveQuiz(request, user, app));
      if (route === "POST /quizzes/start") return reply(await startQuiz(request, user, app));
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
