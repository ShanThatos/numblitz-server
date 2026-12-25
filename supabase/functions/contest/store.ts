// Reads and writes contests in Supabase, with the service key. handler.ts checks who may do what.

import type { Trick } from "../problems/generator.ts";
import { retry } from "../problems/retry.ts";
import type { Question, Version } from "./build.ts";
import type { Contest, Entry, EntrySummary, RankedEntry, Store, Student } from "./handler.ts";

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
      throw new Error(`${method} ${path.split("?")[0]}: ${response.status} ${await response.text()}`);
    return response;
  };
  const read = <Row>(path: string) =>
    retry(async () => (await (await send(path)).json()) as Row[]);
  const readOne = async <Row>(path: string) => (await read<Row>(path)).at(0) ?? null;
  /** Safe to repeat, because it sets the same values again. */
  const change = (path: string, body: unknown) =>
    retry(async () => void (await send(path, { method: "PATCH", body })));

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
    studentOf: (user) => readOne<Student>(`tournament_students?account_id=eq.${user}`),
    studentWith: (token) => readOne<Student>(`tournament_students?token=eq.${token}`),
    async signUp(student) {
      const changed = await send(
        `tournament_students?account_id=eq.${student.account_id}&agreed_at=is.null`,
        // A new token, so that an email to a mistyped address stops working.
        {
          method: "PATCH",
          body: {
            ...student,
            token: crypto.randomUUID(),
            asked_at: null,
            signed_up_at: new Date().toISOString(),
          },
          prefer: "return=representation",
        },
      );
      const [old] = (await changed.json()) as Student[];
      if (old) return old;
      const added = await send("tournament_students?on_conflict=account_id", {
        method: "POST",
        body: student,
        prefer: "return=representation,resolution=ignore-duplicates",
      });
      return ((await added.json()) as Student[]).at(0) ?? null;
    },
    asked: (student, asks, asked_at) => change(`tournament_students?id=eq.${student}`, { asks, asked_at }),
    agree: (student, agreed_at, confirm_mail) =>
      change(`tournament_students?id=eq.${student}&agreed_at=is.null`, { agreed_at, confirm_mail }),
    forget: (student) =>
      retry(async () => void (await send(`tournament_students?id=eq.${student}`, { method: "DELETE" }))),
    forgetUnanswered: (before) =>
      retry(async () =>
        void (await send(
          "tournament_students?agreed_at=is.null" +
            `&or=(asked_at.lt.${before},and(asked_at.is.null,signed_up_at.lt.${before}))`,
          { method: "DELETE" },
        ))
      ),
    entriesOf: (student) =>
      read<EntrySummary>(
        `tournament_entries?select=id,contest_id,student_id,finished_at,score&student_id=eq.${student}`,
      ),
    student: (id) => readOne<Student>(`tournament_students?id=eq.${id}`),
    entry: (id) => readOne<Entry>(`tournament_entries?id=eq.${id}`),
    entryOf: (contest, student) =>
      readOne<Entry>(`tournament_entries?contest_id=eq.${contest}&student_id=eq.${student}`),
    // Nobody can become a member yet.
    isMember: () => Promise.resolve(false),
    unmade: () => read<Pick<Contest, "id" | "level">>("contests?select=id,level&questions=is.null"),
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
    saveQuestions: (contest, questions) =>
      change(`contests?id=eq.${contest}&questions=is.null`, { questions }),
    questions: async (contest) =>
      (await readOne<{ questions: Question[] | null }>(`contests?select=questions&id=eq.${contest}`))
        ?.questions ?? null,
    async addEntry(entry) {
      const response = await send("tournament_entries?on_conflict=contest_id,student_id", {
        method: "POST",
        body: entry,
        prefer: "return=representation,resolution=ignore-duplicates",
      });
      return ((await response.json()) as Entry[]).at(0) ?? null;
    },
    saveAnswers: (entry, answers) =>
      change(`tournament_entries?id=eq.${entry}&finished_at=is.null`, { answers }),
    finish: (entry, answers, result) =>
      change(`tournament_entries?id=eq.${entry}&finished_at=is.null`, { answers, ...result }),
    unfinished: (contest) =>
      read<Entry>(`tournament_entries?contest_id=eq.${contest}&finished_at=is.null`),
    ranked: (contest) =>
      read<RankedEntry>(
        "tournament_entries?select=score,missed,student:tournament_students(account_id,name,grade)" +
          `&contest_id=eq.${contest}&finished_at=not.is.null`,
      ),
  };
};
