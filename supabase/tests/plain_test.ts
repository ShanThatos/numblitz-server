// The plain questions of a test: warm-ups, fractions and estimates, and how to work them out.

import { isGoodEstimate, KINDS, makeEstimateQuiz, makeEstimates, PAGES } from "../functions/contest/estimate.ts";
import {
  MATH_LENGTH,
  type Question,
  TEST_LENGTH,
  type TestKind,
} from "../functions/contest/build.ts";
import { withChoices } from "../functions/contest/choices.ts";
import { makeFractions } from "../functions/contest/fractions.ts";
import { isCorrectAnswer } from "../functions/contest/grade.ts";
import { solvePlain, solveQuizEstimate } from "../functions/contest/plain.ts";
import { makeWarmups } from "../functions/contest/warmup.ts";
import { secureRandomInt } from "../functions/problems/random.ts";
import type { Step } from "../functions/problems/steps.ts";

const RUNS = 1000;
const LEVELS = ["elementary", "middle"] as const;

const ok = (value: unknown, message = "failed") => {
  if (!value) throw new Error(message);
};
const near = (a: number, b: number, tolerance = 1e-9) =>
  Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b));

/** The value of a formula. This has nothing to do with the code that made it. */
const value = (tex: string): number => {
  const sum = tex
    .replace(
      /1\^2 \+ 2\^2 \+ 3\^2 \+ \\dots \+ (\d+)\^2/,
      (_, n) => `${Array.from({ length: +n }, (_, i) => (i + 1) ** 2).reduce((a, b) => a + b)}`,
    )
    .replace(/(\d+)\\%\\text\{ of \}(\d+)/g, "$1 / 100 * $2")
    .replace(/(\d)\\pi/g, "$1 * \\pi")
    .replace(/\\pi/g, "Math.PI")
    .replace(/\be\b/g, "Math.E")
    .replace(/\\sqrt\{(\d+)\}/g, "Math.sqrt($1)")
    .replace(/\\sqrt\[3\]\{(\d+)\}/g, "Math.cbrt($1)")
    .replace(
      /(\d*)\\frac\{([^{}]+)\}\{([^{}]+)\}/g,
      (_, n, a, b) => `(${n || 0} + (${a}) / (${b}))`,
    )
    .replaceAll("\\times", "*")
    .replaceAll("\\div", "/")
    .replace(/\^(\d+)/g, "**$1");
  ok(/^[\d.+\-*/() ]+$/.test(sum.replace(/Math\.(PI|E|sqrt|cbrt)/g, "")), tex);
  return Function(`return ${sum}`)() as number;
};

/** Everything worked out again from the words. */
const WORDS: [RegExp, (...numbers: number[]) => number][] = [
  [/^What is \$(\d+(?:\.\d+)?)\\%\$ of \$(\d+)\$\?$/, (p, n) => p * n / 100],
  [/^What is the cube root of \$(\d+)\$\?$/, (n) => n ** (1 / 3)],
  [
    /^What is the cube root of \$(\d+)\$ times the square root of \$(\d+)\$\?$/,
    (n, m) => n ** (1 / 3) * m ** .5,
  ],
  [
    /^(?:Mia|Leo|Ava|Omar|Ruby|Theo|Nora|Luis) earns \$(\d+\.\d\d)\$ dollars an hour\. About how many dollars does \w+ earn in \$(\d+)\$ hours\?$/,
    (a, b) => a * b,
  ],
  [
    /^(?:A|One) [a-z ]+ \$([\d.]+)\$ [a-z ]+\. About how many [a-z ]+ \$(\d+)\$ [a-z ]+\?$/,
    (a, b) => a * b,
  ],
  [/^What is the area of a circle with a radius of \$(\d+)\$\?$/, (r) => Math.PI * r ** 2],
  [/^What is the circumference of a circle with a diameter of \$(\d+)\$\?$/, (d) => Math.PI * d],
  [
    /^What is the surface area of a sphere with a radius of \$(\d+)\$\?$/,
    (r) => 4 * Math.PI * r ** 2,
  ],
  [
    /^What is the volume of a sphere with a radius of \$(\d+)\$\?$/,
    (r) => 4 * Math.PI * r ** 3 / 3,
  ],
  [
    /^What is the volume of a box that is \$(\d+)\$ inches long, \$(\d+)\$ inches wide and \$(\d+)\$ inches high\?$/,
    (a, b, c) => a * b * c,
  ],
  // Four triangles with the base and the height of Pythagoras.
  [
    /^What is the surface area of a regular tetrahedron with edges of \$(\d+)\$\?$/,
    (a) => 4 * a * Math.hypot(a, 0) * Math.sqrt(1 - 1 / 4) / 2,
  ],
  [
    /^How long is the inner diagonal of a cube with edges of \$(\d+)\$\?$/,
    (a) => Math.hypot(a, a, a),
  ],
  [
    /^What is the height of an equilateral triangle with sides of \$(\d+)\$\?$/,
    (a) => Math.sqrt(a * a - (a / 2) ** 2),
  ],
  [/^What is the area of a square with a diagonal of \$(\d+)\$\?$/, (d) => (d / Math.SQRT2) ** 2],
];
const IN_ONE: Record<string, number> = {
  "feet in miles": 5280,
  "yards in miles": 1760,
  "inches in miles": 63360,
  "ounces in pounds": 16,
  "fluid ounces in gallons": 128,
  "square inches in square feet": 144,
  "cubic inches in gallons": 231,
  "hours in days": 24,
  "minutes in days": 1440,
  "hours in years of 365 days": 8760,
  "seconds in hours": 3600,
};

const answerTo = (question: string): number => {
  const formula = /^\$([^$]+)\$$/.exec(question)?.[1];
  if (formula) return value(formula);
  const [, small, n, large] =
    /^About how many ([a-z ]+) are in \$(\d+)\$ ([a-z\d ]+)\?$/.exec(question) ?? [];
  if (small) return IN_ONE[`${small} in ${large}`] * +n;
  for (const [pattern, solve] of WORDS) {
    const numbers = pattern.exec(question)?.slice(1).map(Number);
    if (numbers) return solve(...numbers);
  }
  throw new Error(`can't read ${question}`);
};

const inner = (text: string) => {
  ok(/^\$[^$]+\$$/.test(text), text);
  return text.slice(1, -1);
};

/** Every side of an = is the same, and of an ≈ about the same. */
const checkSteps = (question: string, steps: Step[]) => {
  ok(steps.length <= 4, `too many steps for ${question}`);
  for (const { do: words, math } of steps) {
    ok(
      /^(\d|[A-Zπ√])/.test(words) && /[.?]$/.test(words) &&
        !/undefined|NaN|\$|\.\d{5}|  /.test(words),
      `${question}: ${words}`,
    );
    ok(math.length, `${question}: "${words}" has no work`);
    for (const line of math.map(inner)) {
      const [, all, by, times, rest] =
        /^(\d+) \\div (\d+) = (\d+)\\text\{ R\}(\d+)$/.exec(line)?.map(Number) ?? [];
      if (by) {
        ok(all === by * times + rest && rest < by, line);
        continue;
      }
      ok(!/undefined|NaN|\d{3}\.\d{4}|\.\d{6}|(^|[^\d])0\.\d/.test(line), `${question}: ${line}`);
      const groups = line.split(" ≈ ").map((group) => group.split(" = ").map(value));
      for (const group of groups) {
        for (const x of group) ok(near(x, group[0]), `${question}: ${line}`);
      }
      groups.slice(1).forEach((group, i) =>
        ok(near(group[0], groups[i][0], line.includes("^") ? .15 : .1), `${question}: ${line}`)
      );
      ok(
        line.includes("=") || line.includes("≈") || line.startsWith("\\frac"),
        `${question}: ${line}`,
      );
    }
  }
};
const resultOf = (steps: Step[]) => {
  if (steps.at(-1)!.do.startsWith("What times")) {
    return value(inner(steps.at(-1)!.math[0]).split(" ")[0]);
  }
  const sides = inner(steps.at(-1)!.math.at(-1)!).split(/ [=≈] /);
  return value(sides.at(-1)!);
};

Deno.test("every estimate has a true answer, room for it, and steps that lead there", () => {
  const seen = new Map<unknown, Set<string>>();
  for (const level of LEVELS) {
    for (const kind of new Set(KINDS[level].flat())) {
      const questions = seen.get(kind) ?? new Set();
      for (let i = 0; i < RUNS; i++) {
        const { question, exact } = kind((low, high) => low + secureRandomInt(high - low + 1));
        questions.add(question);
        ok(near(answerTo(question), exact, 1e-9), `${question} isn't ${exact}`);
        const [lowest, highest] = [Math.ceil(exact * .95), Math.floor(exact * 1.05)];
        ok(highest - lowest >= 2, `${question}: only ${lowest} to ${highest}`);
        ok(isGoodEstimate(Math.round(exact), exact));
        const steps = solvePlain({ name: "estimate", question, exact });
        // Rounding and adding is plain schoolwork.
        if (/^\$\d+( [+-] \d+)+\$$/.test(question)) {
          ok(!steps, question);
          continue;
        }
        ok(steps, `no steps for ${question}`);
        checkSteps(question, steps!);
        ok(isGoodEstimate(resultOf(steps!), exact), `${question}: ${resultOf(steps!)}`);
      }
      seen.set(kind, questions);
    }
  }
  for (const [, questions] of seen) ok(questions.size >= 7, `only ${[...questions].join()}`);
});

Deno.test("an estimate goes the way that a person would", () => {
  const cases: [question: string, exact: number, line: string][] = [
    ["$33.333 \\times 231$", 7700, "$231 \\div 3 = 77$"],
    ["$142857 \\times 63$", 142857 * 63, "$9 \\times 1000000 = 9000000$"],
    ["$356 \\times 1429$", 1429 * 356, "$50 \\times 10000 = 500000$"],
    ["$428571 \\times 56$", 428571 * 56, "$8 \\times 3 = 24$"],
    ["$8333 \\times 72$", 8333 * 72, "$60 \\times 10000 = 600000$"],
    ["$30 \\times e^2$", 30 * Math.E ** 2, "$30 \\times 7.4 = 222$"],
    ["$20820 \\div 25$", 832.8, "$208 \\times 4 = 832$"],
    ["$34218 \\div 44$", 34218 / 44, "$35200 \\div 44 = 800$"],
    ["$115^2$", 13225, "$120 \\times 110 = 13200$"],
    ["What is $24.98\\%$ of $27900$?", .2498 * 27900, "$27900 \\div 4 ≈ 28000 \\div 4 = 7000$"],
    ["$101 \\times \\sqrt{52900}$", 23230, "$101 \\times 230 ≈ 100 \\times 230 = 23000$"],
    ["$96^3 \\div 24^2$", 96 ** 3 / 24 ** 2, "$96^3 \\div 24^2 = 4^2 \\times 96$"],
    ["$71^3 \\div 70^2$", 71 ** 3 / 70 ** 2, "$71^3 \\div 70^2 ≈ 71^3 \\div 71^2 = 71$"],
    ["$12^4$", 20736, "$140 \\times 150 = 21000$"],
    // Contests that were made before the formula still have the words.
    [
      "What is the cube root of $3567$ times the square root of $3567$?",
      Math.cbrt(3567) * Math.sqrt(3567),
      "$15 \\times 60 = 900$",
    ],
  ];
  for (const [question, exact, line] of cases) {
    const lines = solvePlain({ name: "estimate", question, exact })!.flatMap((x) => x.math);
    ok(lines.includes(line), `${question}: ${lines.join(" ; ")}`);
  }
});

Deno.test("a test has eight estimates at their places, and no kind twice", () => {
  for (const level of LEVELS) {
    for (const kinds of KINDS[level]) ok(new Set(kinds).size > 3);
    for (let i = 0; i < RUNS; i++) {
      const estimates = makeEstimates(level, secureRandomInt);
      ok(estimates.map(([place]) => place).join() === "10,20,30,40,50,60,70,80");
      for (const [, x] of estimates) {
        ok(x.name in PAGES || x.question.startsWith("$1^2 + 2^2"), x.question);
        ok(x.format === "number" && !x.choices);
        ok(x.answer === `$${Math.round(x.exact!)}$`);
      }
    }
  }
});

Deno.test("the quiz of each page has new questions, each with steps", () => {
  for (const [page, kinds] of Object.entries(PAGES)) {
    for (let i = 0; i < 20; i++) {
      const quiz = makeEstimateQuiz(page, 50, secureRandomInt);
      ok(quiz.length === 50 && new Set(quiz.map(({ question }) => question)).size === 50, page);
      for (const problem of quiz) {
        const { name, question, answer, exact } = problem;
        ok(name === page && answer === `$${Math.round(exact)}$`);
        const [solution] = solveQuizEstimate(problem, "The page") ?? [];
        ok(solution?.name === "The page", `no steps for ${question}`);
        checkSteps(question, solution!.steps);
        ok(isGoodEstimate(resultOf(solution!.steps), exact), question);
      }
    }
    // One page for each kind, so that a test knows which one to link to.
    for (const kind of kinds)
      ok(Object.values(PAGES).filter((others) => others.includes(kind)).length === 1);
  }
  ok(!solveQuizEstimate({ question: "$387 \\times 62$", answer: "$1$" }));
  ok(!solveQuizEstimate({ question: "$387 \\times 62$", answer: "B" }));
});

const checkPlain = (asked: Question) => {
  const { question, answer, format, units, any_form } = asked;
  const text = inner(answer);
  ok(near(value(text), answerTo(question)), `${question} isn't ${answer}`);
  ok(isCorrectAnswer(answer, asked));
  ok(!/^0\.|\.\d*0$|\.$|^-0/.test(text), `${question}: ${answer}`);
  ok(!/(^|[^\d.])0?\.\d*0($|[^\d])|(^|[^\d])0\./.test(inner(question)), question);
  const [, whole, top, bottom] = /^-?(\d*)\\frac\{(\d+)\}\{(\d+)\}$/.exec(text) ?? [];
  if (bottom) {
    for (let i = 2; i <= +bottom; i++) {
      ok(+top % i || +bottom % i, `${answer} isn't in lowest terms`);
    }
    ok(+top < +bottom, `${question}: ${answer}`);
    ok(format === (whole ? "mixed" : "fraction") && (units === "(mixed number)") === !!whole);
    ok(any_form === !whole || any_form === false);
  } else if (text.includes(".")) ok(format === "decimal", question);
  else ok(["number", "decimal"].includes(format), question);

  const steps = solvePlain(asked, "choices");
  ok(steps, `no steps for ${question}`);
  checkSteps(question, steps!);
  ok(near(resultOf(steps!), answerTo(question)), `${question}: ${steps!.at(-1)!.math}`);
  ok(
    inner(steps!.at(-1)!.math.at(-1)!).endsWith(`= ${text}`) ||
      inner(steps!.at(-1)!.math.at(-1)!).includes(`${text} `) || format === "number" ||
      steps!.at(-1)!.do.startsWith("What"),
    `${question}: ${steps!.at(-1)!.math}`,
  );
  // The steps shown are the same ones, or none.
  const shown = solvePlain(asked);
  ok(!shown || JSON.stringify(shown) === JSON.stringify(steps));
  ok(solvePlain(asked, "general math") === null);
};

Deno.test("every warm-up has a true answer, and steps that lead there", () => {
  for (const test of ["elementary", "middle", "math", "elementary_math"] as TestKind[]) {
    const isMath = test.endsWith("math");
    for (let i = 0; i < RUNS; i++) {
      const warmups = makeWarmups(test, secureRandomInt);
      const places = warmups.map(([place]) => place);
      ok(
        new Set(places).size === places.length &&
          Math.max(...places) <= (isMath ? MATH_LENGTH : TEST_LENGTH),
      );
      for (const [, asked] of warmups) {
        checkPlain(asked);
        if (!isMath) continue;
        const steps = solvePlain(asked, "choices");
        const { choices, answer } = withChoices(asked, steps, secureRandomInt) ?? {};
        ok(choices && new Set(choices).size === 5, `no choices for ${asked.question}`);
        ok(choices!["ABCDE".indexOf(answer!)] === asked.answer, asked.question);
      }
    }
  }
});

Deno.test("plain fractions and decimals keep to their places", () => {
  for (const level of LEVELS) {
    const early = new Set(makeWarmups(level, secureRandomInt).map(([place]) => place));
    for (let i = 0; i < RUNS; i++) {
      const asked = makeFractions(level, secureRandomInt);
      const places = asked.map(([place]) => place);
      ok(new Set(places).size === places.length);
      ok(places.every((x) => x % 10 && !early.has(x) && x < TEST_LENGTH), places.join());
      for (const [, x] of asked) checkPlain(x);
    }
  }
});
