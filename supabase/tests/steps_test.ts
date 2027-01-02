import { deepStrictEqual as same, ok, throws } from "node:assert/strict";
import { Generator, type Trick } from "../functions/problems/generator.ts";
import { methodsOf, namesOf, solve as solveAll, trySolve } from "../functions/problems/steps.ts";

const trick = (code: string, name = "test"): Trick => ({ name, code, format: "auto", units: "", rtl: false });
const byTrick = (...codes: string[]) => ({ parts: codes.map((code) => trick(code)) });

const TIMES_12 = String.raw`
  @read times(a, 12)
  @answer {a * 12}

  @way a < 10
  @step Know it by heart.
  @math ${"$"}{a} \times 12 = {a * 12}$

  @way
  @var ten = a * 10
  @var two = a * 2
  @step Split 12 into 10 and 2.
  @lines [f"${"$"}{a} \\times {x} = {a * x}$" for x in [10, 2]]
  @step {"Nothing to add." if two == 0 else ""}
  @step Add.
  @math ${"$"}{ten} + {two} = {ten + two}$
  @math {"Look: it ends in 0." if (ten + two) % 10 == 0 else ""}
  @sofar [{ten + two}]
`;
const FROM_TEN = "@read convert(n, 10, b)\n@answer {convert_base(n, b)}\n@way\n@step From 10 to {b}.";
const TO_TEN = "@read convert(n, b, 10)\n@answer {convert_base(str(n), b, 10)}\n@way\n@step From {b} to 10.";
const solve = (...x: Parameters<typeof solveAll>) => {
  const solutions = solveAll(...x);
  return solutions && solutions[0].steps;
};
const problem = (question: string, answer: string, units = "") => ({ question, answer, units });

Deno.test("works out a problem with the first way that fits", () => {
  same(solve(byTrick(TIMES_12), problem("$7 \\times 12$", "$84$")), [
    { do: "Know it by heart.", math: ["$7 \\times 12 = 84$"] },
  ]);
  same(solve(byTrick(TIMES_12), problem("$12 \\times 34$", "$408$")), [
    { do: "Split 12 into 10 and 2.", math: ["$34 \\times 10 = 340$", "$34 \\times 2 = 68$"] },
    { do: "Add.", math: ["$340 + 68 = 408$"], soFar: "[408]" },
  ]);
});

Deno.test("names the trick, and shows another way beside it", () => {
  const start = "@read times(a, b)\n@answer {a * b}\n@way\n";
  const names = (way: string, title?: string) =>
    solveAll({ title, ...byTrick(start + way) }, problem("$7 \\times 12$", "$84$"))
      ?.map(({ name, steps }) => [name, steps.length]);
  same(names("@step Go."), [[undefined, 1]]);
  same(names("@step Go.", "Times 12"), [["Times 12", 1]]);
  same(names("@name\n@step Go.", "Times 12"), [[undefined, 1]]);
  const both = '@step Split it.\n@step Add.\n@name {f"Easier here: {a} × {b}"}\n@step {"" if b > 12 else "Know it."}';
  same(names(both, "Times 12"), [["Times 12", 2], ["Easier here: 7 × 12", 1]]);
  same(names(both.replace("b > 12", "b > 11"), "Times 12"), [["Times 12", 2]]);
});

Deno.test("reads a base that stands in the units", () => {
  const words = (...x: Parameters<typeof problem>) => solve(byTrick(FROM_TEN, TO_TEN), problem(...x))?.[0].do;
  same(words("$156$", "$312$", "(base 7)"), "From 10 to 7.");
  same(words("$1011_{2}$", "$11$", "(base 10)"), "From 2 to 10.");
});

Deno.test("a form that is asked for doesn't change the question", () => {
  const steps = solve(byTrick(TIMES_12), problem("$7 \\times 12$", "$84$", "(fraction)"));
  same(steps?.[0].do, "Know it by heart.");
});

Deno.test("a way can use the problem's own text", () => {
  const code = String.raw`
    @read equation(A, B, C, D) with first = numbers[0], unit = units, inside = "(" in question
    @answer {(D - B) / A}
    @way inside
    @step Divide by {first}, outside the brackets{" of " + unit if unit else ""}.
    @way
    @step Take away {B}.
  `;
  const words = (...x: Parameters<typeof problem>) => solve(byTrick(code), problem(...x))?.[0].do;
  same(words("If $4(x + 3) = 32$, what is $x$?", "$5$"), "Divide by 4, outside the brackets.");
  same(words("If $4(x + 3) = 32$, what is $x$?", "$5$", "cm"), "Divide by 4, outside the brackets of cm.");
  same(words("If $4x + 12 = 32$, what is $x$?", "$5$"), "Take away 12.");
});

Deno.test("shows no steps without the right answer, or when no way fits", () => {
  same(solve(byTrick(TIMES_12), problem("$7 \\times 12$", "$85$")), null);
  same(solve(byTrick(TIMES_12), problem("$7 \\times 13$", "$91$")), null);
  same(solve(byTrick(TIMES_12), problem("Hello", "$91$")), null);
  same(trySolve(undefined, problem("$7 \\times 12$", "$84$")), null);
});

Deno.test("a mistake in the steps gives none", () => {
  const error = console.error;
  console.error = () => {};
  for (const line of ["@math Before a step.", "@stepp Typo.", "@step {c}", "@step {rand(1, 9)}"]) {
    same(
      trySolve(byTrick(`@read times(a, b)\n@answer {a * b}\n@way\n${line}`), problem("$7 \\times 12$", "$84$")),
      null,
    );
  }
  console.error = error;
});

Deno.test("a multiple choice question is worked out to the choice itself", () => {
  const way = String.raw`
    @read times(a, b) with count = len(choices)
    @answer {a * b}
    @way
    @step Multiply. {count} choices.
    @math ${"$"}{a} \times {b} = {a * b}$
  `;
  const asked = { question: "$7 \\times 12$", units: "", choices: ["$74$", "$84$"] };
  const steps = [{ do: "Multiply. 2 choices.", math: ["$7 \\times 12 = 84$"] }];
  same(solve(byTrick(way), { ...asked, answer: "B" }), steps);
  for (const answer of ["A", "C", "", "$84$"]) same(solve(byTrick(way), { ...asked, answer }), null);
  same(solve(byTrick(way), { ...asked, choices: null, answer: "B" }), null);
});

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
  same(from(18), null);
  same(from(18, {}, "choices")?.[0].do, "Halve 18, and write a zero.");
  same(from(24, { answer: "$121$" }), null);

  const made = { by: "test", numbers: { n: 24 } };
  same(from(24, { made, question: "?" }), from(24));
  const { warn } = console;
  console.warn = () => {};
  for (const old of [{ by: "test", numbers: { x: 24 } }, { by: "gone", numbers: { n: 24 } }]) {
    same(from(24, { made: old }), from(24));
  }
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
    same(solve({ parts: [part] }, asked), null);
  }
  same([...seen].sort(), ["# of #.", "# times # and # and #."]);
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
    solve({
      parts: [trick(`@var a = 1\n@textquestion ?\n@given a\n${text}\n@answer {a * 2}\n@way\n@step Double {a}.`)],
    }, problem(question, "$12$"))?.[0].do;
  same(words("@text Double ${a}$ (it is {a}).", "Double $6$ (it is 6)."), "Double 6.");
  same(words("@text Double ${a}$ (it is {a}).", "Double $6$ (it is 7)."), undefined);
  same(words("@text Double ${a}$ (it is {a}).", "Double $6$ (it is 6)!"), undefined);
  same(words("@text Double $x^{{{a}}}$.", "Double $x^{6}$."), "Double 6.");
});

Deno.test("what stands below @read knows only its numbers", () => {
  const make = (lines: string) => () => new Generator(trick(`@var n = rand(2, 9)\n@var why = 3\n${lines}`)).generate();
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

Deno.test("a group has the ways of its parts", () => {
  const all = [HALVES, trick("@group test other", "all"), trick("@question 1\n@answer 1", "other")];
  const methods = methodsOf(new Map(all.map((x) => [x.name, x])), "all");
  same(methods.parts.map(({ name }) => name), ["test"]);
  same(solve(methods, problem("$5 \\times 40$", "$200$"))?.[0].do, "Halve the tens.");
  same(solve(methods, problem("$5 \\times 12$", "$60$")), null);
  same(solve(methods, problem("$7 \\times 12$", "$84$")), null);
});

Deno.test("a way is named after the section of its topic's page", () => {
  const times = trick(
    "@read times(a, b)\n@answer {a * b}\n@way b == 111\n@section by_111\n@step Go.\n@way\n@step Go.",
    "times",
  );
  const names = namesOf([{ name: "times", title: "Times 11", sections: { by_111: "Times 111" } }]);
  const methods = methodsOf(new Map([["times", times]]), "times", names);
  const nameFor = (b: number) => solveAll(methods, problem(`$23 \\times ${b}$`, `$${23 * b}$`))?.[0].name;
  same([nameFor(111), nameFor(11)], ["Times 111", "Times 11"]);
});

Deno.test("a step borrows the solution of another topic, one level deep", () => {
  const known = [
    trick(
      "@read times(a, 111)\n@answer {a * 111}\n@way\n@section by_111\n@step Add.\n@by ones {a} \\times 11 = {a * 11}",
      "elevens",
    ),
    trick("@read times(a, 11)\n@answer {a * 11}\n@way\n@step Deep.", "ones"),
  ];
  const borrow = (by: string) => {
    const user = trick(`@read times(a, 37)\n@answer {a * 37}\n@way\n@step Go.\n@by ${by}`, "user");
    const tricks = new Map([user, ...known].map((x) => [x.name, x]));
    const names = namesOf([
      { name: "user", title: "Times 37" },
      { name: "elevens", title: "Times 11", category_name: "times", sections: { by_111: "Times 111" } },
    ]);
    return solveAll(methodsOf(tricks, "user", names), problem("$54 \\times 37$", "$1998$"));
  };
  const step = { do: "Go.", math: ["$18 \\times 111 = 1998$"] };
  const how = {
    name: "Times 111",
    problem: "$18 \\times 111$",
    steps: [{ do: "Add.", math: ["$18 \\times 11 = 198$"] }],
    topic: { name: "elevens", category_name: "times", section: "by_111" },
  };
  same(borrow("elevens {a // 3} \\times 111 = {a * 37}"), [{ name: "Times 37", steps: [{ ...step, how }] }]);
  same(borrow("missing {a // 3} \\times 111 = {a * 37}"), [{ name: "Times 37", steps: [step] }]);
  same(borrow("elevens {a // 3} \\times 111 = 7")?.[0].steps[0].how, undefined);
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
    for (const numbers of [made, undefined]) {
      same(
        solve({ parts: [part] }, { ...asked, made: numbers })![0].do,
        `The ${name} is ${made!.numbers.n}.`,
      );
    }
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
    trick("@read times(a, b) with c = numbers[4]\n@answer {a * b}\n@way\n@step No.", "far"),
    trick("@read times(a, b)\n@answer {a * b / (a - a)}\n@way\n@step No.", "broken"),
    trick("@read times(a, b)\n@answer {a * b}\n@way a > 100\n@step No.", "large"),
    trick("@read times(a, b)\n@answer {a * b}\n@way\n@step {next(x for x in [1] if x > a)}", "wrong table"),
    trick("@read times(a, 9)\n@answer {a * 9}\n@way\n@step Ten times, less one.", "nine"),
  ];
  same(solve({ parts }, problem("$6 \\times 9$", "$54$"))![0].do, "Ten times, less one.");
  same(solve({ parts }, problem("$6 \\times 8$", "$48$")), null);
});
