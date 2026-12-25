// Reads and writes contests in Supabase, with the service key. handler.ts checks who may do what.

import { groupOf, type Trick } from "../problems/generator.ts";
import { retry } from "../problems/retry.ts";
import type { Contest, Entry, EntrySummary, RankedEntry, Store, Student } from "./handler.ts";

interface Options {
  method?: string;
  body?: unknown;
  prefer?: string;
}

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
    contest: (id) => readOne<Contest>(`contests?id=eq.${id}`),
    contests: () => read<Contest>("contests?order=opens_at.desc&limit=50"),
    studentsOf: (user) => read<Student>(`students?parent_id=eq.${user}&order=created_at`),
    entriesOf: (students) =>
      read<EntrySummary>(
        "contest_entries?select=id,contest_id,student_id,finished_at,score" +
          `&student_id=in.(${students.join()})`,
      ),
    student: (id) => readOne<Student>(`students?id=eq.${id}`),
    entry: (id) => readOne<Entry>(`contest_entries?id=eq.${id}`),
    entryOf: (contest, student) =>
      readOne<Entry>(`contest_entries?contest_id=eq.${contest}&student_id=eq.${student}`),
    // Nobody can become a member yet.
    isMember: () => Promise.resolve(false),
    async tricks(names) {
      const rows = await read<Trick>("mathgen_models?select=name,code,format,units,rtl");
      const byName = new Map(rows.map((trick) => [trick.name, trick]));
      const expand = (name: string, seen: string[] = []): Trick[] => {
        const trick = byName.get(name);
        if (!trick || seen.includes(name)) return [];
        const parts = groupOf(trick.code);
        return parts ? parts.flatMap((part) => expand(part, [...seen, name])) : [trick];
      };
      return new Map(names.map((name) => [name, expand(name)]));
    },
    async addEntry(entry) {
      const response = await send("contest_entries?on_conflict=contest_id,student_id", {
        method: "POST",
        body: entry,
        prefer: "return=representation,resolution=ignore-duplicates",
      });
      return ((await response.json()) as Entry[]).at(0) ?? null;
    },
    saveAnswers: (entry, answers) =>
      change(`contest_entries?id=eq.${entry}&finished_at=is.null`, { answers }),
    finish: (entry, answers, result) =>
      change(`contest_entries?id=eq.${entry}&finished_at=is.null`, { answers, ...result }),
    unfinished: (contest) =>
      read<Entry>(`contest_entries?contest_id=eq.${contest}&finished_at=is.null`),
    ranked: (contest) =>
      read<RankedEntry>(
        "contest_entries?select=student_id,score,missed,student:students(parent_id,nickname,grade)" +
          `&contest_id=eq.${contest}&finished_at=not.is.null`,
      ),
  };
};
