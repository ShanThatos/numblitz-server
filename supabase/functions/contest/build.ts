// Puts together the one test that everyone in a contest takes: 80 questions that get harder.
//
// The rules:
// - Each question comes from a version of a trick, such as its easy or its hard problems, and only
//   at a place where contests ask that kind of question.
// - A trick comes at most twice, with at least TRICK_GAP questions between, and the harder version
//   last. Tricks that feel alike, such as times 25 and times 75, aren't close together either.
// - No question comes twice, whichever way it is written, and two in a row never have one answer.
// - It differs from the latest tests of its level: no trick has the place it had in one of them, no
//   question comes back, and some tricks of the last test sit this one out.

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
const TEST_TRIES = 20;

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

const planOnce = (
  versions: Version[],
  taken: Set<number>,
  recent: Earlier[],
  random: RandomInt,
) => {
  const plan: (Version | null)[] = [];
  const lastTricks = new Set(recent[0]?.map(({ name }) => name));
  const resting = new Set([...lastTricks].filter(() => random(RESTING) === 0));
  for (let place = 1; place <= TEST_LENGTH; place++) {
    if (taken.has(place)) {
      plan.push(null);
      continue;
    }
    const near = (gap: number) => plan.slice(-gap).filter((x) => x !== null);
    const nearTricks = near(TRICK_GAP).map(({ trick }) => trick);
    const nearKinds = near(KIND_GAP).map(({ kind }) => kind);
    const usesOf = (name: string) => plan.filter((x) => x?.trick === name).length;
    const free = versions.filter((x) =>
      x.from <= place && place <= x.to &&
      !nearTricks.includes(x.trick) && !nearKinds.includes(x.kind) &&
      usesOf(x.trick) < MOST_USES &&
      !recent.some((test) => test[place - 1]?.name === x.trick) &&
      !plan.some((y) => y?.trick === x.trick && (y === x || y.from >= x.from))
    );
    if (!free.length) return null;
    const rested = free.filter(({ trick }) => !resting.has(trick));
    const around = recent.flatMap((test) => test.slice(Math.max(0, place - 1 - NEAR), place + NEAR));
    const chanceOf = ({ trick }: Version) =>
      (usesOf(trick) ? 1 : NEW_HERE) *
      (lastTricks.has(trick) ? 1 : NOT_IN_LAST) *
      (around.some(({ name }) => name === trick) ? 1 : NOT_NEAR);
    plan.push(pickByChance(rested.length ? rested : free, chanceOf, random));
  }
  return plan;
};

/** Picks the version for each question, or null at the places that are taken. */
export const planTest = (
  versions: Version[],
  taken: Set<number>,
  recent: Earlier[] = [],
  random: RandomInt = secureRandomInt,
) => {
  for (let tries = 0; tries < PLAN_TRIES; tries++) {
    const plan = planOnce(versions, taken, recent, random);
    if (plan) return plan;
  }
  throw new Error("no plan fits these versions");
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

/** Null if a trick has run out of problems that are new. */
const buildOnce = (
  versions: Version[],
  level: Level,
  recent: Earlier[],
  random: RandomInt,
): Question[] | null => {
  const made = new Map([...makeWarmups(level, random), ...makeEstimates(random)]);
  const plan = planTest(versions, new Set(made.keys()), recent, random);
  const questions: Question[] = [];
  const keys: Asked["key"][] = [];
  const old = new Set(recent.flat().map(partsOf));
  if ([...made.values()].some((x) => old.has(partsOf(x)))) return null;
  // Also with the ones that come later.
  const parts = new Set([...old, ...[...made.values()].map(partsOf)]);

  const make = (version: Version): Question | null => {
    const generators = version.makers.map((maker) => new Generator(maker, random));
    for (let tries = 0; tries < QUESTION_TRIES; tries++) {
      const { problem, key } = pick(generators, random).generate();
      if (parts.has(partsOf(problem)) || key && keys.some((x) => x && equal(x, key))) continue;
      if (!problem.choices && questions.at(-1)?.answer === problem.answer) continue;
      parts.add(partsOf(problem));
      keys.push(key);
      // Only the trick has a page, so its parts go by its name.
      return { ...problem, name: version.trick };
    }
    return null;
  };

  for (const [i, version] of plan.entries()) {
    const question = version ? make(version) : made.get(i + 1)!;
    // The warm-ups and estimates are made first, so they can still match their neighbors.
    const isSame = !question?.choices && questions.at(-1)?.answer === question?.answer;
    if (!question || isSame) return null;
    questions.push(question);
  }
  return questions;
};

/** `recent` has the latest tests of this level, newest first. */
export const buildTest = (
  versions: Version[],
  level: Level,
  recent: Earlier[] = [],
  random: RandomInt = secureRandomInt,
): Question[] => {
  for (let tries = 0; tries < TEST_TRIES; tries++) {
    const test = buildOnce(versions, level, recent, random);
    if (test) return test;
  }
  throw new Error("these versions have too few problems for a new test");
};
