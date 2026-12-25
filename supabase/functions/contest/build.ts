// Puts together a test, for everyone in a contest or for one student's practice: 80 questions that
// get harder.
//
// The rules:
// - Each question comes from a version of a trick, such as its easy or its hard problems, and only
//   at a place where contests ask that kind of question.
// - A trick comes at most twice, with at least TRICK_GAP questions between, and the harder version
//   last. Tricks that feel alike, such as times 25 and times 75, aren't close together either.
// - No question comes twice, whichever way it is written, and two in a row never have one answer.
// - Nothing is multiple choice, as in real contests: "Which is larger, 1/3 or 1/4?" takes 1/3.
// - It differs from the latest tests of its level: no trick has the place it had in one of them, no
//   question comes back, and some tricks of the last test sit this one out.
// - A practice test has no question of a contest that isn't over yet.

import { type Asked, Generator, type Problem, type Trick } from "../problems/generator.ts";
import { equal } from "../problems/language.ts";
import { type RandomInt, secureRandomInt } from "../problems/random.ts";
import { makeEstimates } from "./estimate.ts";
import { makeWarmups } from "./warmup.ts";

export const TEST_LENGTH = 80;
export const TRICK_GAP = 12;
export const KIND_GAP = 2;
const MOST_USES = 2;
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

/** A question with its answer. It must not reach the browser before the test is graded. */
export interface Question extends Problem {
  /** The exact answer of an estimation question, where any close number is right. */
  exact?: number;
}

/** Some of a trick's problems, all about equally hard. */
export interface Version {
  trick: string;
  version: string;
  /** Tricks that feel alike share a kind. */
  kind: string;
  /** The first and last question it suits, counting from 1. */
  from: number;
  to: number;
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
type Earlier = Pick<Question, "name" | "question" | "choices">[];

/** What a place in the test allows, whatever comes before it. Null where it is taken. */
type Place = { suited: Version[]; recentTricks: Set<string> } | null;

const readPlaces = (versions: Version[], taken: Set<number>, recent: Earlier[]) =>
  Array.from({ length: TEST_LENGTH }, (_, i): Place => {
    const place = i + 1;
    if (taken.has(place)) return null;
    const around = recent.flatMap((test) => test.slice(Math.max(0, i - NEAR), place + NEAR));
    return {
      suited: versions.filter((x) =>
        x.from <= place && place <= x.to && !recent.some((test) => test[i]?.name === x.trick)
      ),
      recentTricks: new Set(around.map(({ name }) => name)),
    };
  });

const planOnce = (places: Place[], lastTricks: Set<string>, random: RandomInt) => {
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
    const nearTricks = near(TRICK_GAP).map(({ trick }) => trick);
    const nearKinds = near(KIND_GAP).map(({ kind }) => kind);
    const usesOf = (name: string) => uses.get(name)?.length ?? 0;
    const free = place.suited.filter((x) =>
      !nearTricks.includes(x.trick) && !nearKinds.includes(x.kind) &&
      usesOf(x.trick) < MOST_USES &&
      !uses.get(x.trick)?.some((y) => y === x || y.from >= x.from)
    );
    if (!free.length) return null;
    const rested = free.filter(({ trick }) => !resting.has(trick));
    const chanceOf = ({ trick }: Version) =>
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
) => {
  const places = readPlaces(versions, taken, recent);
  const lastTricks = new Set(recent[0]?.map(({ name }) => name));
  for (let tries = 0; tries < PLAN_TRIES; tries++) {
    const plan = planOnce(places, lastTricks, random);
    if (plan) return plan;
  }
  return null;
};

/** The same for "25 × 36" and "36 × 25", "25²" and "25 × 25", or "Which is larger" and "smaller". */
const partsOf = ({ question, choices }: Pick<Problem, "question" | "choices">) =>
  [question, ...(choices ?? [])]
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

/** Null if a version has run out of problems that are new, and then `spent` gets that version. */
const buildOnce = (
  versions: Version[],
  level: Level,
  recent: Earlier[],
  /** The parts of the questions that mustn't come back. */
  old: Set<string>,
  spent: Set<Version>,
  random: RandomInt,
): Question[] | null => {
  const made = new Map([...makeWarmups(level, random), ...makeEstimates(random)]);
  const taken = new Set(made.keys());
  const unspent = versions.filter((x) => !spent.has(x));
  const plan = planTest(unspent, taken, recent, random);
  if (!plan) {
    if (!spent.size) throw new Error("no plan fits these versions");
    // With other luck, the spent ones may still have a problem.
    spent.clear();
    return null;
  }
  const questions: Question[] = [];
  const keys: Asked["key"][] = [];
  if ([...made.values()].some((x) => old.has(partsOf(x)))) return null;
  // Also with the ones that come later.
  const parts = new Set([...old, ...[...made.values()].map(partsOf)]);

  const make = (version: Version): Question | null => {
    const generators = version.makers.map((maker) => new Generator(maker, random));
    for (let tries = 0; tries < QUESTION_TRIES; tries++) {
      const { problem: made, key } = pick(generators, random).generate();
      const problem = withoutChoices(made);
      if (!problem) continue;
      if (parts.has(partsOf(problem)) || key && keys.some((x) => x && equal(x, key))) continue;
      if (questions.at(-1)?.answer === problem.answer) continue;
      parts.add(partsOf(problem));
      keys.push(key);
      // Only the trick has a page, so its parts go by its name.
      return { ...problem, name: version.trick };
    }
    spent.add(version);
    return null;
  };

  for (const [i, version] of plan.entries()) {
    const question = version ? make(version) : made.get(i + 1)!;
    // The warm-ups and estimates are made first, so they can still match their neighbors.
    const isSame = questions.at(-1)?.answer === question?.answer;
    if (!question || isSame) return null;
    questions.push(question);
  }
  return questions;
};

/**
 * `recent` has the latest tests of this level, newest first. The questions in `secret` aren't asked
 * either, but don't change anything else.
 */
export const buildTest = (
  versions: Version[],
  level: Level,
  recent: Earlier[] = [],
  secret: Earlier = [],
  random: RandomInt = secureRandomInt,
): Question[] => {
  const old = new Set([...recent.flat(), ...secret].map(partsOf));
  const spent = new Set<Version>();
  for (let tries = 0; tries < TEST_TRIES; tries++) {
    const test = buildOnce(versions, level, recent, old, spent, random);
    if (test) return test;
  }
  throw new Error("these versions have too few problems for a new test");
};
