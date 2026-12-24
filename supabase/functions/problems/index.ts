// The public problem API. It returns finished problems only, never a trick's code.
//
//   GET /problems                                      is it up?
//   GET /problems/generate/model/<trick>?amount=20     a quiz

import { generateQuiz, groupOf, type Trick } from "./generator.ts";

const MAX_AMOUNT = 50;
const CACHE_MS = 60_000;

const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Cache-Control": "no-store",
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: HEADERS });

type Tricks = Map<string, Trick & { hidden: boolean }>;
let cached: { tricks: Tricks; at: number } | null = null;

const loadTricks = async (): Promise<Tricks> => {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.tricks;
  try {
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const response = await fetch(
      `${Deno.env.get("SUPABASE_URL")}/rest/v1/mathgen_models?select=name,code,format,units,rtl,hidden`,
      {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!response.ok) throw new Error(`could not read tricks: ${response.status}`);
    const rows = (await response.json()) as (Trick & { hidden: boolean })[];
    cached = { tricks: new Map(rows.map((x) => [x.name, x])), at: Date.now() };
  } catch (error) {
    if (!cached) throw error;
    console.error("using older tricks", error);
  }
  return cached.tricks;
};

/** A group is a trick made of other tricks, which may themselves be groups. */
const expand = (tricks: Tricks, name: string, seen = new Set<string>()): Trick[] => {
  const trick = tricks.get(name);
  if (!trick || seen.has(name)) return [];
  seen.add(name);
  const group = groupOf(trick.code);
  return group ? group.flatMap((x) => expand(tricks, x, seen)) : [trick];
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { headers: HEADERS });
  if (request.method !== "GET") return reply({ detail: "Method Not Allowed" }, 405);

  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/(functions\/v1\/)?problems/, "").replace(/\/$/, "");
  if (!path) return reply({ status: "ok" });

  const name = /^\/generate\/model\/(\w+)$/.exec(path)?.[1];
  if (!name) return reply({ detail: "Not Found" }, 404);

  const amount = Number(url.searchParams.get("amount") ?? 10);
  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_AMOUNT)
    return reply({ detail: `amount must be from 1 to ${MAX_AMOUNT}` }, 422);

  try {
    const tricks = await loadTricks();
    // Hidden tricks are unfinished, or parts of a group.
    if (tricks.get(name)?.hidden !== false) return reply({ detail: "Model not found" }, 404);
    const problems = generateQuiz(expand(tricks, name), amount, undefined, (error) =>
      console.warn(`${name}: skipped one attempt`, error));
    return reply({ problems });
  } catch (error) {
    console.error(name, error);
    return reply({ detail: "Internal Server Error" }, 500);
  }
});
