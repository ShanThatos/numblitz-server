// Reads and writes contests in Supabase, with the service key. handler.ts checks who may do what.

import type { Trick } from "../problems/generator.ts";
import { retry } from "../problems/retry.ts";
import type { Question, Version } from "./build.ts";
import type {
  AccessCode,
  Code,
  Contest,
  Entry,
  EntrySummary,
  News,
  PastEntry,
  Print,
  PrintSummary,
  RankedEntry,
  Store,
  Student,
} from "./handler.ts";
import type { Quiz } from "./progress.ts";

const STUDENTS = "tournament_students?select=*,access:access_codes(free_until)";

const MOST_SETS = 500;
/** Enough for the page. It must stay above the number that an account can make in a month. */
const MOST_PRINTS = 50;
/** How many printed tests a new contest keeps clear of. With more, it would run out of problems. */
const MOST_PRINTED = 10;

class RequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

interface Options {
  method?: string;
  body?: unknown;
  prefer?: string;
}

/** Without the questions, which are long and have the answers. */
const CONTEST =
  "id,title,level,minutes,opens_at,closes_at,results_at,hidden,testers,members_only";

type VersionRow = Pick<Version, "trick" | "version" | "kind"> & {
  /** The names of the tricks that make the problems. Without any, `rules` is all of the code. */
  parts: string[];
  /** Lines added to the code of each part, such as a condition that keeps only easy numbers. */
  rules: string;
  range: [number, number];
};

export const createStore = (supabaseUrl: string, serviceKey: string): Store => {
  const send = async (path: string, { method = "GET", body, prefer }: Options = {}) => {
    const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
        ...(prefer && { Prefer: prefer }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok)
      throw new RequestError(
        response.status,
        `${method} ${path.split("?")[0]}: ${response.status} ${await response.text()}`,
      );
    return response;
  };
  const read = <Row>(path: string) =>
    retry(async () => (await (await send(path)).json()) as Row[]);
  const readOne = async <Row>(path: string) => (await read<Row>(path)).at(0) ?? null;
  /** Safe to repeat, because it sets the same values again. */
  const change = (path: string, body: unknown) =>
    retry(async () => void (await send(path, { method: "PATCH", body })));

  const remove = (path: string) =>
    retry(async () => void (await send(path, { method: "DELETE" })));
  const auth = (path: string, body?: unknown, method = body ? "POST" : "GET") =>
    fetch(`${supabaseUrl}/auth/v1/${path}`, {
      method,
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5000),
    });

  return {
    async userId(request) {
      const authorization = request.headers.get("Authorization");
      if (!authorization) return null;
      const response = await retry(async () => {
        const answer = await fetch(`${supabaseUrl}/auth/v1/user`, {
          headers: { apikey: serviceKey, Authorization: authorization },
          signal: AbortSignal.timeout(5000),
        });
        if (answer.status >= 500) throw new Error(`sign-in answered ${answer.status}`);
        return answer;
      });
      if (!response.ok) return null;
      const { id } = (await response.json()) as { id?: string };
      return id ?? null;
    },
    contest: (id) => readOne<Contest>(`contests?select=${CONTEST}&id=eq.${id}`),
    contests: () => read<Contest>(`contests?select=${CONTEST}&order=opens_at.desc&limit=50`),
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
      read<Pick<Code, "sent_at">>(
        `tournament_codes?select=sent_at&email=eq.${encodeURIComponent(email)}&order=sent_at.desc`,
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
    // Nobody can pay yet.
    isMember: () => Promise.resolve(false),
    async accessCode(code) {
      const row = await readOne<Omit<AccessCode, "used"> & { students: [{ count: number }] }>(
        `access_codes?select=code,free_until,places,off,students:tournament_students(count)&code=eq.${code}`,
      );
      return row && { ...row, used: row.students[0].count };
    },
    changeStudent: (id, values) => change(`tournament_students?id=eq.${id}`, values),
    unmade: () => read<Pick<Contest, "id" | "level">>("contests?select=id,level&questions=is.null&order=opens_at"),
    async versions(level) {
      const [rows, tricks] = await Promise.all([
        read<VersionRow>(
          `trick_versions?select=trick,version,kind,parts,rules,range:${level}&${level}=not.is.null`,
        ),
        read<Trick>("mathgen_models?select=name,code,format,units,rtl"),
      ]);
      const byName = new Map(tricks.map((trick) => [trick.name, trick]));
      const find = (name: string) => {
        const trick = byName.get(name);
        if (!trick) throw new Error(`the trick ${name} is missing`);
        return trick;
      };
      return rows.map(({ parts, rules, range: [from, to], ...row }) => ({
        ...row,
        from,
        to,
        makers: parts.length
          ? parts.map(find).map((part) => ({ ...part, code: `${part.code}\n${rules}` }))
          : [{ ...find(row.trick), code: rules }],
      }));
    },
    recentTests: async (level, count) =>
      (await read<{ questions: Question[] }>(
        `contests?select=questions&level=eq.${level}&questions=not.is.null&order=opens_at.desc&limit=${count}`,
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
    practicesOf: (student) =>
      read<Entry>(
        `tournament_entries?student_id=eq.${student}&contest_id=is.null&order=started_at.desc`,
      ),
    forgetPractices: (ids) =>
      remove(`tournament_entries?contest_id=is.null&id=in.(${ids.join(",")})`),
    secretQuestions: async (now) =>
      (await read<{ questions: Question[] }>(
        `contests?select=questions&questions=not.is.null&results_at=gt.${now}`,
      )).flatMap(({ questions }) => questions),
    saveAnswers: (entry, answers) =>
      change(
        // The last condition: no answer is saved beyond these.
        `tournament_entries?id=eq.${entry}&finished_at=is.null&answers->${answers.length}=is.null`,
        { answers },
      ),
    finish: (entry, answers, result) =>
      change(`tournament_entries?id=eq.${entry}&finished_at=is.null`, { answers, ...result }),
    unfinished: (contest) =>
      read<Entry>(`tournament_entries?contest_id=eq.${contest}&finished_at=is.null`),
    ranked: (contest) =>
      read<RankedEntry>(
        "tournament_entries?select=score,missed,grade,student:tournament_students(account_id,name,grade)" +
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
    stepsCode: async () =>
      new Map(
        (await read<{ code: string; trick: { name: string } }>(
          "trick_steps?select=code,trick:mathgen_models(name)",
        )).map(({ code, trick }) => [trick.name, code]),
      ),
    trickNames: async () =>
      (await read<{ name: string }>("tricks_view?select=name")).map(({ name }) => name),
    printsOf: (user) =>
      read<PrintSummary>(
        `printed_tests?select=id,level,created_at&account_id=eq.${user}&order=created_at.desc&limit=${MOST_PRINTS}`,
      ),
    print: (id) => readOne<Print>(`printed_tests?id=eq.${id}`),
    recentPrints: async (user, level, count) =>
      (await read<{ questions: Question[] }>(
        `printed_tests?select=questions&account_id=eq.${user}&level=eq.${level}&order=created_at.desc&limit=${count}`,
      )).map(({ questions }) => questions),
    printedQuestions: async (since) =>
      (await read<{ questions: Question[] }>(
        `printed_tests?select=questions&created_at=gt.${since}&order=created_at.desc&limit=${MOST_PRINTED}`,
      )).flatMap(({ questions }) => questions),
    async addPrint(print) {
      const response = await send("printed_tests", {
        method: "POST",
        body: print,
        prefer: "return=representation",
      });
      return ((await response.json()) as Print[])[0];
    },
  };
};
