// Reads and writes contests in Supabase, with the service key. handler.ts checks who may do what.

import type { Trick } from "../problems/generator.ts";
import { LEVEL_ROWS, type LevelRow } from "../problems/level.ts";
import { retry } from "../problems/retry.ts";
import { methodsOf } from "../problems/steps.ts";
import type { Question, Version } from "./build.ts";
import type {
  Code,
  CodeUse,
  Contest,
  CustomQuiz,
  Entry,
  EntrySummary,
  Membership,
  News,
  PastEntry,
  PracticeScore,
  Print,
  PrintSummary,
  QuizEntry,
  QuizSummary,
  RankedEntry,
  Store,
  Student,
} from "./handler.ts";
import type { ParentsYes } from "./parent.ts";
import { DAYS_TO_ANSWER } from "./parent_mail.ts";
import type { Quiz } from "./progress.ts";
import { createRest, RequestError } from "./rest.ts";

const STUDENTS = "tournament_students?select=*";

const MOST_SETS = 500;
/** Enough for the page. It must stay above the number that an account can make in a day. */
const MOST_PRINTS = 200;
/** How many printed tests a new contest keeps clear of. With more, it would run out of problems. */
const MOST_PRINTED = 10;

/** Without the questions, which are long and have the answers. */
const CONTEST =
  "id,title,subject:event,level,minutes,opens_at,closes_at,results_at,hidden,testers,members_only";

const QUIZ = "id,account_id,topics,level,shuffled";
const QUIZ_ENTRY = `custom_quiz_entries?select=id,questions,answers,finished_at,quiz:custom_quizzes(${QUIZ})`;
/** More than a student can take in a month. */
const MOST_QUIZ_ENTRIES = 1000;

type VersionRow = Pick<Version, "trick" | "version" | "kind"> & {
  /** The names of the tricks that make the problems. Without any, `rules` is all of the code. */
  parts: string[];
  /** Conditions for the numbers of each part, such as only the easy ones. */
  rules: string;
  range: [number, number];
};

export const createStore = (supabaseUrl: string, serviceKey: string): Store => {
  const { send, read, readOne, change, remove, auth, userId } = createRest(supabaseUrl, serviceKey);
  /** Gives the new row. */
  const add = async <Row>(table: string, body: unknown) => {
    const response = await send(table, { method: "POST", body, prefer: "return=representation" });
    return ((await response.json()) as Row[])[0];
  };

  const rpcOne = async <Row>(name: string, body: unknown) =>
    ((await (await retry(() => send(`rpc/${name}`, { method: "POST", body }))).json()) as Row[])[0];
  const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 3_600_000).toISOString();

  return {
    userId,
    contest: (id) => readOne<Contest>(`contests?select=${CONTEST}&id=eq.${id}`),
    contests: () =>
      read<Contest>(`contests?select=${CONTEST}&questions=not.is.null&order=opens_at.desc&limit=50`),
    studentOf: (user) => readOne<Student>(`${STUDENTS}&account_id=eq.${user}`),
    studentWith: (token) => readOne<Student>(`${STUDENTS}&token=eq.${token}`),
    async addStudent(student) {
      const response = await send("tournament_students?on_conflict=account_id", {
        method: "POST",
        body: student,
        prefer: "return=representation,resolution=ignore-duplicates",
      });
      return ((await response.json()) as Student[]).at(0) ?? null;
    },
    // Sets the same values again when it is repeated.
    saveStudent: (user, { name, grade }) =>
      retry(async () =>
        void (await send("rpc/save_student", { method: "POST", body: { account: user, name, grade } }))
      ),
    parentsYes: (account, marks) => rpcOne<ParentsYes>("parents_yes_of", { account, marks }),
    addRequest: async (body) => void (await send("parent_requests", { method: "POST", body })),
    forgetRequest: (id) => remove(`parent_requests?id=eq.${id}`),
    requestsSent: async (account, email, since) =>
      (await read<{ sent_at: string }>(
        `parent_requests?select=sent_at&or=(account_id.eq.${account},email.eq."${encodeURIComponent(email)}")` +
          `&sent_at=gt.${since}&order=sent_at.desc`,
      )).map(({ sent_at }) => sent_at),
    tryRequest: async (account, request) =>
      (await (await send("rpc/try_parent_request", { method: "POST", body: { account, request } })).json())[0] ?? null,
    requestWith: (token) =>
      readOne(`parent_requests?select=id,account_id&token=eq.${token}&sent_at=gt.${daysAgo(DAYS_TO_ANSWER)}`),
    agree: async (request) => await (await send("rpc/agree_to_all", { method: "POST", body: { request } })).json(),
    unconfirmedParents: async (most) =>
      await (await send("rpc/unconfirmed_parents", { method: "POST", body: { most } })).json(),
    parentConfirmed: (account, confirm_mail) =>
      change(`parent_permissions?account_id=eq.${account}`, { confirm_mail }),
    addLink: async (body) => void (await send("parent_links", { method: "POST", body })),
    forgetLink: (token) => remove(`parent_links?token=eq.${token}`),
    linkWith: (token) => readOne(`parent_links?select=email,made_at&token=eq.${token}`),
    linksSent: async (email, since) =>
      (await read<{ made_at: string }>(
        `parent_links?select=made_at&email=eq.${encodeURIComponent(email)}&made_at=gt.${since}&order=made_at.desc`,
      )).map(({ made_at }) => made_at),
    parentsPage: async (email) =>
      await (await retry(() => send("rpc/parents_page_of", { method: "POST", body: { email } }))).json(),
    setTutor: async (account, is_on) =>
      void (await retry(() => send("rpc/set_tutor", { method: "POST", body: { account, is_on } }))),
    setMails: (account, isOn) =>
      change(`tournament_students?account_id=eq.${account}`, {
        mail_stopped_at: isOn ? null : new Date().toISOString(),
      }),
    async clearTutor(account) {
      // The note last, because an answer on its way saves one only while its conversation is there.
      await remove(`tutor_chats?account_id=eq.${account}`);
      await remove(`tutor_notes?account_id=eq.${account}`);
    },
    async forget({ account_id, parent_email }) {
      await remove(`tournament_codes?email=eq.${encodeURIComponent(parent_email)}`);
      // The database deletes all that belongs to the account with it: the profile, the scores,
      // the student and the tests.
      await retry(async () => {
        const answer = await auth(`admin/users/${account_id}`, undefined, "DELETE");
        await answer.body?.cancel();
        // 404: an earlier try deleted it, but its answer got lost.
        if (!answer.ok && answer.status !== 404)
          throw new Error(`deleting an account: ${answer.status}`);
      });
    },
    async accountWith(email) {
      // The filter also finds longer addresses that contain this one.
      const { users } = await retry(async () => {
        const answer = await auth(`admin/users?per_page=1000&filter=${encodeURIComponent(email)}`);
        if (!answer.ok) throw new Error(`looking up an account: ${answer.status}`);
        return (await answer.json()) as { users: { id: string; email?: string }[] };
      });
      return users.find((user) => user.email?.toLowerCase() === email)?.id ?? null;
    },
    async childEmail(parentEmail) {
      const children = await read<Pick<Student, "account_id">>(
        `tournament_students?select=account_id&parent_email=eq.${encodeURIComponent(parentEmail)}&limit=2`,
      );
      if (children.length !== 1) return null;
      return retry(async () => {
        const answer = await auth(`admin/users/${children[0].account_id}`);
        if (!answer.ok) throw new Error(`looking up an account: ${answer.status}`);
        return ((await answer.json()) as { email?: string }).email ?? null;
      });
    },
    async signIn(email) {
      // The code has shown that the address is theirs. An address that has an account is refused.
      const made = await auth("admin/users", { email, email_confirm: true });
      if (!made.ok && made.status !== 422) throw new Error(`making an account: ${made.status}`);
      await made.body?.cancel();
      const link = await auth("admin/generate_link", { type: "magiclink", email });
      if (!link.ok) throw new Error(`signing in: ${link.status}`);
      const { id, hashed_token } = (await link.json()) as { id: string; hashed_token: string };
      return { account: id, token: hashed_token };
    },
    addCode: async (code) => void (await send("tournament_codes", { method: "POST", body: code })),
    code: (id) => readOne<Code>(`tournament_codes?id=eq.${id}`),
    codesFor: (email) =>
      read<Pick<Code, "sent_at" | "name">>(
        `tournament_codes?select=sent_at,name&email=eq.${encodeURIComponent(email)}&order=sent_at.desc`,
      ),
    async countTry({ id, tries }) {
      const response = await send(`tournament_codes?id=eq.${id}&tries=eq.${tries}`, {
        method: "PATCH",
        body: { tries: tries + 1 },
        prefer: "return=representation",
      });
      return ((await response.json()) as Code[]).length > 0;
    },
    forgetCode: (id) => remove(`tournament_codes?id=eq.${id}`),
    forgetCodes: (before) => remove(`tournament_codes?sent_at=lt.${before}`),
    unconfirmed: (before, count) =>
      read<Student>(
        `${STUDENTS}&confirm_mail=is.null&agreed_at=lt.${before}&order=agreed_at&limit=${count}`,
      ),
    // Not tried again when the answer gets lost: an email that never goes out is better than two.
    claimNews: async () => {
      const response = await send("rpc/claim_competition_mail", { method: "POST", body: {} });
      return ((await response.json()) as News[]).at(0) ?? null;
    },
    unclaimNews: ({ student_id, contest_id, kind }) =>
      remove(
        `competition_mail?student_id=eq.${student_id}&contest_id=eq.${contest_id}&kind=eq.${kind}`,
      ),
    async setNews(token, stopped_at) {
      const response = await retry(() =>
        send(`tournament_students?mail_token=eq.${token}`, {
          method: "PATCH",
          body: { mail_stopped_at: stopped_at },
          prefer: "return=representation",
        })
      );
      return ((await response.json()) as Student[]).length > 0;
    },
    entriesOf: (student) =>
      read<EntrySummary>(
        `tournament_entries?select=id,contest_id,student_id,finished_at,score&student_id=eq.${student}`,
      ),
    student: (id) => readOne<Student>(`${STUDENTS}&id=eq.${id}`),
    entry: (id) => readOne<Entry>(`tournament_entries?id=eq.${id}`),
    entryOf: (contest, student) =>
      readOne<Entry>(`tournament_entries?contest_id=eq.${contest}&student_id=eq.${student}`),
    membership: async (user) => {
      const response = await retry(() =>
        send("rpc/membership_of", { method: "POST", body: { account: user } })
      );
      return ((await response.json()) as Membership[])[0];
    },
    async useAccessCode(user, code) {
      const response = await send("rpc/use_access_code", {
        method: "POST",
        body: { account: user, given: code },
      });
      return (await response.json()) as CodeUse;
    },
    changeStudent: (id, values) => change(`tournament_students?id=eq.${id}`, values),
    unmade: () =>
      readOne<Pick<Contest, "id" | "subject" | "level">>(
        "contests?select=id,subject:event,level&questions=is.null&order=opens_at,id&limit=1",
      ),
    async versions(kind) {
      const [rows, tricks] = await Promise.all([
        read<VersionRow>(
          `trick_versions?select=trick,version,kind,parts,rules,range:${kind},chance:${kind}_chance&${kind}=not.is.null&kind=neq.estimate`,
        ),
        read<Trick & { hidden: boolean }>("mathgen_models?select=name,code,format,units,rtl,hidden"),
      ]);
      const byName = new Map(tricks.map((trick) => [trick.name, trick]));
      const find = (name: string) => {
        const trick = byName.get(name);
        if (!trick) throw new Error(`the trick ${name} is missing`);
        return trick;
      };
      return rows.map(({ parts, rules, range: [from, to], ...row }) => ({
        ...row,
        hasPage: !find(row.trick).hidden,
        from,
        to,
        makers: parts.length
          ? parts.map(find).map((part) => ({ ...part, rules }))
          : [{ ...find(row.trick), code: rules }],
      }));
    },
    recentTests: async (subject, level, count) =>
      (await read<{ questions: Question[] }>(
        `contests?select=questions&event=eq.${subject}&level=eq.${level}&questions=not.is.null` +
          `&order=opens_at.desc&limit=${count}`,
      )).map(({ questions }) => questions),
    saveQuestions: (contest, questions) =>
      change(`contests?id=eq.${contest}&questions=is.null`, { questions }),
    questions: async (contest) =>
      (await readOne<{ questions: Question[] | null }>(`contests?select=questions&id=eq.${contest}`))
        ?.questions ?? null,
    async addEntry(entry) {
      try {
        const response = await send("tournament_entries?on_conflict=contest_id,student_id", {
          method: "POST",
          body: entry,
          prefer: "return=representation,resolution=ignore-duplicates",
        });
        return ((await response.json()) as Entry[]).at(0) ?? null;
      } catch (error) {
        // A second practice test at the same time.
        if (error instanceof RequestError && error.status === 409) return null;
        throw error;
      }
    },
    practicesOf: (student, subject) =>
      read<Entry>(
        `tournament_entries?student_id=eq.${student}&contest_id=is.null&subject=eq.${subject}` +
          "&order=started_at.desc",
      ),
    async forgetPractices(ids) {
      await send("rpc/forget_practices", { method: "POST", body: { entries: ids } });
    },
    practiceScores: (student) =>
      read<PracticeScore>(
        `practice_scores?select=subject,taken_at,score&student_id=eq.${student}&order=taken_at`,
      ),
    secretQuestions: async (now) =>
      (await read<{ questions: Question[] }>(
        `contests?select=questions&questions=not.is.null&results_at=gt.${now}`,
      )).flatMap(({ questions }) => questions),
    async saveAnswers(entry, before, work) {
      const old = encodeURIComponent(JSON.stringify(before));
      const response = await send(
        `tournament_entries?id=eq.${entry}&finished_at=is.null&answers=eq.${old}&select=id`,
        { method: "PATCH", body: work, prefer: "return=representation" },
      );
      return ((await response.json()) as unknown[]).length > 0;
    },
    finish: (entry, work, result) =>
      change(`tournament_entries?id=eq.${entry}&finished_at=is.null`, { ...work, ...result }),
    unfinished: (contest) =>
      read<Entry>(`tournament_entries?contest_id=eq.${contest}&finished_at=is.null`),
    ranked: (contest) =>
      read<RankedEntry>(
        "tournament_entries?select=score,missed,correct,grade,student:tournament_students(account_id,name,grade)" +
          `&contest_id=eq.${contest}&finished_at=not.is.null`,
      ),
    testsOf: (student) =>
      read<PastEntry>(
        `tournament_entries?select=*,contest:contests(${CONTEST})&student_id=eq.${student}&order=started_at`,
      ),
    quizzesOf: async (user) =>
      (await read<Omit<Quiz, "trick"> & { trick: { name: string } }>(
        "scores?select=created_at,problems:result->problems,answers:result->answers,trick:mathgen_models(name)" +
          `&user_id=eq.${user}&type=in.(practice_quiz,practice)&order=created_at.desc&limit=${MOST_SETS}`,
      )).map(({ trick, ...quiz }) => ({ ...quiz, trick: trick.name })),
    async methods() {
      const [tricks, shown] = await Promise.all([
        read<Trick>("mathgen_models?select=name,code,format,units,rtl"),
        read<{ name: string; title: string }>("tricks_view?select=name,title"),
      ]);
      const byName = new Map(tricks.map((trick) => [trick.name, trick]));
      const titles = new Map(shown.map(({ name, title }) => [name, title]));
      return new Map(
        tricks.map(({ name }) => [name, methodsOf(byName, name, titles.get(name))]),
      );
    },
    trickNames: async () =>
      (await read<{ name: string }>("tricks_view?select=name")).map(({ name }) => name),
    printsOf: (user) =>
      read<PrintSummary>(
        `printed_tests?select=id,subject,level,created_at,topics,shuffled,length&account_id=eq.${user}&order=created_at.desc&limit=${MOST_PRINTS}`,
      ),
    tricks: async () =>
      new Map(
        (await read<Trick & { hidden: boolean }>("mathgen_models?select=name,code,format,units,rtl,hidden"))
          .map((trick) => [trick.name, trick]),
      ),
    levelRows: (tricks) => read<LevelRow>(`${LEVEL_ROWS}&trick=in.(${tricks.join()})`),
    print: (id) => readOne<Print>(`printed_tests?select=id,account_id,subject,level,created_at,topics,shuffled,questions&id=eq.${id}`),
    recentPrints: async (user, { subject, level }, count) =>
      (await read<{ questions: Question[] }>(
        `printed_tests?select=questions&account_id=eq.${user}&subject=eq.${subject}&level=eq.${level}` +
          `&order=created_at.desc&limit=${count}`,
      )).map(({ questions }) => questions),
    printedQuestions: async (since) =>
      (await read<{ questions: Question[] }>(
        `printed_tests?select=questions&subject=neq.worksheet&created_at=gt.${since}&order=created_at.desc&limit=${MOST_PRINTED}`,
      )).flatMap(({ questions }) => questions),
    printFile: async (id, file) =>
      (await readOne<{ pdf: string }>(`printed_files?select=pdf&test_id=eq.${id}&file=eq.${file}`))?.pdf ?? null,
    addPrintFiles: (id, files) =>
      retry(async () =>
        void (await send("printed_files", {
          method: "POST",
          body: Object.entries(files).map(([file, pdf]) => ({ test_id: id, file, pdf })),
          prefer: "resolution=ignore-duplicates",
        }))
      ),
    addPrint: (print) => add<Print>("printed_tests", print),
    // The database deletes its files with it.
    forgetPrint: (id) => remove(`printed_tests?id=eq.${id}`),
    addQuiz: (quiz) => add<CustomQuiz>("custom_quizzes", quiz),
    quiz: (id) => readOne<CustomQuiz>(`custom_quizzes?select=${QUIZ}&id=eq.${id}`),
    customQuizzesOf: (user) =>
      read<QuizSummary>(
        `custom_quizzes?select=${QUIZ},created_at,entries:custom_quiz_entries(id,started_at,finished_at,correct,length)` +
          `&account_id=eq.${user}&order=created_at.desc&entries.order=started_at.desc`,
      ),
    // The database deletes what was taken of it with it.
    forgetQuiz: (id) => remove(`custom_quizzes?id=eq.${id}`),
    async addQuizEntry(entry) {
      try {
        return await add<QuizEntry>("custom_quiz_entries", entry);
      } catch (error) {
        // A second one at the same time.
        if (error instanceof RequestError && error.status === 409) return null;
        throw error;
      }
    },
    quizEntry: (id) => readOne<QuizEntry>(`${QUIZ_ENTRY}&id=eq.${id}`),
    openQuizEntry: (quiz, student) =>
      readOne<QuizEntry>(`${QUIZ_ENTRY}&quiz_id=eq.${quiz}&student_id=eq.${student}&finished_at=is.null`),
    finishedQuizzes: (student, since) =>
      read<QuizEntry>(
        `${QUIZ_ENTRY}&student_id=eq.${student}&finished_at=gt.${since}&order=finished_at.desc&limit=${MOST_QUIZ_ENTRIES}`,
      ),
    async saveQuizAnswers(entry, before, answers) {
      const old = encodeURIComponent(JSON.stringify(before));
      const response = await send(
        `custom_quiz_entries?id=eq.${entry}&finished_at=is.null&answers=eq.${old}&select=id`,
        { method: "PATCH", body: { answers }, prefer: "return=representation" },
      );
      return ((await response.json()) as unknown[]).length > 0;
    },
    finishQuiz: (entry, result) =>
      change(`custom_quiz_entries?id=eq.${entry}&finished_at=is.null`, result),
  };
};
