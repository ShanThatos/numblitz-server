import {
  hasWays,
  type Made,
  type Names,
  partsOf,
  readNumbers,
  savedNumbers,
  solveFrom,
  type Test,
  type TopicNames,
  type Trick,
} from "./generator.ts";
import { equal } from "./language.ts";
import { Num } from "./number.ts";
import { readQuestion } from "./question.ts";
import { matches } from "./search.ts";
import type { Borrowed, BorrowedSolution, Draft, Solution, Step } from "./ways.ts";

export type { Solution, Step, Test };

export interface Solved {
  question: string;
  units: string;
  answer: string;
  choices?: string[] | null;
  made?: Made;
}

export interface Methods extends TopicNames {
  parts: Trick[];
  other?: (topic: string) => Methods;
}

export const withUnits = ({ question, units }: Solved) => {
  const [, base] = /^\((base \d+)\)$/.exec(units) ?? [];
  // Without "to", 156 (base 7) can also be read as a number that is written in base 7.
  return base ? `${question} to ${base}` : question;
};

const answerOf = ({ answer, choices }: Solved) => choices ? choices["ABCDE".indexOf(answer)] : answer;

const textOf = ({ question, units, choices }: Solved) => ({
  question,
  units,
  numbers: (question.match(/\d+/g) ?? []).map((digits) => new Num(BigInt(digits))),
  choices: choices ?? [],
});

const inOrder = (saved: Names[], readings: Names[]) => {
  const placeOf = (names: Names) => {
    const place = readings.findIndex((reading) =>
      Object.entries(names).every(([name, value]) => reading[name] !== undefined && equal(reading[name], value))
    );
    return place < 0 ? readings.length : place;
  };
  return saved.sort((a, b) => placeOf(a) - placeOf(b));
};

const solveOnce = (
  { parts, ...names }: Methods,
  problem: Solved,
  test: Test,
): Draft[] | null => {
  const answer = answerOf(problem);
  const { made, question } = problem;
  const maker = made && parts.find(({ name }) => name === made.by);
  const text = textOf(problem);
  const reading = readQuestion(withUnits(problem));
  const readingsOf = (part: Trick) => readNumbers(part, (x) => reading ? matches(x, reading.question, {}) : [], text);
  if (maker) {
    try {
      const saved = inOrder([...savedNumbers(maker, made, text)], [...readingsOf(maker)]);
      const solutions = solveFrom(maker, saved, answer, test, names);
      if (solutions !== undefined) return solutions;
    } catch (error) {
      // The trick may have changed since then, and its text can still be read.
      console.warn(`${made.by}: can't use the saved numbers`, error);
    }
  }
  for (const part of parts) {
    try {
      const solutions = solveFrom(part, readingsOf(part), answer, test, names);
      if (solutions) return solutions;
    } catch (error) {
      // Its way isn't meant for this problem, such as pencils in a gross for a table of feet and miles.
      console.warn(`${part.name}: no steps for ${question}`, error);
    }
  }
  return null;
};

const borrow = ({ other }: Methods, { topic, question, answer }: Borrowed, test: Test) => {
  const methods = other?.(topic);
  if (!methods?.title) return undefined;
  const [solution] = solveOnce(methods, { question, answer, units: "" }, test) ?? [];
  if (!solution) return undefined;
  const { name = methods.title, steps, section } = solution;
  const how: BorrowedSolution = {
    name,
    problem: question,
    steps: steps.map(({ by: _, ...step }) => step),
    topic: { name: topic, category_name: methods.category ?? "", ...(section && { section }) },
  };
  return how;
};

export const solve = (
  methods: Methods,
  problem: Solved,
  test: Test = "number sense",
): Solution[] | null =>
  solveOnce(methods, problem, test)?.map(({ section: _, ...solution }) => ({
    ...solution,
    steps: solution.steps.map(({ by, ...step }) => {
      const how = by && borrow(methods, by, test);
      return { ...step, ...(how && { how }) };
    }),
  })) ?? null;

export interface NamedTopic {
  name: string;
  title: string;
  category_name?: string;
  sections?: Record<string, string> | null;
}

export const namesOf = (topics: NamedTopic[]) =>
  new Map(
    topics.map(({ name, title, category_name: category, sections }): [string, TopicNames] => [
      name,
      { title, category, sections: new Map(Object.entries(sections ?? {})) },
    ]),
  );

export const isNamedAfter = ({ title, sections }: TopicNames, name: string | undefined) =>
  name === title || [...(sections?.values() ?? [])].some((section) => section === name);

export const methodsOf = (
  tricks: Map<string, Trick>,
  name: string,
  topics: Map<string, TopicNames> = new Map(),
): Methods => ({
  ...topics.get(name),
  other: (topic) => methodsOf(tricks, topic, topics),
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
