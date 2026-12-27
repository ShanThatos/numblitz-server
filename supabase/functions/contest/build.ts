// Puts together a test, for everyone in a contest or for one student's practice: 80 questions that
// get harder. A general math test has 50.
//
// The rules:
// - Each question comes from a version of a trick, such as its easy or its hard problems, and only
//   at a place where contests ask that kind of question.
// - Real tests ask some things more often than others, such as percents. So each version has its own
//   chance, which was fitted to them.
// - A trick comes at most MOST_USES times, each time in a harder version, and with at least TRICK_GAP
//   questions between (MATH_TRICK_GAP in general math, which has fewer questions). Tricks that feel
//   alike, such as times 25 and times 75, aren't close together either.
// - No question comes twice, whichever way it is written, and two in a row never have one answer.
// - In number sense nothing is multiple choice, as in real contests: "Which is larger, 1/3 or 1/4?"
//   takes 1/3. In general math every question has five choices, which choices.ts makes.
// - It differs from the latest tests of its level: no trick has the place it had in one of them, no
//   question comes back, and some tricks of the last test sit this one out.
// - A practice test has no question of a contest that isn't over yet.

import { type Asked, Generator, type Made, type Problem, type Trick } from "../problems/generator.ts";
import { equal } from "../problems/language.ts";
import { type RandomInt, secureRandomInt } from "../problems/random.ts";
import type { Methods } from "../problems/steps.ts";
import { withChoices } from "./choices.ts";
import { makeEstimates } from "./estimate.ts";
import { makeFractions } from "./fractions.ts";
import { solutionsFor } from "./plain.ts";
import { makeWarmups } from "./warmup.ts";

export const TEST_LENGTH = 80;
export const MATH_LENGTH = 50;
export const TRICK_GAP = 12;
export const MATH_TRICK_GAP = 6;
export const KIND_GAP = 2;
/** How long a test is, and how far apart it keeps the questions of one trick. */
interface Shape {
  length: number;
  trickGap: number;
  /** How often one trick can come. */
  mostUses: number;
}
/** Wide tricks, such as Solving for x, come more than twice in many real tests. */
export const MOST_USES = 4;
const NUMBER_SENSE: Shape = { length: TEST_LENGTH, trickGap: TRICK_GAP, mostUses: MOST_USES };
export const MATH: Shape = { length: MATH_LENGTH, trickGap: MATH_TRICK_GAP, mostUses: MOST_USES };
/** Of a version that has no chance of its own. */
const USUAL_CHANCE = 100;
/** How many of the latest tests a new one must differ from. */
export const RECENT_TESTS = 4;
/** How much likelier a trick is when this test, or the last one, hasn't used it. */
const NEW_HERE = 4;
const NOT_IN_LAST = 3;
/** One in this many of the tricks of the last test sits the next one out, where others fit. */
const RESTING = 4;
/** How much likelier it is when no recent test had it within NEAR places from here. */
const NOT_NEAR = 8;
const NEAR = 5;
const PLAN_TRIES = 500;
const QUESTION_TRIES = 200;
const TEST_TRIES = 60;

export type Level = "elementary" | "middle";
/** What a test asks: number sense for one of the levels, or general math for middle or elementary school. */
export type TestKind = Level | "math" | "elementary_math";
export const isNumberSense = (kind: TestKind): kind is Level => kind === "elementary" || kind === "middle";

/** A question with its answer. It must not reach the browser before the test is graded. */
export interface Question extends Problem {
  /** The exact answer of an estimation question, where any close number is right. */
  exact?: number;
  /** The answer itself, where the choices were made for a test and `answer` is only a letter. */
  written?: string;
  /** The numbers it was made from, for its steps. Only the server needs them. */
  made?: Made;
}

/** Some questions have no trick to learn, so they go by this name. Only `made` says what made them. */
const NO_TRICK = "warmup";
const trickOf = ({ name, made }: Pick<Question, "name" | "made">) => name === NO_TRICK && made ? made.by : name;

/** The question as anyone may see it once the answers are out. */
export const withoutNumbers = ({ made: _, ...question }: Question): Question => question;

/** Some of a trick's problems, all about equally hard. */
export interface Version {
  trick: string;
  /** Without a page, a test asks it but there is no trick to link to. */
  hasPage?: boolean;
  version: string;
  /** Tricks that feel alike share a kind. */
  kind: string;
  /** The first and last question it suits, counting from 1. */
  from: number;
  to: number;
  /** How often tests ask it where it suits, compared with the others. */
  chance?: number | null;
  /** What makes the problems. */
  makers: Trick[];
}

const pick = <T>(items: T[], random: RandomInt) => items[random(items.length)];

const pickByChance = <T>(items: T[], chanceOf: (item: T) => number, random: RandomInt) => {
  const chances = items.map(chanceOf);
  let left = random(chances.reduce((sum, chance) => sum + chance, 0));
  return items[chances.findIndex((chance) => (left -= chance) < 0)];
};

/** What a new test needs to know about an earlier one. */
type Earlier = Pick<Question, "name" | "question" | "choices" | "written" | "made">[];

/** What a place in the test allows, whatever comes before it. Null where it is taken. */
type Place = { suited: Version[]; recentTricks: Set<string> } | null;

const readPlaces = (versions: Version[], taken: Set<number>, recent: Earlier[], length: number) =>
  Array.from({ length }, (_, i): Place => {
    const place = i + 1;
    if (taken.has(place)) return null;
    const around = recent.flatMap((test) => test.slice(Math.max(0, i - NEAR), place + NEAR));
    return {
      suited: versions.filter((x) =>
        x.from <= place && place <= x.to && !recent.some((test) => test[i] && trickOf(test[i]) === x.trick)
      ),
      recentTricks: new Set(around.map(trickOf)),
    };
  });

const planOnce = (
  places: Place[],
  { trickGap, mostUses }: Shape,
  lastTricks: Set<string>,
  random: RandomInt,
) => {
  const plan: (Version | null)[] = [];
  /** The versions that are planned so far, by their tricks. */
  const uses = new Map<string, Version[]>();
  const resting = new Set([...lastTricks].filter(() => random(RESTING) === 0));
  for (const place of places) {
    if (!place) {
      plan.push(null);
      continue;
    }
    const near = (gap: number) => plan.slice(-gap).filter((x) => x !== null);
    const nearTricks = near(trickGap).map(({ trick }) => trick);
    const nearKinds = near(KIND_GAP).map(({ kind }) => kind);
    const usesOf = (name: string) => uses.get(name)?.length ?? 0;
    const free = place.suited.filter((x) =>
      !nearTricks.includes(x.trick) && !nearKinds.includes(x.kind) &&
      usesOf(x.trick) < mostUses &&
      !uses.get(x.trick)?.some((y) => y === x || y.from >= x.from)
    );
    if (!free.length) return null;
    const rested = free.filter(({ trick }) => !resting.has(trick));
    const chanceOf = ({ trick, chance }: Version) =>
      (chance ?? USUAL_CHANCE) *
      (usesOf(trick) ? 1 : NEW_HERE) *
      (lastTricks.has(trick) ? 1 : NOT_IN_LAST) *
      (place.recentTricks.has(trick) ? 1 : NOT_NEAR);
    const version = pickByChance(rested.length ? rested : free, chanceOf, random);
    plan.push(version);
    uses.set(version.trick, [...(uses.get(version.trick) ?? []), version]);
  }
  return plan;
};

/** Picks the version for each question, or null at the places that are taken. Null if nothing fits. */
export const planTest = (
  versions: Version[],
  taken: Set<number>,
  recent: Earlier[] = [],
  random: RandomInt = secureRandomInt,
  shape: Shape = NUMBER_SENSE,
) => {
  const places = readPlaces(versions, taken, recent, shape.length);
  const lastTricks = new Set(recent[0]?.map(trickOf));
  for (let tries = 0; tries < PLAN_TRIES; tries++) {
    const plan = planOnce(places, shape, lastTricks, random);
    if (plan) return plan;
  }
  return null;
};

/** The same for "25 × 36" and "36 × 25", "25²" and "25 × 25", or "Which is larger" and "smaller". */
const partsOf = ({ question, choices, written }: Pick<Question, "question" | "choices" | "written">) =>
  // Choices that were made for a test aren't part of the problem.
  [question, ...(written ? [] : choices ?? [])]
    .join(" ")
    .replace(/\^\{(\d+)\}/g, "^$1")
    .replace(/(\d+)\^2(?!\d)/g, "$1 \\times $1")
    .replace(/smaller/g, "larger")
    .replace(/GCF/g, "GCD")
    .match(/[\d.]+|\\?[a-z]+|[^\s$]/gi)!
    .sort()
    .join(" ");

const LETTERS = "ABCDEFG";

/** The same question with an answer to write, or null if it makes no sense without its choices. */
export const withoutChoices = (problem: Problem): Problem | null => {
  const { question, choices, answer } = problem;
  if (!choices) return problem;
  const right = choices[LETTERS.indexOf(answer)];
  if (!/^\$\\frac\{\d+\}\{\d+\}\$$/.test(right) || !choices.every((x) => question.includes(x)))
    return null;
  return {
    ...problem,
    choices: null,
    answer: right,
    format: "fraction",
    units: "(fraction)",
    any_form: false,
  };
};

const writtenAnswer = ({ answer, written }: Question) => written ?? answer;

/** Null if a version has run out of problems that are new, and then `spent` gets that version. */
const buildOnce = (
  versions: Version[],
  kind: TestKind,
  recent: Earlier[],
  /** The parts of the questions that mustn't come back. */
  old: Set<string>,
  spent: Set<Version>,
  random: RandomInt,
  steps: Map<string, Methods>,
): Question[] | null => {
  const isMath = !isNumberSense(kind);
  const made = new Map([
    ...makeWarmups(kind, random),
    ...(isNumberSense(kind) ? [...makeEstimates(kind, random), ...makeFractions(kind, random)] : []),
  ]);
  const taken = new Set(made.keys());
  const unspent = versions.filter((x) => !spent.has(x));
  const plan = planTest(unspent, taken, recent, random, isMath ? MATH : NUMBER_SENSE);
  if (!plan) {
    if (!spent.size) throw new Error("no plan fits these versions");
    // With other luck, the spent ones may still have a problem.
    spent.clear();
    return null;
  }
  const questions: Question[] = [];
  const keys: Asked["key"][] = [];
  // With the ones that come later in the test.
  const parts = new Set(old);
  for (const question of made.values()) {
    const written = partsOf(question);
    if (parts.has(written)) return null;
    parts.add(written);
  }

  /** How the test asks a problem. Null if it can't. */
  const ask = (problem: Question): Question | null => {
    if (!isMath) return problem;
    const [solution] = solutionsFor(steps, problem, "choices") ?? [];
    const asked = withChoices(problem, solution?.steps ?? null, random);
    return asked && !problem.choices ? { ...asked, written: problem.answer } : asked;
  };

  const make = (version: Version): Question | null => {
    const generators = version.makers.map((maker) => new Generator(maker, random));
    for (let tries = 0; tries < QUESTION_TRIES; tries++) {
      const { problem: asked, key, made } = pick(generators, random).generate();
      const problem = isMath ? asked : withoutChoices(asked);
      if (!problem) continue;
      if (parts.has(partsOf(problem)) || key && keys.some((x) => x && equal(x, key))) continue;
      const before = questions.at(-1);
      // Two letters in a row can be the same.
      if (before && !problem.choices && writtenAnswer(before) === problem.answer) continue;
      // Only the trick has a page, so its parts go by its name.
      const question = ask({
        ...problem,
        name: version.hasPage === false ? NO_TRICK : version.trick,
        ...(made && { made }),
      });
      if (!question) continue;
      parts.add(partsOf(problem));
      keys.push(key);
      return question;
    }
    spent.add(version);
    return null;
  };

  for (const [i, version] of plan.entries()) {
    const question = version ? make(version) : ask(made.get(i + 1)!);
    if (!question) return null;
    // The warm-ups and estimates are made first, so they can still match their neighbors.
    const before = questions.at(-1);
    if (!version && before && writtenAnswer(before) === writtenAnswer(question)) return null;
    questions.push(question);
  }
  return questions;
};

/**
 * `recent` has the latest tests of this level, newest first. The questions in `secret` aren't asked
 * either, but don't change anything else. `steps` has the ways to work out each trick's problems,
 * which only general math needs, for its choices.
 */
export const buildTest = (
  versions: Version[],
  kind: TestKind,
  recent: Earlier[] = [],
  secret: Earlier = [],
  random: RandomInt = secureRandomInt,
  steps: Map<string, Methods> = new Map(),
): Question[] => {
  const old = new Set([...recent.flat(), ...secret].map(partsOf));
  const spent = new Set<Version>();
  for (let tries = 0; tries < TEST_TRIES; tries++) {
    const test = buildOnce(versions, kind, recent, old, spent, random, steps);
    if (test) return test;
  }
  throw new Error("these versions have too few problems for a new test");
};
