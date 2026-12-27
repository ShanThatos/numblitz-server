// The ways here are made up. The real ones are only in the database.

import { deepStrictEqual as same, ok, throws } from "node:assert/strict";
import { Generator, type Trick } from "../functions/problems/generator.ts";
import { compileWays, methodsOf, sendSolutions, solve as solveAll, trySolve } from "../functions/problems/steps.ts";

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
const byTable = (ways: string) => ({ ways, parts: [] });
/** The steps of the first way. */
const solve = (...x: Parameters<typeof solveAll>) => {
  const solutions = solveAll(...x);
  return solutions && solutions[0].steps;
};
const problem = (question: string, answer: string, units = "") => ({ question, answer, units });

Deno.test("works out a problem with the first way that fits", () => {
  same(solve(byTable(TIMES_12), problem("$7 \\times 12$", "$84$")), [
    { do: "Know it by heart.", math: ["$7 \\times 12 = 84$"] },
  ]);
  // Lines and steps without text are left out.
  same(solve(byTable(TIMES_12), problem("$12 \\times 34$", "$408$")), [
    { do: "Split 12 into 10 and 2.", math: ["$34 \\times 10 = 340$", "$34 \\times 2 = 68$"] },
    { do: "Add.", math: ["$340 + 68 = 408$"], soFar: "[408]" },
  ]);
});

Deno.test("names the trick, and shows another way beside it", () => {
  const start = "@match times(a, b)\n@answer {a * b}\n";
  const names = (ways: string, title?: string) =>
    solveAll({ title, ways: start + ways, parts: [] }, problem("$7 \\times 12$", "$84$"))
      ?.map(({ name, steps }) => [name, steps.length]);
  same(names("@step Go."), [[undefined, 1]]);
  same(names("@step Go.", "Times 12"), [["Times 12", 1]]);
  // A way that isn't the trick has no name.
  same(names("@name\n@step Go.", "Times 12"), [[undefined, 1]]);
  const both = "@step Split it.\n@step Add.\n@name {f\"Easier here: {a} × {b}\"}\n@step {\"\" if b > 12 else \"Know it.\"}";
  same(names(both, "Times 12"), [["Times 12", 2], ["Easier here: 7 × 12", 1]]);
  // Left out when it has no steps.
  same(names(both.replace("b > 12", "b > 11"), "Times 12"), [["Times 12", 2]]);
  same(sendSolutions([[{ name: "A", steps: [] }, { steps: [] }], null]).steps, [[], null]);
});

Deno.test("reads a base that stands in the units", () => {
  const words = (...x: Parameters<typeof problem>) => solve(byTable(TO_BASE), problem(...x))?.[0].do;
  same(words("$156$", "$312$", "(base 7)"), "From 10 to 7.");
  same(words("$1011_{2}$", "$11$", "(base 10)"), "From 2 to 10.");
});

Deno.test("a form that is asked for doesn't change the question", () => {
  const steps = solve(byTable(TIMES_12), problem("$7 \\times 12$", "$84$", "(fraction)"));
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
  const words = (...x: Parameters<typeof problem>) => solve(byTable(code), problem(...x))?.[0].do;
  same(words("If $4(x + 3) = 32$, what is $x$?", "$5$"), "Divide by 4, outside the brackets.");
  same(words("If $4(x + 3) = 32$, what is $x$?", "$5$", "cm"), "Divide by 4, outside the brackets of cm.");
  same(words("If $4x + 12 = 32$, what is $x$?", "$5$"), "Take away 12.");
});

Deno.test("shows no steps without the right answer, or when no way fits", () => {
  same(solve(byTable(TIMES_12), problem("$7 \\times 12$", "$85$")), null);
  same(solve(byTable(TIMES_12), problem("$7 \\times 13$", "$91$")), null);
  same(solve(byTable(TIMES_12), problem("Hello", "$91$")), null);
  same(trySolve(undefined, problem("$7 \\times 12$", "$84$")), null);
});

Deno.test("a mistake in the steps gives none", () => {
  throws(() => compileWays("@step Too early."), /cannot read/);
  throws(() => compileWays("@match times(a, b)\n@stepp Typo."), /cannot read/);
  const error = console.error;
  console.error = () => {};
  for (const line of ["@math Before a step.", "@step {c}", "@step {rand(1, 9)}"])
    same(trySolve(byTable(`@match times(a, b)\n@answer {a * b}\n${line}`), problem("$7 \\times 12$", "$84$")), null);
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
  same(solve(byTable(way), { ...asked, answer: "B" }), steps);
  for (const answer of ["A", "C", "", "$84$"]) same(solve(byTable(way), { ...asked, answer }), null);
  // Without choices the answer is never a letter.
  same(solve(byTable(way), { ...asked, choices: null, answer: "B" }), null);
});

const trick = (code: string, name = "test"): Trick => ({ name, code, format: "auto", units: "", rtl: false });

const HALVES = trick(String.raw`
  # An even number times 5
  @var n = 2 * rand(6, 50)
  @question {n} \times 5
  @question 5 \times {n}

  @read times(n, 5)
  @answer {n * 5}
  @var half = n / 2
  @plain n < 20

  @way n % 20 == 0
  @step Halve the tens.

  @way
  @var zero = half * 10
  @step Halve {n}, and write a zero.
  @math ${"$"}{n} \div 2 = {half}$
  @if zero > 200
    @if zero > 400
      @math A lot
    @end
  @else
    @math Not much
  @end
`);

Deno.test("a trick solves its own problems, from their numbers or their text", () => {
  const parts = [HALVES];
  const from = (n: number, more = {}, test?: "general math" | "choices") =>
    solve({ parts }, { ...problem(`$5 \\times ${n}$`, `$${n * 5}$`), ...more }, test);
  same(from(24), [{ do: "Halve 24, and write a zero.", math: ["$24 \\div 2 = 12$", "Not much"] }]);
  same(from(64)?.[0].math, ["$64 \\div 2 = 32$"]);
  same(from(96)?.[0].math, ["$96 \\div 2 = 48$", "A lot"]);
  same(from(40)?.[0].do, "Halve the tens.");
  // Plain schoolwork gets only its answer, but wrong choices still come from the work.
  same(from(18), null);
  same(from(18, {}, "choices")?.[0].do, "Halve 18, and write a zero.");
  same(from(24, { answer: "$121$" }), null);

  // The saved numbers count, even where nobody could read the text.
  const made = { by: "test", numbers: { n: 24 } };
  same(from(24, { made, question: "?" }), from(24));
  // Numbers from before a trick changed don't fit any more, so its text is read.
  const { warn } = console;
  console.warn = () => {};
  for (const old of [{ by: "test", numbers: { x: 24 } }, { by: "gone", numbers: { n: 24 } }])
    same(from(24, { made: old }), from(24));
  console.warn = warn;

  const generator = new Generator(HALVES);
  for (let i = 0; i < 100; i++) {
    const { problem: asked, made } = generator.generate();
    same(Object.keys(made!.numbers), ["n"]);
    same(solve({ parts }, { ...asked, made }), solve({ parts }, asked));
  }
});

Deno.test("each kind of question hands over its own numbers", () => {
  const part = trick(String.raw`
    @var kind = choice(["compare", "times"])
    @var a = rand(1, 10, 2) / 10
    @condition a.den == 10
    @var b = a + 1
    @var n = b * 10
    @var word = choice(["larger", "smaller"])
    @textquestion {f"Which is {word}, ${"$"}{a:fraction}$ or ${"$"}{b:fraction}$?" if kind == "compare" else f"${"$"}{n} \\times 7$"}

    @read times(n, 7) with kind = "times"
    @read compare(any a, any b) with kind = "compare", word = "larger" if "larger" in question else "smaller"
    @answer {n * 7 if kind == "times" else max(a, b) if word == "larger" else min(a, b):simple}

    @way
    @step {kind} {word if kind == "compare" else n}
  `);
  const parts = [part];
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const { problem: asked, made } = new Generator(part).generate();
    // The way it is saved.
    const steps = solve({ parts }, { ...asked, made: JSON.parse(JSON.stringify(made)) });
    same(steps, solve({ parts }, asked));
    seen.add(steps![0].do.replace(/\d+/, "#"));
    same(
      Object.keys(made!.numbers),
      made!.numbers.kind === "times" ? ["n", "kind"] : ["a", "b", "kind", "word"],
    );
  }
  same([...seen].sort(), ["compare larger", "compare smaller", "times #"]);
});

/** Questions in words that question.ts can't read. */
const STICKERS = String.raw`
  @var kind = choice(["packs", "days"])
  @var a = rand(2, 9)
  @var B = choice(["$1.5$", "$1,200$", "$-7$"])
  @var size = {"$1.5$": 1.5, "$1,200$": 1200, "$-7$": -7}[B]
  @var days = sample(range(10, 99), 3)
  @var what = choice(["stickers", "red pens"])
  @textquestion {f"Bo has {a} {what} (size {B}). How much is that?" if kind == "packs" else f"{a} times {join(days, ', ')} is how much?"}

  @given a, size, days, kind
  @answer {a * size if kind == "packs" else a * sum(days):simple}

  @way kind == "packs"
  @step {a} of {size:decimal}.
  @way
  @step {a} times {join(days, " and ")}.
`;

Deno.test("hands its numbers over without a pattern, for a question that nobody can read", () => {
  const part = trick(STICKERS);
  const seen = new Set<string>();
  for (let i = 0; i < 100; i++) {
    const { problem: asked, made } = new Generator(part).generate();
    same(Object.keys(made!.numbers), ["a", "size", "days", "kind"]);
    const steps = solve({ parts: [part] }, { ...asked, made: JSON.parse(JSON.stringify(made)) });
    seen.add(steps![0].do.replace(/-?\d*\.?\d+/g, "#"));
    // Without its numbers, nobody can work it out.
    same(solve({ parts: [part] }, asked), null);
  }
  same([...seen].sort(), ["# of #.", "# times # and # and #."]);
  // Below it, only its numbers are known.
  const broken = trick(STICKERS.replace("@answer", "@condition len(what)\n  @answer"));
  throws(() => new Generator(broken).generate(), /rejected/);
  throws(() => new Generator(trick("@given a\n@textquestion {a}?\n@answer {a}")).generate(), /above @read and @given/);
});

Deno.test("finds its numbers in the words that it is written with", () => {
  const part = trick(String.raw`
    @var a = rand(2, 9)
    @var size = choice([1.5, 2 / 3, 9 / 4, 1200, -7])
    @var days = sample(range(10, 99), 3)
    @var what = choice(["stickers", "red pens"])
    @var shown = f"{size:comma}" if is_integer(size) else f"{size:decimal}" if size == 1.5 else f"{size:mixed}"
    @textquestion Bo has {a} {what} (size ${"$"}{shown}$, in {join(days, ", ")}). How much is that?
    @given a, size, days, what
    @text Bo has {a} {what} (size ${"$"}{size}$, in {days:list}). How much is that?
    @answer {a * size + sum(days):simple}
    @way
    @step {a} {what} of {size:simple}, and {join(days, " and ")}.
  `);
  for (let i = 0; i < 200; i++) {
    const { problem: asked, made } = new Generator(part).generate();
    const steps = solve({ parts: [part] }, { ...asked, made });
    ok(steps);
    same(solve({ parts: [part] }, asked), steps);
  }
  const words = (text: string, question: string) =>
    solve({ parts: [trick(`@var a = 1\n@textquestion ?\n@given a\n${text}\n@answer {a * 2}\n@way\n@step Double {a}.`)] },
      problem(question, "$12$"))?.[0].do;
  same(words("@text Double ${a}$ (it is {a}).", "Double $6$ (it is 6)."), "Double 6.");
  // The same name must stand for the same number, and every other letter must match.
  same(words("@text Double ${a}$ (it is {a}).", "Double $6$ (it is 7)."), undefined);
  same(words("@text Double ${a}$ (it is {a}).", "Double $6$ (it is 6)!"), undefined);
  same(words("@text Double $x^{{{a}}}$.", "Double $x^{6}$."), "Double 6.");
});

Deno.test("what stands below @read knows only its numbers", () => {
  const make = (lines: string) => () =>
    new Generator(trick(`@var n = rand(2, 9)\n@var why = 3\n${lines}`)).generate();
  const start = "@question {n} \\times 5\n@read times(n, 5)\n";
  make(`${start}@answer {n * 5}`)();
  throws(make(`${start}@answer {n * 5 + why}`), /rejected/);
  throws(make(`${start}@answer {n * rand(5, 6)}`), /rejected/);
  throws(make("@read times(n, 5)\n@question {n} \\times 5\n@answer {n * 5}"), /above @read/);
  throws(make("@question {n}\n@answer {n}\n@way\n@step No."), /needs a @read/);
  const way = `${start}@answer {n * 5}\n@way\n@step Go.\n`;
  throws(make(`${way}@if n > 3\n@math Yes`), /never closed/);
  throws(make(`${way}@end`), /cannot read/);
});

Deno.test("a trick that moved uses its own ways, and the table only for other problems", () => {
  const all = [HALVES, trick("@group test other", "all"), trick("@question 1\n@answer 1", "other")];
  const methods = methodsOf(new Map(all.map((x) => [x.name, x])), TIMES_12, "all");
  same(methods.parts.map(({ name }) => name), ["test"]);
  same(solve(methods, problem("$5 \\times 40$", "$200$"))?.[0].do, "Halve the tens.");
  // Plain in the trick, so the table isn't asked.
  same(solve(methods, problem("$5 \\times 12$", "$60$")), null);
  same(solve(methods, problem("$7 \\times 12$", "$84$"))?.[0].do, "Know it by heart.");
});

Deno.test("words that weren't picked are read from the text, and never saved", () => {
  const part = trick(`
    @var n = rand(2, 9)
    @textquestion What is the GCF of {n} and {n * 5}?
    @textquestion What is the GCD of {n} and {n * 5}?
    @var more = n * 5
    @read gcd(n, more) with name = "GCF" if "GCF" in question else "GCD"
    @answer {n}
    @way
    @step The {name} is {n}.
  `);
  for (let i = 0; i < 40; i++) {
    const { problem: asked, made } = new Generator(part).generate();
    same(Object.keys(made!.numbers), ["n", "more"]);
    const name = asked.question.includes("GCF") ? "GCF" : "GCD";
    for (const numbers of [made, undefined])
      same(
        solve({ parts: [part] }, { ...asked, made: numbers })![0].do,
        `The ${name} is ${made!.numbers.n}.`,
      );
  }
});

Deno.test("saved numbers are used in the order of the question", () => {
  const part = trick(`
    @var a = rand(20, 30)
    @var b = rand(31, 40)
    @question {a} \\times {b}
    @question {b} \\times {a}
    @read times(a, b)
    @answer {a * b}
    @way
    @step First {a}, then {b}.
  `);
  for (let i = 0; i < 40; i++) {
    const { problem: asked, made } = new Generator(part).generate();
    const [first, second] = asked.question.match(/\d+/g)!;
    same(
      solve({ parts: [part] }, { ...asked, made })![0].do,
      `First ${first}, then ${second}.`,
    );
  }
});

Deno.test("another part goes on where one can't read or has no way for a text", () => {
  const parts = [
    // There is no fifth number.
    trick("@read times(a, b) with c = numbers[4]\n@answer {a * b}\n@way\n@step No.", "far"),
    trick("@read times(a, b)\n@answer {a * b / (a - a)}\n@way\n@step No.", "broken"),
    trick("@read times(a, b)\n@answer {a * b}\n@way a > 100\n@step No.", "large"),
    trick("@read times(a, 9)\n@answer {a * 9}\n@way\n@step Ten times, less one.", "nine"),
  ];
  same(solve({ parts }, problem("$6 \\times 9$", "$54$"))![0].do, "Ten times, less one.");
  same(solve({ parts }, problem("$6 \\times 8$", "$48$")), null);
});
