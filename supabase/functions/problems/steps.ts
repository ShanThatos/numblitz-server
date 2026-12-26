// Works out a problem step by step, with its own numbers, the way the trick's page does it.
//
// Each trick can have ways to solve its problems, written in the trick language. They are private,
// in the table `trick_steps`. A way starts with @match, and the first one that fits is used:
//
//   @match times(a, b)           the kind of question, as in a search rule
//   @condition a < 100           when this way works
//   @var x = 100 - a
//   @answer {a * b}              must be the problem's own answer, or there are no steps
//   @step Take {x} from {b}.     a step in words
//   @math ${b} - {x} = {b - x}$  its work, each line on its own
//   @lines [f"${i}$" for i in range(x)]      the same, for a number of lines that changes
//   @sofar __[{x}]               the answer's boxes so far, as in a lesson of numblitz-app
//
// A step or a line without any text is left out. A way can also use the problem's own text, for what
// the kind of question leaves out: `question`, `units`, and `numbers`, the whole numbers in the
// question from left to right, without their signs. `choices` are the answers of a multiple choice
// question, and its @answer is the right one of them, not its letter.
//
// `test` is where the steps are for. Paper makes other ways better in "general math" than in
// "number sense", and plain schoolwork gets no steps. "choices" is for the wrong choices of a
// general math question, which nobody sees as steps: a way only for it has this condition:
//
//   @condition test == "choices"

import {
  compileExpression,
  compileTemplate,
  GLOBALS,
  iterate,
  newVars,
  type Scope,
  show,
  truthy,
} from "./language.ts";
import { Num } from "./number.ts";
import { readQuestion } from "./question.ts";
import { compilePattern, matches, type Pattern } from "./search.ts";

/** What someone must have to see the steps: the problem and its answer. */
export interface Solved {
  question: string;
  units: string;
  answer: string;
  choices?: string[] | null;
}

/** The same as in a lesson of numblitz-app (lib/trickPage.ts). */
export interface Step {
  do: string;
  math: string[];
  soFar?: string;
}

export type Test = "number sense" | "general math" | "choices";

interface Draft {
  answer: string;
  steps: Step[];
}
type Line = (scope: Scope, draft: Draft) => boolean | void;
interface Way {
  pattern: Pattern;
  lines: Line[];
}

const lastStep = ({ steps }: Draft) => {
  const step = steps.at(-1);
  if (!step) throw new Error("this line needs a @step before it");
  return step;
};

const LINES: Record<string, (text: string) => Line> = {
  condition: (text) => {
    const test = compileExpression(text);
    return (scope) => truthy(test(scope));
  },
  var: (text) => {
    const [, name, source] = /^(\w+)\s*=(.*)$/.exec(text) ?? [];
    if (!name) throw new Error("@var needs a name and a value");
    const value = compileExpression(source);
    return (scope) => {
      scope.vars[name] = value(scope);
    };
  },
  answer: (text) => {
    const answer = compileTemplate(`$${text}$`);
    return (scope, draft) => {
      draft.answer = answer(scope);
    };
  },
  step: (text) => {
    const words = compileTemplate(text);
    return (scope, draft) => {
      draft.steps.push({ do: words(scope), math: [] });
    };
  },
  math: (text) => {
    const line = compileTemplate(text);
    return (scope, draft) => {
      lastStep(draft).math.push(line(scope));
    };
  },
  lines: (text) => {
    const lines = compileExpression(text);
    return (scope, draft) => {
      lastStep(draft).math.push(...[...iterate(lines(scope))].map((line) => show(line)));
    };
  },
  sofar: (text) => {
    const boxes = compileTemplate(text);
    return (scope, draft) => {
      lastStep(draft).soFar = boxes(scope);
    };
  },
};

export const compileWays = (code: string): Way[] => {
  const ways: Way[] = [];
  for (const line of code.split("\n").map((x) => x.trim()).filter(Boolean)) {
    const [, name, text] = /^@(\w+)\s+(.*)$/.exec(line) ?? [];
    if (name === "match") ways.push({ pattern: compilePattern(text), lines: [] });
    else if (name && Object.hasOwn(LINES, name) && ways.length)
      ways[ways.length - 1].lines.push(LINES[name](text));
    else throw new Error(`cannot read the line "${line}"`);
  }
  return ways;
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

/** `null` when no way fits, or when it doesn't lead to the answer. */
export const solve = (
  code: string,
  problem: Solved,
  test: Test = "number sense",
): Step[] | null => {
  const reading = readQuestion(withUnits(problem));
  if (!reading) return null;
  const { question, units, choices } = problem;
  const numbers = (question.match(/\d+/g) ?? []).map((digits) => new Num(BigInt(digits)));
  for (const { pattern, lines } of waysOf(code))
    for (const names of matches(pattern, reading.question, {})) {
      const scope: Scope = {
        vars: Object.assign(
          newVars(GLOBALS),
          { question, units, numbers, choices: choices ?? [], test },
          names,
        ),
        random: () => {
          throw new Error("steps can't be random");
        },
      };
      const draft: Draft = { answer: "", steps: [] };
      if (!lines.every((line) => line(scope, draft) !== false)) continue;
      if (draft.answer !== answerOf(problem)) return null;
      return draft.steps
        .filter((step) => step.do)
        .map((step) => ({ ...step, math: step.math.filter(Boolean) }));
    }
  return null;
};

/** Steps only help, so a mistake in them must not stop anything else. */
export const trySolve = (
  code: string | undefined,
  problem: Solved,
  test?: Test,
): Step[] | null => {
  if (!code) return null;
  try {
    return solve(code, problem, test);
  } catch (error) {
    console.error(`no steps for ${problem.question}`, error);
    return null;
  }
};
