// The ways here are made up. The real ones are only in the database.

import { deepStrictEqual as same, throws } from "node:assert/strict";
import { compileWays, solve, trySolve } from "../functions/problems/steps.ts";

const TIMES_12 = String.raw`
  @match times(a, 12)
  @condition a < 10
  @answer {a * 12}
  @step Know it by heart.
  @math ${"$"}{a} \times 12 = {a * 12}$

  @match times(a, 12)
  @var ten = a * 10
  @var two = a * 2
  @answer {ten + two}
  @step Split 12 into 10 and 2.
  @lines [f"${"$"}{a} \\times {x} = {a * x}$" for x in [10, 2]]
  @step {"Nothing to add." if two == 0 else ""}
  @step Add.
  @math ${"$"}{ten} + {two} = {ten + two}$
  @math {"Look: it ends in 0." if (ten + two) % 10 == 0 else ""}
  @sofar [{ten + two}]
`;
const TO_BASE = `
  @match convert(n, 10, b)
  @answer {convert_base(n, b)}
  @step From 10 to {b}.

  @match convert(n, b, 10)
  @answer {convert_base(str(n), b, 10)}
  @step From {b} to 10.
`;
const problem = (question: string, answer: string, units = "") => ({ question, answer, units });

Deno.test("works out a problem with the first way that fits", () => {
  same(solve(TIMES_12, problem("$7 \\times 12$", "$84$")), [
    { do: "Know it by heart.", math: ["$7 \\times 12 = 84$"] },
  ]);
  // Lines and steps without text are left out.
  same(solve(TIMES_12, problem("$12 \\times 34$", "$408$")), [
    { do: "Split 12 into 10 and 2.", math: ["$34 \\times 10 = 340$", "$34 \\times 2 = 68$"] },
    { do: "Add.", math: ["$340 + 68 = 408$"], soFar: "[408]" },
  ]);
});

Deno.test("reads a base that stands in the units", () => {
  const words = (...x: Parameters<typeof problem>) => solve(TO_BASE, problem(...x))?.[0].do;
  same(words("$156$", "$312$", "(base 7)"), "From 10 to 7.");
  same(words("$1011_{2}$", "$11$", "(base 10)"), "From 2 to 10.");
});

Deno.test("a form that is asked for doesn't change the question", () => {
  const steps = solve(TIMES_12, problem("$7 \\times 12$", "$84$", "(fraction)"));
  same(steps?.[0].do, "Know it by heart.");
});

Deno.test("a way can use the problem's own text", () => {
  const code = String.raw`
    @match equation(A, B, C, D)
    @condition "(" in question
    @answer {D / A - B / A}
    @step Divide by {numbers[0]}, outside the brackets{" of " + units if units else ""}.

    @match equation(A, B, C, D)
    @answer {(D - B) / A}
    @step Take away {B}.
  `;
  const words = (...x: Parameters<typeof problem>) => solve(code, problem(...x))?.[0].do;
  same(words("If $4(x + 3) = 32$, what is $x$?", "$5$"), "Divide by 4, outside the brackets.");
  same(words("If $4(x + 3) = 32$, what is $x$?", "$5$", "cm"), "Divide by 4, outside the brackets of cm.");
  same(words("If $4x + 12 = 32$, what is $x$?", "$5$"), "Take away 12.");
});

Deno.test("shows no steps without the right answer, or when no way fits", () => {
  same(solve(TIMES_12, problem("$7 \\times 12$", "$85$")), null);
  same(solve(TIMES_12, problem("$7 \\times 13$", "$91$")), null);
  same(solve(TIMES_12, problem("Hello", "$91$")), null);
  same(trySolve(undefined, problem("$7 \\times 12$", "$84$")), null);
});

Deno.test("a mistake in the steps gives none", () => {
  throws(() => compileWays("@step Too early."), /cannot read/);
  throws(() => compileWays("@match times(a, b)\n@stepp Typo."), /cannot read/);
  const error = console.error;
  console.error = () => {};
  for (const line of ["@math Before a step.", "@step {c}", "@step {rand(1, 9)}"])
    same(trySolve(`@match times(a, b)\n@answer {a * b}\n${line}`, problem("$7 \\times 12$", "$84$")), null);
  console.error = error;
});

Deno.test("a multiple choice question is worked out to the choice itself", () => {
  const way = String.raw`
    @match times(a, b)
    @answer {a * b}
    @step Multiply. {len(choices)} choices.
    @math ${"$"}{a} \times {b} = {a * b}$
  `;
  const asked = { question: "$7 \\times 12$", units: "", choices: ["$74$", "$84$"] };
  const steps = [{ do: "Multiply. 2 choices.", math: ["$7 \\times 12 = 84$"] }];
  same(solve(way, { ...asked, answer: "B" }), steps);
  for (const answer of ["A", "C", "", "$84$"]) same(solve(way, { ...asked, answer }), null);
  // Without choices the answer is never a letter.
  same(solve(way, { ...asked, choices: null, answer: "B" }), null);
});
