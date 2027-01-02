// The plain arithmetic that contests begin with. It needs no trick, so it has no page.

import type { RandomInt } from "../problems/random.ts";
import type { Question, TestKind } from "./build.ts";
import { decimal, likeFractions, uneven } from "./fractions.ts";

type Between = (low: number, high: number) => number;
type Kind = (between: Between) => [string, number | string];

const pick = <T>(items: T[], between: Between) => items[between(0, items.length - 1)];

const shuffle = <T>(items: T[], between: Between) => {
  const left = [...items];
  return items.map(() => left.splice(between(0, left.length - 1), 1)[0]);
};

const sum = (low: number, high: number): Kind => (between) => {
  const [a, b] = [between(low, high), between(low, high)];
  return [`${a} + ${b}`, a + b];
};
const difference = (low: number, high: number): Kind => (between) => {
  const b = between(low, high);
  const rest = between(low, high);
  return [`${b + rest} - ${b}`, rest];
};
/** 325 - 480, which is below zero. */
const belowZero: Kind = (between) => {
  const [a, more] = [between(112, 689), between(21, 298)];
  return [`${a} - ${a + more}`, -more];
};
const threeNumbers: Kind = (between) => {
  const [a, b, c] = [between(11, 39), between(3, 9), between(11, 39)];
  return [`${a} + ${b} + ${c}`, a + b + c];
};
const fiveNumbers: Kind = (between) => {
  const numbers = Array.from({ length: 5 }, () => between(6, 48));
  return [numbers.join(" + "), numbers.reduce((a, b) => a + b)];
};
/** 1867 - 1219 - 21, where the last two make a round number. */
const twoTaken: Kind = (between) => {
  const last = between(12, 98);
  const taken = between(2, 14) * 100;
  const rest = between(112, 989);
  return [`${taken + rest} - ${taken - last} - ${last}`, rest];
};
/** Four numbers of about the same size, with + and -. It never goes below zero on the way. */
const chain = (low: number, high: number): Kind => (between) => {
  const [a, b, c, d] = Array.from({ length: 4 }, () => between(low, high));
  const signs = pick([["+", "-", "-"], ["-", "+", "-"], ["+", "-", "+"], ["-", "+", "+"]], between);
  const totals = [a];
  [b, c, d].forEach((n, i) => totals.push(totals[i] + (signs[i] === "+" ? n : -n)));
  if (Math.min(...totals) <= 0) return chain(low, high)(between);
  return [`${a} ${signs[0]} ${b} ${signs[1]} ${c} ${signs[2]} ${d}`, totals[3]];
};
const timesTable: Kind = (between) => {
  const [a, b] = [between(3, 12), between(3, 12)];
  return [`${a} \\times ${b}`, a * b];
};
/** Two or three digits, times 10 or 100. */
const byTen: Kind = (between) => {
  const [n, ten] = [between(21, 989), between(0, 3) ? 10 : 100];
  return [between(0, 1) ? `${n} \\times ${ten}` : `${ten} \\times ${n}`, n * ten];
};
/** 2968 + 4 × 8, which is exactly 3000. */
const toThousands: Kind = (between) => {
  const [a, b, total] = [between(4, 9), between(4, 9), between(1, 9) * 1000];
  const n = total - a * b;
  return [between(0, 1) ? `${n} + ${a} \\times ${b}` : `${a} \\times ${b} + ${n}`, total];
};
const threeFactors: Kind = (between) => {
  const [a, b, c] = [between(4, 19), between(3, 9), between(4, 19)];
  return [`${a} \\times ${b} \\times ${c}`, a * b * c];
};
const productPlus: Kind = (between) => {
  const [a, b, c] = [between(12, 29), between(4, 9), between(11, 89)];
  return [`${a} \\times ${b} + ${c}`, a * b + c];
};
/** Some products and some numbers, all added. */
const longSum =
  (products: number, numbers: number, low: number, high: number): Kind => (between) => {
    const terms = shuffle([
      ...Array.from({ length: products }, (): [string, number] => {
        const [a, b] = [between(low, high), between(low, high)];
        return [`${a} \\times ${b}`, a * b];
      }),
      ...Array.from({ length: numbers }, (): [string, number] => {
        const n = between(low, high);
        return [`${n}`, n];
      }),
    ], between);
    return [terms.map(([text]) => text).join(" + "), terms.reduce((sum, [, n]) => sum + n, 0)];
  };
const productsApart: Kind = (between) => {
  const [a, b, c, d] = [between(18, 39), between(12, 29), between(6, 17), between(4, 11)];
  return [`${a} \\times ${b} - ${c} \\times ${d}`, a * b - c * d];
};
const bracketsTimes: Kind = (between) => {
  const [a, b, c, d] = [between(13, 48), between(7, 29), between(6, 19), between(11, 89)];
  return between(0, 1)
    ? [`(${a} + ${b}) \\times ${c} - ${d}`, (a + b) * c - d]
    : [`${d} + ${c} \\times (${a + b} - ${b})`, d + c * a];
};
const byOneDigit = (low: number, high: number): Kind => (between) => {
  const [a, b] = [between(low, high), between(3, 9)];
  return [`${a} \\times ${b}`, a * b];
};
const byTens: Kind = (between) => {
  const [a, b] = [between(12, 49), between(2, 9) * 10];
  return [`${a} \\times ${b}`, a * b];
};
const divided = (low: number, high: number): Kind => (between) => {
  const [a, b] = [between(low, high), between(3, 9)];
  return [`${a * b} \\div ${b}`, a];
};

const longProduct: Kind = (between) => {
  const [a, b] = [between(102, 489), between(12, 39)];
  return [`${a} \\times ${b}`, a * b];
};
const byTwoDigits: Kind = (between) => {
  const [a, b] = [between(38, 99), between(12, 39)];
  return [`${a} \\times ${b}`, a * b];
};
const longQuotient: Kind = (between) => {
  const [a, b] = [between(102, 409), between(12, 25)];
  return [`${a * b} \\div ${b}`, a];
};
const decimalSum: Kind = (between) => {
  const [a, b] = [uneven(between(1201, 4999)), uneven(between(21, 99))];
  const isSum = between(0, 1) === 1;
  return [
    `${decimal(a, 2)} ${isSum ? "+" : "-"} ${decimal(b, 1)}`,
    decimal(isSum ? a + b * 10 : a - b * 10, 2),
  ];
};
const decimalProduct: Kind = (between) => {
  const [a, b] = [uneven(between(12, 289)), uneven(between(3, 48))];
  return [`${decimal(a, 1)} \\times ${decimal(b, 1)}`, decimal(a * b, 2)];
};
/** Two fractions with one bottom, for elementary school on paper. */
const fractionsAlike: Kind = (between) => {
  const { question, answer } = likeFractions(between);
  // A half or a third has too few wrong answers that look possible.
  return /\{[2-4]\}\$?$/.test(answer) ? fractionsAlike(between) : [question, answer];
};

/** A place, or the first and last one that it can be. */
type Place = number | [from: number, to: number];

/** Each group of places gets some of its kinds, in a new order every time. */
const PLACES: Record<TestKind, [Place[], Kind[]][]> = {
  elementary: [
    [[1, 2, 3], [sum(21, 89), difference(17, 48), threeNumbers, timesTable, byTen]],
    [[4, 5, 6], [byOneDigit(12, 98), divided(21, 89), byTens, chain(11, 29)]],
    [[[7, 8]], [
      divided(102, 309),
      byOneDigit(102, 309),
      difference(187, 489),
      toThousands,
    ]],
  ],
  middle: [
    [[1, 2], [sum(385, 2987), difference(187, 989), belowZero, twoTaken, chain(112, 589)]],
    [[3, 4], [divided(27, 98), divided(141, 496), chain(11, 29), productPlus]],
  ],
  elementary_math: [
    [[1, 2], [timesTable, sum(285, 2987), difference(187, 989), fiveNumbers]],
    [[3, 4], [
      byOneDigit(102, 489),
      divided(102, 309),
      threeFactors,
      sum(1285, 8987),
      twoTaken,
    ]],
    [[[5, 11]], [decimalSum, fractionsAlike]],
    [[[12, 18]], [
      longSum(2, 2, 3, 24),
      longSum(2, 1, 4, 24),
      byTwoDigits,
      difference(1187, 4989),
    ]],
  ],
  math: [
    [[1, 2, 3, 4], [
      sum(1385, 8987),
      difference(1187, 4989),
      longProduct,
      longQuotient,
      longSum(2, 2, 6, 29),
      productsApart,
      bracketsTimes,
      twoTaken,
      chain(312, 1489),
    ]],
    [[[5, 8], [9, 14]], [decimalSum, decimalProduct]],
  ],
};

const formatOf = (question: string, answer: string) => ({
  format: /^\d+\\frac/.test(answer)
    ? "mixed"
    : answer.includes("\\frac")
    ? "fraction"
    : question.includes(".")
    ? "decimal"
    : "number",
});

/** The questions, by their places in the test. */
export const makeWarmups = (test: TestKind, random: RandomInt): [number, Question][] => {
  const between: Between = (low, high) => low + random(high - low + 1);
  return PLACES[test].flatMap(([places, kinds]) => {
    const order = shuffle(kinds, between);
    return places.map((place, i): [number, Kind] => [
      typeof place === "number" ? place : between(...place),
      order[i],
    ]);
  }).map(([place, kind]) => {
    const [question, answer] = kind(between);
    return [place, {
      name: "warmup",
      question: `$${question}$`,
      choices: null,
      answer: `$${answer}$`,
      ...formatOf(question, `${answer}`),
      units: /^\d+\\frac/.test(`${answer}`) ? "(mixed number)" : "",
      // Sums are easier from the right.
      rtl: /[+-]|times/.test(question),
      any_form: false,
    }];
  });
};
