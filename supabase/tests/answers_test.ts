import { deepStrictEqual as same, ok } from "node:assert/strict";
import { generateQuiz, Generator, type Problem, type QuizProblem } from "../functions/problems/generator.ts";
import { solve } from "../functions/problems/steps.ts";
import { seededRandom } from "./random.ts";

// Never use the engine's own math here: a mistake in it would hide itself.

const PROBLEMS = 300;

type Fraction = [top: number, bottom: number];

const isSame = ([a, b]: Fraction, [c, d]: Fraction) => same(a * d, c * b);
const plus = ([a, b]: Fraction, [c, d]: Fraction): Fraction => [a * d + c * b, b * d];
const times = ([a, b]: Fraction, [c, d]: Fraction): Fraction => [a * c, b * d];
const isLarger = ([a, b]: Fraction, [c, d]: Fraction) => a * d > c * b;

const readFraction = (latex: string): Fraction => {
  const text = latex.trim().replace(/^\$|\$$/g, "");
  const [, minus, whole, top = "0", bottom = "1"] = /^(-?)(\d+)?(?:\\frac\{(\d+)\}\{(\d+)\})?$/.exec(text) ?? [];
  ok(minus !== undefined && text, `unreadable number ${latex}`);
  const size = Number(whole ?? 0) * Number(bottom) + Number(top);
  return [minus ? -size : size, Number(bottom)];
};

const readDecimal = (latex: string): Fraction => {
  const [, whole, fixed = "", repeat] = /^\$(\d*)(?:\.(\d*)(?:\\overline\{(\d+)\})?)?\$$/.exec(latex) ?? [];
  ok(whole !== undefined, `unreadable decimal ${latex}`);
  const start: Fraction = [Number(whole + fixed), 10 ** fixed.length];
  return repeat ? plus(start, [Number(repeat), (10 ** repeat.length - 1) * 10 ** fixed.length]) : start;
};

const wholeNumbers = (text: string) => (text.match(/\d+/g) ?? []).map(Number);
const chosen = ({ choices, answer }: Problem) => choices![answer.charCodeAt(0) - "A".charCodeAt(0)];
const sidesOf = ({ question }: Problem, sign: string) => question.replaceAll("$", "").split(sign).map(readFraction);

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
const readRoman = (text: string) =>
  [...text].map((letter) => ROMAN[letter]).reduce((sum, x, i, all) => sum + (x < (all[i + 1] ?? 0) ? -x : x), 0);

interface Example {
  code: string;
  format?: string;
  check: (problem: Problem) => void;
}

const EXAMPLES: Record<string, Example> = {
  elevens: {
    format: "number",
    code: String.raw`
@var x = rand(1, 500)
@condition x != 11
@question {x} \times 11
@question 11 \times {x}
@answer {11 * x}
@key ["elevens", x]`,
    check: (problem) => {
      const [a, b] = sidesOf(problem, String.raw`\times`);
      isSame(readFraction(problem.answer), times(a, b));
      ok(a[0] !== b[0], "the condition is kept");
    },
  },
  adding_fractions: {
    format: "fraction",
    code: String.raw`
@var p = rand(1, 7) / 7
@var q = rand(1, 5) / 5
@question {p} + {q}
@answer {p + q:fraction}`,
    check: (problem) => {
      const [a, b] = sidesOf(problem, "+");
      isSame(readFraction(problem.answer), plus(a, b));
    },
  },
  repeating_decimals: {
    format: "fraction",
    code: String.raw`
@var x = rand(1, 11) / 11
@question {x:decimal:r}
@answer {x:fraction}`,
    check: ({ question, answer }) => isSame(readFraction(answer), readDecimal(question)),
  },
  bases: {
    format: "number",
    code: String.raw`
@var to = choice([3, 5, 7])
@var x = rand(10, 90)
@question {x}
@answer {convert_base(x, to)}
@units (base {to})`,
    check: ({ question, answer, units }) =>
      same(parseInt(answer.replaceAll("$", ""), wholeNumbers(units)[0]), wholeNumbers(question)[0]),
  },
  comparing: {
    format: "multiplechoice",
    code: String.raw`
@var x = rand(1, 9) / 9
@var y = rand(1, 8) / 8
@condition x != y
@var word = choice(["larger", "smaller"])
@textquestion Which is {word}, ${"$"}{x:fraction}$ or ${"$"}{y:fraction}$?
@answer {max(x, y) if word == "larger" else min(x, y):fraction}
@var both = [f"{x:fraction}", f"{y:fraction}"]
@choices both
@order both
@numchoices 2`,
    check: (problem) => {
      const asked = problem.question.match(/\$(.+?)\$/g)!;
      same(problem.choices, asked);
      const other = asked.find((x) => x !== chosen(problem))!;
      same(
        isLarger(readFraction(chosen(problem)), readFraction(other)),
        problem.question.includes("larger"),
      );
    },
  },
  finding_a_prime: {
    format: "multiplechoice",
    code: String.raw`
@textquestion Which of these is a prime number?
@answer {choice([x for x in range(30) if is_prime(x)])}
@choices [x for x in range(4, 30) if not is_prime(x)]
@choices 1`,
    check: (problem) => {
      const primes = ["2", "3", "5", "7", "11", "13", "17", "19", "23", "29"].map((x) => `$${x}$`);
      same(new Set(problem.choices).size, 5);
      same(problem.choices!.filter((x) => primes.includes(x)), [chosen(problem)]);
    },
  },
  multiples: {
    format: "number",
    code: String.raw`
@var x = rand(2, 30)
@var y = rand(2, 30)
@question {text("LCM")}({x}, {y})
@answer {lcm(x, y)}
@key ["multiples", [x, y]]`,
    check: ({ question, answer }) => {
      const [x, y] = wholeNumbers(question);
      let multiple = x;
      while (multiple % y) multiple += x;
      same(answer, `$${multiple}$`);
    },
  },
  roman_numerals: {
    format: "number",
    code: String.raw`
@var x = rand(1, 4000)
@textquestion What is {a2r(x)} as an arabic numeral?
@answer {x}`,
    check: ({ question, answer }) => same(answer, `$${readRoman(/What is (\w+) as/.exec(question)![1])}$`),
  },
  series: {
    format: "number",
    code: String.raw`
@var step = rand(2, 5)
@var terms = [step * i for i in range(1, 9)]
@question {terms[0]} + {terms[1]} + \dots + {terms[7]}
@answer {sum(terms)}`,
    check: ({ question, answer }) => {
      const [first, second, last] = wholeNumbers(question);
      let sum = 0;
      for (let term = first; term <= last; term += second - first) sum += term;
      same(answer, `$${sum}$`);
    },
  },
  prices: {
    format: "money",
    code: String.raw`
@var data = sample(range(1000, 9000, 25), 5)
@var ends = data[:1] + data[-1:]
@textquestion What do the first and the last of {join([f"{x:comma}" for x in data], " and ")} cost together, divided by 4?
@answer {sum(ends) / 4:money}`,
    check: ({ question, answer }) => {
      const prices = question.match(/\d,\d{3}/g)!.map((x) => Number(x.replace(",", "")));
      same(new Set(prices).size, 5);
      same(answer, `$${((prices[0] + prices[4]) / 4).toFixed(2)}$`);
    },
  },
  discounts: {
    format: "money",
    code: String.raw`
@var price = rand(10, 200, 5)
@var off = choice([10, 25, 50])
@textquestion What does a bike for {price} dollars cost at {off}% off?
@given price, off
@var total = price * (100 - off) / 100
@condition is_integer(total * 100)
@answer {total:price}
@format {"number" if is_integer(total) else "money"}
@units {"" if is_integer(total) else "dollars"}`,
    check: ({ question, answer, format, units }) => {
      const [price, off] = wholeNumbers(question);
      const cents = price * (100 - off);
      same(
        [answer, format, units],
        cents % 100 ? [`$${(cents / 100).toFixed(2)}$`, "money", "dollars"] : [
          `$${cents / 100}$`,
          "number",
          "",
        ],
      );
    },
  },
  signs_and_text: {
    format: "fraction",
    code: String.raw`
@var sign = choice(["+", "-", "\\times"])
@var n = rand(2, 60)
@var digits = convert_base(n, 4)
@textquestion Bo's number is ${"$"}{digits}_4 {sign} 2.5$, and {{\it Al's}} is {'"less"' if n < 9 else "\"more\""}. What is Bo's?
@var m = int(convert_base(digits, 4, 10))
@answer {m + 2.5 if sign == "+" else m - 2.5 if sign == "-" else m * 2.5:simple}`,
    check: ({ question, answer }) => {
      const [, digits, sign, word] =
        /^Bo's number is \$(\d+)_4 (\+|-|\\times) 2\.5\$, and \{\\it Al's\} is "(less|more)"\. What is Bo's\?$/
          .exec(question)!;
      const n: Fraction = [parseInt(digits, 4), 1];
      isSame(
        readFraction(answer),
        sign === "+" ? plus(n, [5, 2]) : sign === "-" ? plus(n, [-5, 2]) : times(n, [5, 2]),
      );
      same(word, n[0] < 9 ? "less" : "more");
    },
  },
};

const trickOf = (name: string) => {
  const { code, format = "auto" } = EXAMPLES[name];
  return { name, code, format, units: "", rtl: false };
};

Deno.test("gives right answers", async (t) => {
  for (const [name, { check }] of Object.entries(EXAMPLES)) {
    await t.step(name, () => {
      const generator = new Generator(trickOf(name), seededRandom(1));
      for (let i = 0; i < PROBLEMS; i++) {
        const { problem } = generator.generate();
        try {
          check(problem);
        } catch (cause) {
          throw new Error(`wrong: ${JSON.stringify(problem)}`, { cause });
        }
      }
    });
  }
});

Deno.test("uses every wording, every number and every place for the right choice", () => {
  const quiz = generateQuiz([trickOf("elevens")], 400, seededRandom(1));
  same(new Set(quiz.map(({ answer }) => answer)).size, 400);
  ok(quiz.some(({ question }) => question.startsWith("$11 ")));
  ok(quiz.some(({ question }) => question.endsWith(" 11$")));

  const generator = new Generator(trickOf("finding_a_prime"), seededRandom(1));
  const problems = Array.from({ length: PROBLEMS }, () => generator.generate().problem);
  same([...new Set(problems.map(({ answer }) => answer))].sort(), ["A", "B", "C", "D", "E"]);
  same(new Set(problems.map(chosen)).size, 10);
});

Deno.test("a group mixes its tricks without repeating a problem", () => {
  const quiz = generateQuiz([trickOf("elevens"), trickOf("multiples")], 100, seededRandom(1));
  const countOf = (name: string) => quiz.filter((problem: QuizProblem) => problem.name === name).length;
  ok(countOf("elevens") > 25 && countOf("multiples") > 25);
  const problems = quiz.map(({ name, question, answer }) => name === "elevens" ? answer : question);
  same(new Set(problems).size, 100);
});

Deno.test("the example of the README makes problems and solves them", async () => {
  const [readme, code] = await Promise.all(
    ["../../README.md", "../example-trick.txt"].map((path) => Deno.readTextFile(new URL(path, import.meta.url))),
  );
  ok(readme.includes(code.trim()), "the README shows another version of example-trick.txt");

  const trick = { name: "example", code, format: "mixed", units: "", rtl: false };
  const generator = new Generator(trick, seededRandom(1));
  for (let i = 0; i < 50; i++) {
    const { problem, made } = generator.generate();
    const [a, b] = sidesOf(problem, String.raw`\times`);
    isSame(readFraction(problem.answer), times(a, b));
    const steps = solve({ parts: [trick] }, { ...problem, made }, "number sense")![0].steps;
    same(steps.length, 3);
    ok(steps[2].math[0].endsWith(`= ${problem.answer.slice(1)}`));
  }
});
