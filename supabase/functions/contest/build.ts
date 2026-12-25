// Puts together an 80-question test that gets harder, like a number sense contest.

import { Generator, type Problem, type Trick } from "../problems/generator.ts";
import { type RandomInt, secureRandomInt } from "../problems/random.ts";
import { makeEstimate } from "./estimate.ts";

export const TEST_LENGTH = 80;
/** At least this many questions come between two from the same trick. */
const GAP = 5;
const MAX_TRIES = 200;

/** A question with its answer. It must not reach the browser before the test is graded. */
export interface Question extends Problem {
  /** The exact answer of an estimation question, where any close number is right. */
  exact?: number;
}

/** Which tricks can fill the questions from `from` to `to`, counting from 1. */
export interface Section {
  from: number;
  to: number;
  tricks: string[];
}

const ESTIMATE = "estimate";

/** Picks the trick for each question. Everyone in a contest shares the plan, so it is fair. */
export const planTest = (
  sections: Section[],
  random: RandomInt = secureRandomInt,
): string[] => {
  const plan: string[] = [];
  const uses = new Map<string, number>();
  const usesOf = (name: string) => uses.get(name) ?? 0;

  for (let position = 1; position <= TEST_LENGTH; position++) {
    if (position % 10 === 0) {
      plan.push(ESTIMATE);
      continue;
    }
    const recent = plan.slice(-GAP);
    const free = [
      ...new Set(
        sections
          .filter(({ from, to }) => from <= position && position <= to)
          .flatMap(({ tricks }) => tricks),
      ),
    ].filter((name) => !recent.includes(name));
    if (!free.length) throw new Error(`no trick fits question ${position}`);

    // The least used tricks go first, so that a test covers many of them.
    const fewest = Math.min(...free.map(usesOf));
    const best = free.filter((name) => usesOf(name) === fewest);
    const name = best[random(best.length)];
    uses.set(name, fewest + 1);
    plan.push(name);
  }
  return plan;
};

const estimateFor = (position: number, random: RandomInt): Question => {
  const { question, exact } = makeEstimate(position / 10 - 1, random);
  return {
    name: ESTIMATE,
    question,
    choices: null,
    answer: `$${Math.round(exact)}$`,
    format: "number",
    units: "",
    rtl: false,
    exact,
  };
};

/**
 * Makes one student's test. Students get different numbers, so nobody can pass on answers.
 * `tricks` holds the tricks behind each name: one, or the parts of a group.
 */
export const buildTest = (
  plan: string[],
  tricks: Map<string, Trick[]>,
  random: RandomInt = secureRandomInt,
): Question[] => {
  const generators = new Map(
    [...new Set(plan)].filter((name) => name !== ESTIMATE).map((name) => {
      const parts = tricks.get(name);
      if (!parts?.length) throw new Error(`the trick ${name} is missing`);
      return [name, parts.map((part) => new Generator(part, random))];
    }),
  );

  const make = (name: string, position: number): Question => {
    if (name === ESTIMATE) return estimateFor(position, random);
    const parts = generators.get(name)!;
    // Only the group has a page, so its parts go by its name.
    return { ...parts[random(parts.length)].generate().problem, name };
  };

  const seen = new Set<string>();
  return plan.map((name, i) => {
    for (let tries = 0; tries < MAX_TRIES; tries++) {
      const question = make(name, i + 1);
      const key = JSON.stringify([question.question, question.choices]);
      if (seen.has(key)) continue;
      seen.add(key);
      return question;
    }
    throw new Error(`no new problem for question ${i + 1}, ${name}`);
  });
};
