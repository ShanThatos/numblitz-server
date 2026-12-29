// The public problem API. It returns finished problems only, never a trick's code.
//
//   GET /problems                                      is it up?
//   GET /problems/generate/model/<trick>?amount=20     a quiz. `&figures=1` says that the app can show
//                                                      drawings: see FIGURES in figure.ts. The website
//                                                      gets some topics only for members (402).
//                                                      `&level=elementary` has only what elementary
//                                                      tests could ask: see level.ts
//   GET /problems/search?text=32x25                    the tricks that work on a problem
//   POST /problems/steps { trick, problems }           how to work out problems, step by step. Only
//                                                      for someone who has their answers already

import { makeEstimateQuiz } from "../contest/estimate.ts";
import type { Membership } from "../contest/handler.ts";
import { solveQuizEstimate } from "../contest/plain.ts";
import { createRest } from "../contest/rest.ts";
import { FIGURES } from "./figure.ts";
import { generateQuiz, hasFigure, type Made, type Trick } from "./generator.ts";
import { LEVEL_ROWS, type LevelRow, makersOf } from "./level.ts";
import { isLockedFor } from "./lock.ts";
import { secureRandomInt } from "./random.ts";
import { retry } from "./retry.ts";
import { search, type SearchableTrick, type SearchRule } from "./search.ts";
import { methodsOf, sendSolutions, type Solved, trySolve } from "./steps.ts";

const MAX_AMOUNT = 50;
const MAX_TEXT = 1000;
const CACHE_MS = 60_000;

const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Cache-Control": "no-store",
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: HEADERS });

/** Reads a table, and keeps what it read for a minute, or longer when the database is down. */
const cachedRows = <Row, Result>(query: string, convert: (rows: Row[]) => Result) => {
  let cached: { result: Result; at: number } | null = null;
  return async (): Promise<Result> => {
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.result;
    try {
      const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
      const read = async () => {
        const response = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/${query}`, {
          headers: { apikey: key, Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) throw new Error(`could not read tricks: ${response.status}`);
        return (await response.json()) as Row[];
      };
      // With older tricks at hand, use those rather than keep people waiting.
      cached = { result: convert(await (cached ? read() : retry(read))), at: Date.now() };
    } catch (error) {
      if (!cached) throw error;
      console.error("using older tricks", error);
    }
    return cached.result;
  };
};

type Tricks = Map<string, Trick & { hidden: boolean }>;
const loadTricks = cachedRows(
  "mathgen_models?select=name,code,format,units,rtl,hidden",
  (rows: (Trick & { hidden: boolean })[]): Tricks => new Map(rows.map((x) => [x.name, x])),
);

/** The pages about estimating ask what the tests ask, and have no code. */
const isEstimate = ({ format }: Trick) => format === "estimate";

const loadSearchRules = cachedRows(
  "trick_search?select=rules,trick:mathgen_models!inner(name)&trick.hidden=is.false&order=model_id",
  (rows: { rules: SearchRule[]; trick: { name: string } }[]): SearchableTrick[] =>
    rows.map(({ rules, trick }) => ({ name: trick.name, rules })),
);

const loadTitles = cachedRows(
  "tricks_view?select=name,title",
  (rows: { name: string; title: string }[]) => new Map(rows.map((x) => [x.name, x.title])),
);

const levelRowsOf = new Map<string, () => Promise<LevelRow[]>>();
/** How hard a topic's problems are. Without it a quiz has them all, because quizzes matter more. */
const loadLevelRows = (name: string) => {
  const load = levelRowsOf.get(name) ??
    cachedRows(`${LEVEL_ROWS}&trick=eq.${name}`, (rows: LevelRow[]) => rows);
  levelRowsOf.set(name, load);
  return load().catch((error) => {
    console.error(`${name}: can't read what is for elementary school`, error);
    return [];
  });
};

/** The topics whose practice and quizzes are for members. None while the lock is off. */
const loadLocked = cachedRows(
  "tricks_view?select=name&for_members=is.true",
  (rows: { name: string }[]) => new Set(rows.map(({ name }) => name)),
);
/** Without the list everything is open, because quizzes matter more than the lock. */
const lockedTopics = () =>
  loadLocked().catch((error) => {
    console.error("can't read which topics are for members", error);
    return new Set<string>();
  });

const isMember = async (request: Request) => {
  const { userId, send } = createRest(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  );
  const account = await userId(request);
  if (!account) return false;
  const response = await retry(() => send("rpc/membership_of", { method: "POST", body: { account } }));
  const [membership] = (await response.json()) as Membership[];
  return !!(membership?.free_until || membership?.paid_until);
};

const loadWays = cachedRows(
  "trick_steps?select=code,trick:mathgen_models!inner(name)&trick.hidden=is.false",
  (rows: { code: string; trick: { name: string } }[]) =>
    new Map(rows.map(({ code, trick }) => [trick.name, code])),
);

const isMade = (x: unknown): x is Made => {
  const { by, numbers } = (x ?? {}) as Record<string, unknown>;
  return typeof by === "string" && typeof numbers === "object" && numbers !== null &&
    JSON.stringify(numbers).length <= MAX_TEXT;
};

/**
 * Only what stands on the screen: nobody can hand us numbers that aren't in the problem. Those of a
 * drawing aren't in its text, so only such a problem comes with its numbers.
 */
const onlyShown = ({ question, units, answer, choices, made }: Solved, tricks: Tricks): Solved => {
  const maker = isMade(made) ? tricks.get(made.by) : undefined;
  return { question, units, answer, choices, ...(maker && hasFigure(maker) && { made }) };
};

const isSolved = (x: unknown): x is Solved => {
  if (typeof x !== "object" || x === null) return false;
  const { question, units, answer, choices } = x as Record<string, unknown>;
  const others = choices ?? [];
  return Array.isArray(others) && others.length <= 5 && [question, units, answer, ...others]
    .every((text) => typeof text === "string" && text.length <= MAX_TEXT);
};

/** `null` for each problem that has no steps. */
const steps = async (request: Request) => {
  const body = await request.json().catch(() => null) as { trick?: unknown; problems?: unknown } | null;
  const { trick, problems } = body ?? {};
  const isFine = typeof trick === "string" && Array.isArray(problems) &&
    problems.length <= MAX_AMOUNT && problems.every(isSolved);
  if (!isFine) return reply({ detail: "The problems can't be read" }, 422);
  try {
    const [tricks, ways, titles] = await Promise.all([
      loadTricks(),
      loadWays(),
      loadTitles(),
    ]);
    // Hidden tricks are unfinished, or parts of a group.
    const shown = tricks.get(trick);
    const isShown = shown?.hidden === false;
    if (isShown && isEstimate(shown)) {
      const title = titles.get(trick);
      return reply(sendSolutions(problems.map((problem) => solveQuizEstimate(problem, title))));
    }
    const methods = isShown
      ? methodsOf(tricks, ways.get(trick), trick, titles.get(trick))
      : undefined;
    return reply(sendSolutions(problems.map((problem) => trySolve(methods, onlyShown(problem, tricks)))));
  } catch (error) {
    console.error("steps", error);
    return reply({ detail: "Internal Server Error" }, 500);
  }
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { headers: HEADERS });
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/(functions\/v1\/)?problems/, "").replace(/\/$/, "");
  if (request.method === "POST" && path === "/steps") return steps(request);
  if (request.method !== "GET") return reply({ detail: "Method Not Allowed" }, 405);

  if (!path) return reply({ status: "ok" });

  if (path === "/search") {
    try {
      const text = url.searchParams.get("text") ?? "";
      return reply(search(text, await loadSearchRules(), (name, error) =>
        console.error(`${name}: a search rule failed`, error)));
    } catch (error) {
      console.error("search", error);
      return reply({ detail: "Internal Server Error" }, 500);
    }
  }

  const name = /^\/generate\/model\/(\w+)$/.exec(path)?.[1];
  if (!name) return reply({ detail: "Not Found" }, 404);

  const amount = Number(url.searchParams.get("amount") ?? 10);
  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_AMOUNT)
    return reply({ detail: `amount must be from 1 to ${MAX_AMOUNT}` }, 422);

  try {
    const tricks = await loadTricks();
    // Hidden tricks are unfinished, or parts of a group.
    const trick = tricks.get(name);
    if (trick?.hidden !== false) return reply({ detail: "Model not found" }, 404);
    if (await isLockedFor(request, name, lockedTopics, isMember))
      return reply({ detail: "Practice and quizzes on this topic are for members" }, 402);
    const isElementary = url.searchParams.get("level") === "elementary";
    if (isEstimate(trick))
      return reply({ problems: makeEstimateQuiz(name, amount, secureRandomInt, isElementary) });
    const canDraw = Number(url.searchParams.get("figures")) >= FIGURES;
    const makers = makersOf(tricks, name, canDraw, isElementary ? await loadLevelRows(name) : []);
    const problems = generateQuiz(makers, amount, undefined, (error) =>
      console.warn(`${name}: skipped one attempt`, error));
    return reply({ problems });
  } catch (error) {
    console.error(name, error);
    return reply({ detail: "Internal Server Error" }, 500);
  }
});
