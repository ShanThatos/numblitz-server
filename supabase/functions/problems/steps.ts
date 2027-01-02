// Works out a problem step by step, with its own numbers, the way the trick's page does it.
//
// The ways stand in the trick's own code, which is private: see generator.ts. `test` is where the steps
// are for. Paper makes other ways better in "general math" than in "number sense", and plain schoolwork
// gets no steps. "choices" is for the wrong choices of a general math question, which nobody sees as steps.

import {
  hasWays,
  type Made,
  type Names,
  partsOf,
  readNumbers,
  savedNumbers,
  solveFrom,
  type Test,
  type Trick,
} from "./generator.ts";
import { equal } from "./language.ts";
import { Num } from "./number.ts";
import { readQuestion } from "./question.ts";
import { matches } from "./search.ts";
import type { Borrowed, Draft, Solution, Step } from "./ways.ts";

export type { Solution, Step, Test };

/** What someone must have to see the steps: the problem and its answer. */
export interface Solved {
  question: string;
  units: string;
  answer: string;
  choices?: string[] | null;
  /** Its numbers, if we made it and saved them. */
  made?: Made;
}

/** How to solve the problems of one trick. */
export interface Methods {
  /** What people call the trick, on its page and above its steps. */
  title?: string;
  /** Its parts that have a @read. */
  parts: Trick[];
  other?: (topic: string) => Methods;
}

/** A base in the units is part of the question: "156" and "(base 7)" ask for 156 in base 7. */
const withUnits = ({ question, units }: Solved) => {
  const [, base] = /^\((base \d+)\)$/.exec(units) ?? [];
  // Without "to", 156 (base 7) can also be read as a number that is written in base 7.
  return base ? `${question} to ${base}` : question;
};

/** The right choice itself, where the answer is only its letter. */
const answerOf = ({ answer, choices }: Solved) =>
  choices ? choices["ABCDE".indexOf(answer)] : answer;

/**
 * What a @read can use besides the numbers in its pattern. `numbers` are the whole ones in the question from
 * left to right, without their signs, and `choices` the answers of a multiple choice question.
 */
const textOf = ({ question, units, choices }: Solved) => ({
  question,
  units,
  numbers: (question.match(/\d+/g) ?? []).map((digits) => new Num(BigInt(digits))),
  choices: choices ?? [],
});

/** The saved numbers in the order of the question first: 51 × 29 is not worked out as 29 × 51. */
const inOrder = (saved: Names[], readings: Names[]) => {
  const placeOf = (names: Names) => {
    const place = readings.findIndex((reading) =>
      Object.entries(names).every(([name, value]) =>
        reading[name] !== undefined && equal(reading[name], value)
      )
    );
    return place < 0 ? readings.length : place;
  };
  return saved.sort((a, b) => placeOf(a) - placeOf(b));
};

/**
 * How to work out a problem, mostly in one way, and in another one too where that is as easy. `null`
 * when no way fits, or when it doesn't lead to the answer.
 */
const solveOnce = (
  { parts, title }: Methods,
  problem: Solved,
  test: Test,
): Draft[] | null => {
  const answer = answerOf(problem);
  const { made, question } = problem;
  const maker = made && parts.find(({ name }) => name === made.by);
  const text = textOf(problem);
  const reading = readQuestion(withUnits(problem));
  const readingsOf = (part: Trick) =>
    readNumbers(part, (x) => reading ? matches(x, reading.question, {}) : [], text);
  if (maker) {
    try {
      const saved = inOrder([...savedNumbers(maker, made, text)], [...readingsOf(maker)]);
      const solutions = solveFrom(maker, saved, answer, test, title);
      if (solutions !== undefined) return solutions;
    } catch (error) {
      // The trick may have changed since then, and its text can still be read.
      console.warn(`${made.by}: can't use the saved numbers`, error);
    }
  }
  // Several parts may read the same text, so go on until one of them has a way for it.
  for (const part of parts) {
    try {
      const solutions = solveFrom(part, readingsOf(part), answer, test, title);
      if (solutions) return solutions;
    } catch (error) {
      // Its way isn't meant for this problem, such as pencils in a gross for a table of feet and miles.
      console.warn(`${part.name}: no steps for ${question}`, error);
    }
  }
  return null;
};

const borrow = ({ other }: Methods, by: Borrowed | undefined, test: Test): Solution | undefined => {
  const methods = by && other?.(by.topic);
  const [how] = methods ? solveOnce(methods, { ...by, units: "" }, test) ?? [] : [];
  return how && { ...how, steps: how.steps.map(({ by: _, ...step }) => step) };
};

/** The steps that another topic teaches stay one level deep. */
export const solve = (
  methods: Methods,
  problem: Solved,
  test: Test = "number sense",
): Solution[] | null =>
  solveOnce(methods, problem, test)?.map((solution) => ({
    ...solution,
    steps: solution.steps.map(({ by, ...step }) => {
      const how = borrow(methods, by, test);
      return { ...step, ...(how && { how }) };
    }),
  })) ?? null;

export const methodsOf = (
  tricks: Map<string, Trick>,
  name: string,
  titles: Map<string, string> = new Map(),
): Methods => ({
  title: titles.get(name),
  other: (topic) => methodsOf(tricks, topic, titles),
  parts: [...new Set(partsOf(tricks, name))].filter((part) => {
    try {
      return hasWays(part);
    } catch (error) {
      // One broken trick must not cost the others their steps.
      console.error(`${part.name}: can't read its code`, error);
      return false;
    }
  }),
});

/** Steps only help, so a mistake in them must not stop anything else. */
export const trySolve = (
  methods: Methods | undefined,
  problem: Solved,
  test?: Test,
): Solution[] | null => {
  if (!methods) return null;
  try {
    return solve(methods, problem, test);
  } catch (error) {
    console.error(`no steps for ${problem.question}`, error);
    return null;
  }
};
