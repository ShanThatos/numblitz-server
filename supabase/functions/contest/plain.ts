// Works out the questions of a test that belong to no trick: the warm-ups and the estimates.
// The steps look like those of a trick, which `steps.ts` of the function `problems` makes.

import { type Step, trySolve } from "../problems/steps.ts";
import type { Question } from "./build.ts";
import { isGoodEstimate } from "./estimate.ts";
import { commonDivisor, frac } from "./fractions.ts";

const step = (words: string, ...math: string[]): Step => ({
  do: words,
  math: math.map((line) => `$${line}$`),
});

/** 1324 is 1000, 300, 20 and 4. */
const partsOf = (n: number) =>
  [...String(n)].map((digit, i, { length }) => Number(digit) * 10 ** (length - 1 - i)).filter(
    Boolean,
  );

/** Adds or takes away one part after the other: "57 + 60 = 117", "117 + 8 = 125". */
const partByPart = (start: number, sign: "+" | "-", n: number) => {
  let total = start;
  return partsOf(n).map((part) => {
    const next = sign === "+" ? total + part : total - part;
    const line = `${total} ${sign} ${part} = ${next}`;
    total = next;
    return line;
  });
};

const solveSum = (first: number, rest: ["+" | "-", number][]) => {
  let total = first;
  return rest.map(([sign, n]) => {
    const words = sign === "+" ? `Add ${n}` : `Take away ${n}`;
    const line = partByPart(total, sign, n);
    total = sign === "+" ? total + n : total - n;
    return step(line.length > 1 ? `${words}, one place at a time.` : `${words}.`, ...line);
  });
};

const solveProduct = (a: number, b: number) => {
  // 23 × 40 is 23 × 4 with a zero.
  const zero = b % 10 === 0;
  const digit = zero ? b / 10 : b;
  const product = a * digit;
  const parts = partsOf(a);
  const steps = [
    step(
      parts.length > 1 ? `Multiply each part of ${a} by ${digit}.` : `Multiply by ${digit}.`,
      ...parts.map((part) => `${part} \\times ${digit} = ${part * digit}`),
    ),
  ];
  if (parts.length > 1) {
    steps.push(step("Add them.", `${parts.map((part) => part * digit).join(" + ")} = ${product}`));
  }
  if (zero) {
    steps.push(
      step(
        `Now multiply by 10, because ${b} is ${digit} × 10.`,
        `${product} \\times 10 = ${a * b}`,
      ),
    );
  }
  return steps;
};

const solveQuotient = (a: number, b: number) => {
  const parts = partsOf(a / b);
  if (parts.length === 1) return [step(`What times ${b} is ${a}?`, `${a / b} \\times ${b} = ${a}`)];
  return [
    step(
      `Split ${a} into parts that ${b} divides.`,
      `${a} = ${parts.map((part) => part * b).join(" + ")}`,
    ),
    step("Divide each part.", ...parts.map((part) => `${part * b} \\div ${b} = ${part}`)),
    step("Add them.", `${parts.join(" + ")} = ${a / b}`),
  ];
};

/** Two decimals, as whole numbers with the point put back at the end. */
const solveDecimals = (a: string, sign: string, b: string) => {
  const placesOf = (text: string) => text.length - 1 - text.indexOf(".");
  const isProduct = sign === "\\times";
  const most = Math.max(placesOf(a), placesOf(b));
  const places = isProduct ? placesOf(a) + placesOf(b) : most;
  const [x, y] = [a, b].map((text) =>
    Number(text.replace(".", "")) * (isProduct ? 1 : 10 ** (most - placesOf(text)))
  );
  const total = isProduct ? x * y : sign === "+" ? x + y : x - y;
  const answer = (total / 10 ** places).toFixed(places).replace(/^0/, "").replace(/\.?0+$/, "");
  const count = `${places} decimal place${places === 1 ? "" : "s"}`;
  return [
    step(
      isProduct || placesOf(a) === placesOf(b)
        ? "Leave out the points and work with whole numbers."
        : "Write both with as many decimal places, then leave out the points.",
      `${x} ${sign} ${y} = ${total}`,
    ),
    step(
      isProduct ? `The two numbers have ${count} together, so the answer does too.` : `Put the point back, with ${count}.`,
      `${a} ${sign} ${b} = ${answer}`,
    ),
  ];
};

const multiplyFractions = (a: number, b: number, c: number, d: number) => {
  // One top and the other bottom, divided by what goes into both.
  const [first, second] = [commonDivisor(a, d), commonDivisor(b, c)];
  const [w, x, y, z] = [a / first, b / second, c / second, d / first];
  const product = `${frac(w, x)} \\times ${frac(y, z)}`;
  const answer = x * z === 1 ? `${w * y}` : frac(w * y, x * z);
  return [
    step(
      "Cancel: divide a top and the other bottom by the same number.",
      `${frac(a, b)} \\times ${frac(c, d)} = ${product}`,
    ),
    step("Multiply the tops, then the bottoms.", `${product} = ${answer}`),
  ];
};

/** The questions of fractions.ts. `null` for another one. */
const solveFractions = (question: string) => {
  const fraction = String.raw`\\frac\{(\d+)\}\{(\d+)\}`;
  const match = (pattern: string) => new RegExp(`^${pattern}$`).exec(question)?.slice(1);
  const two = match(`${fraction} (\\\\times|\\\\div) ${fraction}`);
  if (two) {
    const [a, b, c, d] = [two[0], two[1], two[3], two[4]].map(Number);
    if (two[2] === "\\times") return multiplyFractions(a, b, c, d);
    return [
      step(
        "Turn the second fraction over, and multiply.",
        `${frac(a, b)} \\div ${frac(c, d)} = ${frac(a, b)} \\times ${frac(d, c)}`,
      ),
      ...multiplyFractions(a, b, d, c),
    ];
  }
  const part = match(`(\\d+) \\\\times ${fraction}`)?.map(Number);
  if (part) {
    const [n, top, bottom] = part;
    return [
      step("Divide by the bottom.", `${n} \\div ${bottom} = ${n / bottom}`),
      step("Multiply by the top.", `${n / bottom} \\times ${top} = ${n / bottom * top}`),
    ];
  }
  const halves = match(String.raw`(\d+) \\div (\d+\.5)`)?.map(Number);
  if (halves) {
    const [n, divisor] = halves;
    return [
      step(
        "Double both numbers. The answer stays the same.",
        `${n} \\times 2 = ${n * 2}`,
        `${divisor} \\times 2 = ${divisor * 2}`,
      ),
      step("Divide.", `${n * 2} \\div ${divisor * 2} = ${n / divisor}`),
    ];
  }
  const [n, divisor] = match(String.raw`(\d+) \\div (\d+)`)?.map(Number) ?? [];
  if (!divisor || n % divisor === 0) return null;
  const [answer, rest] = [Math.floor(n / divisor), n % divisor];
  return [
    step(`Divide, and keep the remainder.`, `${n} \\div ${divisor} = ${answer}\\text{ R}${rest}`),
    step(
      `Write the remainder over ${divisor}.`,
      `${n} \\div ${divisor} = ${answer}${frac(rest, divisor)}`,
    ),
  ];
};

/** `null` for a kind that isn't known here. */
const solveWarmup = (question: string) => {
  const withFractions = solveFractions(question);
  if (withFractions) return withFractions;
  const [, c, middle, d] = /^(\d*\.\d+) (\+|-|\\times) (\d*\.\d+)$/.exec(question) ?? [];
  if (c) return solveDecimals(c, middle, d);
  const [, a, sign, b] = /^(\d+) (\\times|\\div) (\d+)$/.exec(question) ?? [];
  if (a) return sign === "\\div" ? solveQuotient(+a, +b) : solveProduct(+a, +b);
  if (!/^\d+( [+-] \d+)+$/.test(question)) return null;
  const [first, ...rest] = question.split(/ (?=[+-])/);
  return solveSum(+first, rest.map((x) => [x[0] as "+" | "-", Number(x.slice(2))]));
};

/** How close an estimate here must be: a little closer than contests ask. */
const CLOSE = 0.045;

/** Easy numbers near `n`, the easiest first. */
const easyNear = (n: number) => {
  const size = 10 ** (String(n).length - 1);
  const options = [
    [Math.round(n / size) * size, 0],
    [Math.round(n / (size / 2)) * (size / 2), 1],
    [Math.round(n / (size / 10)) * (size / 10), 2],
  ];
  return options.filter(([x]) => Number.isInteger(x) && x > 0) as [near: number, effort: number][];
};

/** Easy factors whose product is close to that of `factors`. */
const easyFactors = (factors: number[], close: number) => {
  const exact = factors.reduce((a, b) => a * b);
  let choices: { near: number[]; effort: number }[] = [{ near: [], effort: 0 }];
  for (const factor of factors) {
    choices = choices.flatMap(({ near, effort }) =>
      [...easyNear(factor), [factor, 3] as const].map(([x, more]) => ({
        near: [...near, x],
        effort: effort + more,
      }))
    );
  }
  const error = ({ near }: { near: number[] }) =>
    Math.abs(near.reduce((a, b) => a * b) - exact) / exact;
  return choices
    .filter((choice) => error(choice) <= close)
    .sort((a, b) => a.effort - b.effort || error(a) - error(b))[0].near;
};

const estimateProduct = (factors: number[]): [Step[], number] => {
  const near = easyFactors(factors, CLOSE);
  // When one goes up and another down, the errors mostly cancel.
  const isMixed = near.some((x, i) => x > factors[i]) && near.some((x, i) => x < factors[i]);
  const lines: string[] = [];
  const total = near.reduce((a, b) => {
    lines.push(`${a} \\times ${b} = ${a * b}`);
    return a * b;
  });
  const isRounded = near.some((x, i) => x !== factors[i]);
  return [
    [
      ...(isRounded
        ? [step(
          isMixed
            ? "Round to easy numbers, some up and some down, so that the errors cancel."
            : "Round to easy numbers.",
          `${factors.join(" \\times ")} ≈ ${near.join(" \\times ")}`,
        )]
        : []),
      step("Multiply.", ...lines),
    ],
    total,
  ];
};

const roundTo = (n: number, unit: number) => Math.round(n / unit) * unit;

const estimateQuotient = (a: number, b: number): [Step[], number] => {
  const hundreds = Math.floor(a / b / 100) * 100;
  const left = a - hundreds * b;
  const tens = roundTo(left / b, 10);
  const steps = [
    step(`How many hundreds of ${b} fit in ${a}?`, `${hundreds} \\times ${b} = ${hundreds * b}`),
  ];
  if (tens) {
    steps.push(
      step(
        "How many tens are close to what is left?",
        `${a} - ${hundreds * b} = ${left}`,
        `${tens} \\times ${b} = ${tens * b}`,
      ),
      step("Add them.", `${hundreds} + ${tens} = ${hundreds + tens}`),
    );
  } else steps.push(step("That is very close already.", `${a} \\div ${b} ≈ ${hundreds}`));
  return [steps, hundreds + tens];
};

const estimateRoot = (n: number): [Step[], number] => {
  const short = Math.floor(n / 100);
  const root = Math.round(Math.sqrt(n / 100));
  return [
    [
      step(
        "Leave out the last two digits. Which square is close to the rest?",
        `${root}^2 = ${root * root} ≈ ${short}`,
      ),
      step(
        "That left the number 100 times smaller, and √100 is 10. So multiply by 10.",
        `${root} \\times 10 = ${root * 10}`,
      ),
    ],
    root * 10,
  ];
};

const estimateSum = (first: number, rest: ["+" | "-", number][]): [Step[], number] => {
  const near = rest.map(([sign, n]) => [sign, roundTo(n, 100)] as const).filter(([, n]) => n);
  const start = roundTo(first, 100);
  const total = near.reduce((sum, [sign, n]) => sign === "+" ? sum + n : sum - n, start);
  const text = [start, ...near.map(([sign, n]) => `${sign} ${n}`)].join(" ");
  return [[step("Round each number to the nearest hundred.", `${text} = ${total}`)], total];
};

const estimate = (question: string): [Step[], number] | null => {
  const [, power, exponent] = /^(\d+)\^([23])$/.exec(question) ?? [];
  if (power) return estimateProduct(Array(+exponent).fill(+power));
  const [, square] = /^\\sqrt\{(\d+)\}$/.exec(question) ?? [];
  if (square) return estimateRoot(+square);
  const [, a, b] = /^(\d+) \\div (\d+)$/.exec(question) ?? [];
  if (a) return estimateQuotient(+a, +b);
  if (/^\d+( \\times \d+)+$/.test(question)) {
    return estimateProduct(question.split(" \\times ").map(Number));
  }
  const [, x, y, z] = /^(\d+) \\times (\d+) \+ (\d+)$/.exec(question) ?? [];
  if (x) {
    const [steps, product] = estimateProduct([+x, +y]);
    // Next to a small product, a hundred can be too rough.
    const isRough = !isGoodEstimate(product + roundTo(+z, 100), +x * +y + +z);
    const near = roundTo(+z, isRough ? 10 : 100);
    const total = product + near;
    return [[
      ...steps,
      step(
        `Add ${z}, rounded to the nearest ${isRough ? "ten" : "hundred"}.`,
        `${product} + ${near} = ${total}`,
      ),
    ], total];
  }
  if (!/^\d+( [+-] \d+)+$/.test(question)) return null;
  const [first, ...rest] = question.split(/ (?=[+-])/);
  return estimateSum(+first, rest.map((n) => [n[0] as "+" | "-", Number(n.slice(2))]));
};

/** The steps for a warm-up or an estimate, or `null` for another question. */
export const solvePlain = (
  { name, question, exact }: Pick<Question, "name" | "question" | "exact">,
) => {
  const formula = question.replace(/^\$|\$$/g, "");
  if (name === "warmup") return solveWarmup(formula);
  if (name !== "estimate" || exact === undefined) return null;
  const [steps, near] = estimate(formula) ?? [];
  return steps && isGoodEstimate(near!, exact) ? steps : null;
};

/** How to work out any question of a test, or `null` where its trick has no steps for it. */
export const stepsFor = (codes: Map<string, string>, question: Question) => {
  const { written } = question;
  const asked = written ? { ...question, choices: null, answer: written } : question;
  return solvePlain(asked) ?? trySolve(codes.get(asked.name), asked);
};
