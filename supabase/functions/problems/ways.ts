// The lines that say how to solve a problem, for tricks (generator.ts) and for the older table
// `trick_steps` (steps.ts):
//
//   @step Take {x} from {b}.     a step in words
//   @math ${b} - {x} = {b - x}$  its work, each line on its own
//   @lines [f"${i}$" for i in range(x)]      the same, for a number of lines that changes
//   @sofar __[{x}]               the answer's boxes so far, as in a lesson of numblitz-app
//   @var x = 100 - a
//   @condition a < 100           without it, this way doesn't fit
//   @if x > 9                    lines for some problems only. @else is optional
//   @else
//   @end
//
// A step or a line without any text is left out.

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
}

/** `false` when the way doesn't fit. */
export type Line = (scope: Scope, steps: Step[]) => boolean | void;

const NAME = /^([A-Za-z_]\w*)\s*=(?!=)(.*)$/s;

/** `x = 100 - a` */
export const compileVar = (text: string) => {
  const [, name, source] = NAME.exec(text) ?? [];
  if (!name) throw new Error("@var needs a name and a value");
  return { name, value: compileExpression(source) };
};

const lastOf = (steps: Step[]) => {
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
    const { name, value } = compileVar(text);
    return (scope) => {
      scope.vars[name] = value(scope);
    };
  },
  step: (text) => {
    const words = compileTemplate(text);
    return (scope, steps) => {
      steps.push({ do: words(scope), math: [] });
    };
  },
  math: (text) => {
    const line = compileTemplate(text);
    return (scope, steps) => {
      lastOf(steps).math.push(line(scope));
    };
  },
  lines: (text) => {
    const lines = compileExpression(text);
    return (scope, steps) => {
      lastOf(steps).math.push(...[...iterate(lines(scope))].map((line) => show(line)));
    };
  },
  sofar: (text) => {
    const boxes = compileTemplate(text);
    return (scope, steps) => {
      lastOf(steps).soFar = boxes(scope);
    };
  },
};

/** One line of a trick: `@name text`. */
export interface Source {
  name: string;
  text: string;
}
const WITHOUT_TEXT = ["way", "else", "end"];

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

export const runLines = (lines: Line[], scope: Scope, steps: Step[]) =>
  lines.every((line) => line(scope, steps) !== false);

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
        lines.push((scope, steps) => runLines(truthy(test(scope)) ? then : other, scope, steps));
      } else if (Object.hasOwn(LINES, name)) lines.push(LINES[name](text));
      else throw new Error(`cannot read the line "@${name} ${text}"`);
    }
    if (isInside) throw new Error("an @if is never closed with @end");
    return lines;
  };
  return block(false);
};

/** Without the steps and lines that have no text. */
export const tidy = (steps: Step[]): Step[] =>
  steps
    .filter((step) => step.do)
    .map((step) => ({ ...step, math: step.math.filter(Boolean) }));
