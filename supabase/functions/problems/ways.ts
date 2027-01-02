// The lines of a trick that say how to solve its problems (generator.ts):
//
//   @step Take {x} from {b}.     a step in words
//   @math ${b} - {x} = {b - x}$  its work, each line on its own
//   @lines [f"${i}$" for i in range(x)]      the same, for a number of lines that changes
//   @by multiplying_by_11 {x} \times 111 = {x * 111}
//                                work that another topic teaches. Its own steps come along, one level
//                                deep, so they are written only there
//   @sofar __[{x}]               the answer's boxes so far, as in a lesson of numblitz-app
//   @name Regular way            starts another solution. The first one has the trick's title, unless
//                                it starts with a @name too. Without a name when it isn't the trick
//   @var x = 100 - a
//   @condition a < 100           without it, this way doesn't fit
//   @if x > 9                    lines for some problems only. @else is optional
//   @else
//   @end
//
// A step or a line without any text is left out, and so is a solution without steps.

import {
  compileExpression,
  compileTemplate,
  iterate,
  type Scope,
  show,
  truthy,
} from "./language.ts";

/** The same as in a lesson of numblitz-app (lib/trickPage.ts). */
export interface Step {
  do: string;
  math: string[];
  soFar?: string;
  how?: Solution;
}

export interface Borrowed {
  topic: string;
  question: string;
  answer: string;
}
type DraftStep = Step & { by?: Borrowed };

/** One way to work out a problem, from beginning to end. */
export interface Solution {
  /** Its heading, such as the title of its trick. Without it, no trick was used. */
  name?: string;
  steps: Step[];
}

export type Draft = Omit<Solution, "steps"> & { steps: DraftStep[] };

/** `false` when the way doesn't fit. */
export type Line = (scope: Scope, solutions: Draft[]) => boolean | void;

const NAME = /^([A-Za-z_]\w*)\s*=(?!=)(.*)$/s;

/** `x = 100 - a` */
export const compileVar = (text: string) => {
  const [, name, source] = NAME.exec(text) ?? [];
  if (!name) throw new Error("@var needs a name and a value");
  return { name, value: compileExpression(source) };
};

const lastOf = (solutions: Draft[]) => {
  const step = solutions.at(-1)?.steps.at(-1);
  if (!step) throw new Error("this line needs a @step before it");
  return step;
};

const LINES: Record<string, (text: string) => Line> = {
  condition: (text) => {
    const test = compileExpression(text);
    return (scope) => truthy(test(scope));
  },
  var: (text) => {
    const { name, value } = compileVar(text);
    return (scope) => {
      scope.vars[name] = value(scope);
    };
  },
  name: (text) => {
    const name = compileTemplate(text);
    return (scope, solutions) => {
      solutions.push({ name: name(scope), steps: [] });
    };
  },
  step: (text) => {
    const words = compileTemplate(text);
    return (scope, solutions) => {
      if (!solutions.length) solutions.push({ steps: [] });
      solutions[solutions.length - 1].steps.push({ do: words(scope), math: [] });
    };
  },
  math: (text) => {
    const line = compileTemplate(text);
    return (scope, solutions) => {
      lastOf(solutions).math.push(line(scope));
    };
  },
  lines: (text) => {
    const lines = compileExpression(text);
    return (scope, solutions) => {
      lastOf(solutions).math.push(...[...iterate(lines(scope))].map((line) => show(line)));
    };
  },
  by: (text) => {
    const line = compileTemplate(text);
    return (scope, solutions) => {
      const [, topic, question, answer] = /^(\w+)\s+(.+) = (.+)$/.exec(line(scope)) ?? [];
      if (!topic) throw new Error("@by needs a topic, a problem and its answer");
      const step = lastOf(solutions);
      step.math.push(`$${question} = ${answer}$`);
      step.by = { topic, question: `$${question}$`, answer: `$${answer}$` };
    };
  },
  sofar: (text) => {
    const boxes = compileTemplate(text);
    return (scope, solutions) => {
      lastOf(solutions).soFar = boxes(scope);
    };
  },
};

/** One line of a trick: `@name text`. */
export interface Source {
  name: string;
  text: string;
}
const WITHOUT_TEXT = ["way", "else", "end", "name"];

/** The lines of a trick. Empty ones and comments, which start with #, are left out. */
export const readLines = (code: string): Source[] =>
  code
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const [, name, text = ""] = /^@(\w+)(?:\s+(.*))?$/.exec(line) ?? [];
      if (!name || !text && !WITHOUT_TEXT.includes(name))
        throw new Error(`cannot read the line "${line}"`);
      return { name, text };
    });

export const runLines = (lines: Line[], scope: Scope, solutions: Draft[]) =>
  lines.every((line) => line(scope, solutions) !== false);

export const compileLines = (sources: Source[]): Line[] => {
  let at = 0;
  /** Up to the @else or @end of the @if they are in. */
  const block = (isInside: boolean): Line[] => {
    const lines: Line[] = [];
    for (; at < sources.length; at++) {
      const { name, text } = sources[at];
      if (isInside && (name === "else" || name === "end")) return lines;
      if (name === "if") {
        const test = compileExpression(text);
        at++;
        const then = block(true);
        const hasElse = sources[at].name === "else";
        if (hasElse) at++;
        const other = hasElse ? block(true) : [];
        if (sources[at].name !== "end") throw new Error("an @if can have only one @else");
        lines.push((scope, solutions) => runLines(truthy(test(scope)) ? then : other, scope, solutions));
      } else if (Object.hasOwn(LINES, name)) lines.push(LINES[name](text));
      else throw new Error(`cannot read the line "@${name} ${text}"`);
    }
    if (isInside) throw new Error("an @if is never closed with @end");
    return lines;
  };
  return block(false);
};

/** Without the steps and lines that have no text. `title` is the trick's own. */
export const tidy = (solutions: Draft[], title = ""): Draft[] =>
  solutions
    .map(({ name = title, steps }) => ({
      ...(name && { name }),
      steps: steps
        .filter((step) => step.do)
        .map((step) => ({ ...step, math: step.math.filter(Boolean) })),
    }))
    .filter(({ steps }) => steps.length);
