// Works out a problem step by step, with its own numbers, the way the trick's page does it.
//
// A trick with a @read has its ways in its own code: see generator.ts. The others still have them in
// the table `trick_steps`. Both are private. There a way starts with @match, and the first one that
// fits is used:
//
//   @match times(a, b)           the kind of question, as in a search rule
//   @answer {a * b}              must be the problem's own answer, or there are no steps
//
// The other lines are those of ways.ts. Such a way reads everything from the problem's text:
// `question`, `units`, and `numbers`, the whole numbers in the question from left to right, without
// their signs. `choices` are the answers of a multiple choice question, and its @answer is the right
// one of them, not its letter.
//
// `test` is where the steps are for. Paper makes other ways better in "general math" than in
// "number sense", and plain schoolwork gets no steps. "choices" is for the wrong choices of a
// general math question, which nobody sees as steps: a way only for it has this condition:
//
//   @condition test == "choices"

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
import { compileTemplate, equal, GLOBALS, newVars, type Scope } from "./language.ts";
import { Num } from "./number.ts";
import { readQuestion } from "./question.ts";
import { compilePattern, matches, type Pattern } from "./search.ts";
import {
  compileLines,
  type Line,
  readLines,
  runLines,
  type Solution,
  type Source,
  type Step,
  tidy,
} from "./ways.ts";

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
  /** Its row in the table `trick_steps`. */
  ways?: string;
  /** Its parts that have a @read. */
  parts: Trick[];
}

interface Way {
  pattern: Pattern;
  answer: ReturnType<typeof compileTemplate>;
  lines: Line[];
}

export const compileWays = (code: string): Way[] => {
  const ways: Source[][] = [];
  for (const line of readLines(code))
    if (line.name === "match") ways.push([line]);
    else if (ways.length) ways[ways.length - 1].push(line);
    else throw new Error(`cannot read the line "@${line.name} ${line.text}" before a @match`);
  return ways.map(([match, ...lines]) => {
    const others = compileLines(lines.filter(({ name }) => name !== "answer"));
    const answers = lines.filter(({ name }) => name === "answer");
    if (answers.length !== 1) throw new Error("a way needs one @answer");
    return {
      pattern: compilePattern(match.text),
      answer: compileTemplate(`$${answers[0].text}$`),
      lines: others,
    };
  });
};

const compiled = new Map<string, Way[]>();
const waysOf = (code: string) => {
  let ways = compiled.get(code);
  if (!ways) {
    ways = compileWays(code);
    compiled.set(code, ways);
  }
  return ways;
};

/** A base in the units is part of the question: "156" and "(base 7)" ask for 156 in base 7. */
const withUnits = ({ question, units }: Solved) => {
  const [, base] = /^\((base \d+)\)$/.exec(units) ?? [];
  // Without "to", 156 (base 7) can also be read as a number that is written in base 7.
  return base ? `${question} to ${base}` : question;
};

/** The right choice itself, where the answer is only its letter. */
const answerOf = ({ answer, choices }: Solved) =>
  choices ? choices["ABCDE".indexOf(answer)] : answer;

/** What a way can read besides the numbers in its pattern. */
const textOf = ({ question, units, choices }: Solved) => ({
  question,
  units,
  numbers: (question.match(/\d+/g) ?? []).map((digits) => new Num(BigInt(digits))),
  choices: choices ?? [],
});

const solveByTable = (
  code: string,
  problem: Solved,
  test: Test,
  title?: string,
): Solution[] | null => {
  const reading = readQuestion(withUnits(problem));
  if (!reading) return null;
  for (const { pattern, answer, lines } of waysOf(code))
    for (const names of matches(pattern, reading.question, {})) {
      const scope: Scope = {
        vars: Object.assign(newVars(GLOBALS), textOf(problem), { test }, names),
        random: () => {
          throw new Error("steps can't be random");
        },
      };
      const solutions: Solution[] = [];
      if (!runLines(lines, scope, solutions)) continue;
      return answer(scope) === answerOf(problem) ? tidy(solutions, title) : null;
    }
  return null;
};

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

/** `undefined` when it isn't a problem of these parts. */
const solveByTrick = ({ parts, title }: Methods, problem: Solved, test: Test) => {
  const answer = answerOf(problem);
  const { made } = problem;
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
  let isKnown = false;
  for (const part of parts) {
    const solutions = solveFrom(part, readingsOf(part), answer, test, title);
    if (solutions) return solutions;
    isKnown ||= solutions === null;
  }
  return isKnown ? null : undefined;
};

/**
 * How to work out a problem, mostly in one way, and in another one too where that is as easy. `null`
 * when no way fits, or when it doesn't lead to the answer.
 */
export const solve = (
  methods: Methods,
  problem: Solved,
  test: Test = "number sense",
): Solution[] | null => {
  const { ways, parts, title } = methods;
  const solutions = parts.length ? solveByTrick(methods, problem, test) : undefined;
  if (solutions !== undefined) return solutions;
  return ways ? solveByTable(ways, problem, test, title) : null;
};

/** What the apps get, for each problem: `null` where only the answer helps. */
export const sendSolutions = (solutions: (Solution[] | null)[]) => ({
  solutions,
  /** Only the first way, without its name, for iPhone apps from before 2027. */
  steps: solutions.map((ways) => ways?.[0]?.steps ?? null),
});

/** `ways` is the trick's row in `trick_steps`, if it has one. */
export const methodsOf = (
  tricks: Map<string, Trick>,
  ways: string | undefined,
  name: string,
  title?: string,
): Methods => ({
  title,
  ways,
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
