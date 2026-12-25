// Puts together the one test that everyone in a contest takes: 80 questions that get harder.
//
// The rules:
// - Each question comes from a version of a trick, such as its easy or its hard problems, and only
//   at a place where contests ask that kind of question.
// - A trick comes at most twice, with at least TRICK_GAP questions between, and the harder version
//   last. Tricks that feel alike, such as times 25 and times 75, aren't close together either.
// - No question comes twice, whichever way it is written, and two in a row never have one answer.

import { type Asked, Generator, type Problem, type Trick } from "../problems/generator.ts";
import { equal } from "../problems/language.ts";
import { type RandomInt, secureRandomInt } from "../problems/random.ts";
import { makeEstimates } from "./estimate.ts";
import { makeWarmups } from "./warmup.ts";

export const TEST_LENGTH = 80;
export const TRICK_GAP = 12;
export const KIND_GAP = 2;
const MOST_USES = 2;
const NEW_TRICK_CHANCE = 4;
const PLAN_TRIES = 500;
const QUESTION_TRIES = 200;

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

const planOnce = (versions: Version[], taken: Set<number>, random: RandomInt) => {
  const plan: (Version | null)[] = [];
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
      !plan.some((y) => y?.trick === x.trick && (y === x || y.from >= x.from))
    );
    if (!free.length) return null;
    // New tricks are likelier, so that a test covers many of them.
    const chances = free.flatMap((x) => Array<Version>(usesOf(x.trick) ? 1 : NEW_TRICK_CHANCE).fill(x));
    plan.push(pick(chances, random));
  }
  return plan;
};

/** Picks the version for each question, or null at the places that are taken. */
export const planTest = (
  versions: Version[],
  taken: Set<number>,
  random: RandomInt = secureRandomInt,
) => {
  for (let tries = 0; tries < PLAN_TRIES; tries++) {
    const plan = planOnce(versions, taken, random);
    if (plan) return plan;
  }
  throw new Error("no plan fits these versions");
};

/** The same for "25 × 36" and "36 × 25", "25²" and "25 × 25", or "Which is larger" and "smaller". */
const partsOf = ({ question, choices }: Problem) =>
  [question, ...(choices ?? [])]
    .join(" ")
    .replace(/\^\{(\d+)\}/g, "^$1")
    .replace(/(\d+)\^2(?!\d)/g, "$1 \\times $1")
    .replace(/smaller/g, "larger")
    .replace(/GCF/g, "GCD")
    .match(/[\d.]+|\\?[a-z]+|[^\s$]/gi)!
    .sort()
    .join(" ");

export const buildTest = (
  versions: Version[],
  level: Level,
  random: RandomInt = secureRandomInt,
): Question[] => {
  const made = new Map([...makeWarmups(level, random), ...makeEstimates(random)]);
  const plan = planTest(versions, new Set(made.keys()), random);
  const questions: Question[] = [];
  const keys: Asked["key"][] = [];
  // Also with the ones that come later.
  const parts = new Set([...made.values()].map(partsOf));

  plan.forEach((version, i) => {
    const place = i + 1;
    if (!version) return questions.push(made.get(place)!);
    const generators = version.makers.map((maker) => new Generator(maker, random));
    for (let tries = 0; tries < QUESTION_TRIES; tries++) {
      const { problem, key } = pick(generators, random).generate();
      if (parts.has(partsOf(problem)) || key && keys.some((x) => x && equal(x, key))) continue;
      if (!problem.choices && questions.at(-1)?.answer === problem.answer) continue;
      parts.add(partsOf(problem));
      keys.push(key);
      // Only the trick has a page, so its parts go by its name.
      return questions.push({ ...problem, name: version.trick });
    }
    throw new Error(`no new problem for question ${place}, ${version.trick} ${version.version}`);
  });
  return questions;
};
