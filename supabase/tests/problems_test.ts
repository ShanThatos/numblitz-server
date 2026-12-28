// Run with: deno test --allow-run --allow-env supabase/tests
// Needs the packages in requirements-dev.txt. Set PYTHON if `python` is not the one that has them.

import { deepStrictEqual as same, ok, throws } from "node:assert/strict";
import {
  Generator,
  generateQuiz,
  groupOf,
  hasFigure,
  type Problem,
  type QuizProblem,
  type Trick,
} from "../functions/problems/generator.ts";
import { compileExpression, GLOBALS, newVars, show } from "../functions/problems/language.ts";
import { Num } from "../functions/problems/number.ts";
import { secureRandomInt } from "../functions/problems/random.ts";

const trick = (code: string, format = "auto"): Trick => ({
  name: "test",
  code,
  format,
  units: "",
  rtl: false,
});

/** The same stream as in reference.py. */
const stream = (seed: number) => {
  let state = BigInt(seed);
  return (n: number) => {
    state = (state * 1103515245n + 12345n) % 2n ** 31n;
    return Number(state >> 8n) % n;
  };
};

/** The Python engine makes no drawings. */
const undrawn = ({ figure: _, made: __, ...problem }: QuizProblem) => problem;

Deno.test("makes the same problems as the Python engine", async (t) => {
  const { stdout, stderr, success } = await new Deno.Command(
    Deno.env.get("PYTHON") ?? "python",
    { args: [new URL("reference.py", import.meta.url).pathname] },
  ).output();
  ok(success, new TextDecoder().decode(stderr));
  const expected: Record<
    string,
    { tricks: Trick[]; problems: Problem[]; quizzes: Problem[][] }
  > = JSON.parse(new TextDecoder().decode(stdout));

  ok(Object.keys(expected).length > 5);
  for (const [name, { tricks, problems, quizzes }] of Object.entries(expected)) {
    await t.step(name, () => {
      problems.forEach((problem, i) =>
        same(undrawn(new Generator(tricks[0], stream(i + 1)).generate().problem), problem));
      quizzes.forEach((quiz, i) => same(generateQuiz(tricks, 20, stream(i + 1)).map(undrawn), quiz));
    });
  }
});

Deno.test("says when a question leaves the form of its answer open", () => {
  const make = (format: string, units: string, answer = "1\\frac{1}{2}") =>
    new Generator({ ...trick(`@question ?\n@answer ${answer.replace(/[{}]/g, "$&$&")}`, format), units })
      .generate().problem.any_form;
  same(make("auto", ""), true);
  same(make("auto", "%"), true);
  same(make("auto", "", "3"), true);
  same(make("mixed", "feet"), true);
  same(make("mixed", "(mixed number)"), false);
  same(make("number", "", "3"), false);
  same(make("money", "", "3.00"), false);
  throws(() => new Generator(trick("@question ?\n@answer 3\n@format cents")).generate());
});

Deno.test("works out expressions", () => {
  const cases: [string, string][] = [
    ["1 / 3 + 1 / 6", "\\frac{1}{2}"],
    ["-2 ** 2", "-4"],
    ["-7 // 2", "-4"],
    ["-7 % 3", "2"],
    ["1 < 2 < 3 and not 3 < 2", "True"],
    ["sum(x * y for x in range(3) for y in range(4) if x != y)", "13"],
    ["[1, *range(5, 8)][-1]", "7"],
    ["{2: (5, 6)}[2][1]", "6"],
    ["lcm(4, 6) if 3 in (1, 3) else gcd(4, 6)", "12"],
    ["convert_base(convert_base(10, 2), 2, 10)", "10"],
    ["a2r(1994)", "MCMXCIV"],
    ["join([x for x in range(9)][2:-3], ', ')", "2, 3, 4, 5"],
    ["join([1, 2, 3][:1] + [4, 5][1:] + [6][:], '-')", "1-5-6"],
    ['"abcdef"[1:3] + str((7, 8, 9)[1:][0])', "bc8"],
    ["join(sorted(sample([4, 5, 6], 3)), '')", "456"],
    ["len(sample(range(20), 5))", "5"],
    ['f"{[1200, 5][:1][0]:comma} and {5 / 2:money}"', "1,200 and 2.50"],
    ['f"{7 / 4:fraction}"', "\\frac{7}{4}"],
  ];
  for (const [source, expected] of cases) {
    const value = compileExpression(source)({ vars: newVars(GLOBALS), random: secureRandomInt });
    same(show(value), expected, source);
  }
});

Deno.test("shows numbers in each format", () => {
  const cases: [Num, string, string][] = [
    [new Num(-7, 4), "", "-1\\frac{3}{4}"],
    [new Num(1, 8), "decimal", ".125"],
    [new Num(2, 3), "decimal:2", ".67"],
    [new Num(1, 6), "decimal:r", ".1\\overline{6}"],
    [new Num(100, 7), "decimal:r", "14.\\overline{285714}"],
    // The digit 2 repeats, but the decimal does not.
    [new Num(9, 40), "decimal:r", ".225"],
    [new Num(0), "decimal", "0"],
    [new Num(-30), "decimal", "-30"],
    [new Num(-5, 4), "decimal", "-1.25"],
    // Every digit is shown, however many there are.
    [new Num(1, 2048), "decimal", ".00048828125"],
    [new Num(1n, 10n ** 30n), "decimal", `.${"0".repeat(29)}1`],
    [new Num(1, 17), "decimal:r", ".\\overline{0588235294117647}"],
    [new Num(-1, 2048), "decimal:3", "0"],
    [new Num(-1, 8), "decimal:2", "-.13"],
    [new Num(1999, 1000), "decimal:2", "2"],
    [new Num(5, 2), "decimal:0", "3"],
    [new Num(999), "comma", "999"],
    [new Num(-1234567), "comma", "-1,234,567"],
    [new Num(8), "money", "8.00"],
    [new Num(4, 25), "money", ".16"],
    [new Num(-1, 20), "money", "-.05"],
    [new Num(2469, 2), "money", "1234.50"],
  ];
  for (const [number, spec, expected] of cases) same(number.format(spec), expected);
});

Deno.test("fails instead of rounding a decimal without being asked", () => {
  throws(() => new Num(1, 3).format("decimal"), /never ends/);
  // The 96 digits of 1/97 still fit.
  same(new Num(1, 97).format("decimal:r").length, ".\\overline{}".length + 96);
  throws(() => new Num(1, 103 * 107).format("decimal:r"), /too many digits/);
  for (const spec of ["decimal:x", "decimal:3r", "decimal:r3", "money", "comma"]) throws(() => new Num(1, 8).format(spec));
});

Deno.test("cannot reach anything outside the trick language", () => {
  for (const source of ["constructor", "Deno", "__proto__", "toString", "eval(1)", "(1).constructor"]) {
    throws(() => compileExpression(source)({ vars: newVars(GLOBALS), random: secureRandomInt }), source);
  }
  throws(() => new Generator(trick("@constructor 1")));
});

Deno.test("does not repeat problems in a quiz", () => {
  const code = '@var x = rand(20)\n@question {x}\n@answer {x}\n@key ["x", x]';
  const quiz = generateQuiz([trick(code)], 15);
  same(new Set(quiz.map((p) => p.question)).size, 15);
});

Deno.test("skips an unlucky attempt instead of failing the quiz", () => {
  let skipped = 0;
  const code = "@var x = rand(3)\n@question {x}\n@answer {6 / x}";
  same(generateQuiz([trick(code)], 50, undefined, () => skipped++).length, 50);
  ok(skipped > 0);
});

Deno.test("gives up on a trick that can never work", () => {
  throws(() => generateQuiz([trick("@condition 1 == 2\n@question 1\n@answer 1")], 1));
});

Deno.test("gives the numbers of a problem only with its drawing", () => {
  const code = `@var a = rand(3, 60)
@textquestion What is the area?
@given a
@answer {a * 4}`;
  const drawn = trick(`${code}\n@drawing A rectangle, {a} by 4.\n@draw dot (0, 0)`);
  const quiz = generateQuiz([drawn], 20);
  ok(quiz.every(({ made, figure }) => figure!.about === `A rectangle, ${made!.numbers.a} by 4.`));
  // The words are always the same, so the drawing tells the problems apart.
  same(new Set(quiz.map(({ figure }) => figure!.about)).size, 20);
  ok(generateQuiz([trick(code)], 1).every((problem) => !("made" in problem)));
});

Deno.test("reads groups", () => {
  same(groupOf("@group\none\ntwo"), ["one", "two"]);
  same(groupOf("@question 1"), null);
});

Deno.test("draws with the numbers of the problem", () => {
  const draw = (lines: string) =>
    new Generator(trick(`@var a = rand(3, 9)
@question What is the area?
@given a
@answer {a * 4}
${lines}`)).generate().problem;
  const { figure, answer } = draw(`@drawing A rectangle, {a} cm by 4 cm.
@draw size 9, 5
@draw outline (0, 0), (a, 0), (a, 4), (0, 4)
@draw each side [((0, 0), (a, 0), f"{a} cm"), ((a, 0), (a, 4), "4 cm")]
@draw each dot []
@draw ring ("from", (0, 0), 90, 2)
@draw shaded [(0, 0), (1, 0), (0, 1)], ("circle", (2, 2), 1 / 2)
@draw name ("meet", (0, 0), 0, (2, 1), 90), "P", 45`);
  const a = Number(answer.replaceAll("$", "")) / 4;
  same(figure, {
    about: `A rectangle, ${a} cm by 4 cm.`,
    size: [9, 5],
    items: [
      { type: "outline", points: [[0, 0], [a, 0], [a, 4], [0, 4]] },
      { type: "side", points: [[0, 0], [a, 0]], text: `${a} cm` },
      { type: "side", points: [[a, 0], [a, 4]], text: "4 cm" },
      { type: "dot", at: [0, 2], open: true },
      { type: "shaded", loops: [[[0, 0], [1, 0], [0, 1]], { center: [2, 2], radius: 0.5 }] },
      { type: "name", at: [2, 0], text: "P", toward: 45 },
    ],
  });
  const turned = draw(`@drawing A line, a circle and a letter.
@draw turn 90
@draw line (1, 0), (3, 2)
@draw circle (0, 2), 1
@draw arc (0, 0), 1, 0, 45
@draw name (1, 0), "P", 45`).figure;
  same(turned, {
    about: "A line, a circle and a letter.",
    items: [
      { type: "line", points: [[0, 1], [-2, 3]] },
      { type: "circle", center: [-2, 0], radius: 1 },
      { type: "arc", center: [0, 0], radius: 1, from: 90, to: 135 },
      { type: "name", at: [0, 1], text: "P", toward: 135 },
    ],
  });
  ok(!("figure" in draw("")));
  ok(hasFigure(trick("@draw dot (0, 0)")) && !hasFigure(trick("@question Draw it")));

  throws(() => draw("@draw spiral (0, 0)"), /cannot draw/);
  const refused = (lines: string, why: RegExp) =>
    throws(() => draw(lines), (error: Error) => why.test(String(error.cause)));
  refused("@draw dot (0, 0)", /both @draw and @drawing/);
  refused("@drawing Nothing.", /both @draw and @drawing/);
  refused("@draw line (0, 0)", /too few/);
  refused("@draw dot (1, 2, 3)", /two numbers/);
  refused('@draw text (0, 0), ""', /needs text/);
  refused("@draw each dot [[(i, 0)] for i in range(201)]", /too much/);
});
