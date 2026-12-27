// Plain work further in the test, such as 3/4 × 8/15, 60 ÷ 2.5, 7.4 + 5.8 or 6 × 9 + 4 × 7. Real tests
// ask it often. It needs no trick, so it has no page and counts as a warm-up.

import type { RandomInt } from "../problems/random.ts";
import type { Level, Question } from "./build.ts";

type Between = (low: number, high: number) => number;
type Asked = Pick<Question, "question" | "answer" | "format" | "units" | "any_form">;

export const commonDivisor = (a: number, b: number): number => b ? commonDivisor(b, a % b) : a;

export const frac = (top: number, bottom: number) => `\\frac{${top}}{${bottom}}`;

/** 1250 with 3 places is 1.25. */
export const decimal = (n: number, places: number) =>
  places ? (n / 10 ** places).toFixed(places).replace(/^0\./, ".").replace(/\.?0+$/, "") : `${n}`;
/** A number that doesn't end in 0, so that it keeps all its places. */
export const uneven = (n: number) => n % 10 ? n : n + 3;

const whole = (question: string, answer: number): Asked => ({
  question,
  answer: `${answer}`,
  format: "number",
  units: "",
  any_form: false,
});

/** In lowest terms, and a whole number where it is one. */
const ratio = (question: string, top: number, bottom: number): Asked => {
  const common = commonDivisor(top, bottom);
  if (common === bottom) return whole(question, top / bottom);
  return {
    question,
    answer: frac(top / common, bottom / common),
    format: "fraction",
    units: "",
    any_form: true,
  };
};

/** A fraction in lowest terms, below 1. */
const properFraction = (between: Between): [top: number, bottom: number] => {
  while (true) {
    const bottom = between(3, 12);
    const top = between(2, bottom - 1);
    if (commonDivisor(top, bottom) === 1) return [top, bottom];
  }
};

/** Two fractions where something cancels, but not everything. */
const twoFractions = (between: Between) => {
  while (true) {
    const [a, b] = properFraction(between);
    const [c, d] = properFraction(between);
    const cancels = commonDivisor(a, d) > 1 || commonDivisor(b, c) > 1;
    const isReciprocal = a === d && b === c;
    const isSquare = a === c && b === d;
    if (cancels && !isReciprocal && !isSquare) return [a, b, c, d];
  }
};

const product = (between: Between) => {
  const [a, b, c, d] = twoFractions(between);
  return ratio(`${frac(a, b)} \\times ${frac(c, d)}`, a * c, b * d);
};

const quotient = (between: Between) => {
  // Turning the second fraction over makes a product where something cancels.
  const [a, b, d, c] = twoFractions(between);
  return ratio(`${frac(a, b)} \\div ${frac(c, d)}`, a * d, b * c);
};

const partOfWhole = (between: Between) => {
  const [top, bottom] = properFraction(between);
  const times = between(3, 12);
  return whole(`${bottom * times} \\times ${frac(top, bottom)}`, times * top);
};

/** A decimal answer. Where it isn't whole, 7.5 and 15/2 are both right. */
const inDecimals = (question: string, answer: string): Asked => ({
  question,
  answer,
  format: "decimal",
  units: "",
  any_form: answer.includes("."),
});

/** 11.7 + 27.3, or 23.2 - 6.8 */
const tenthsAdded = (between: Between) => {
  const [a, b] = [uneven(between(18, 298)), uneven(between(12, 189))];
  if (between(0, 1) || (a + b) % 10 === 0) {
    return inDecimals(`${decimal(a, 1)} + ${decimal(b, 1)}`, decimal(a + b, 1));
  }
  return inDecimals(`${decimal(a + b, 1)} - ${decimal(b, 1)}`, decimal(a, 1));
};
/** 12.4 - 3.75 */
const hundredthsAdded = (between: Between) => {
  const [a, b] = [uneven(between(112, 1989)), uneven(between(12, 98)) * 10];
  const isFirst = between(0, 1) === 1;
  const [x, y] = isFirst ? [a, b] : [b, a];
  if (between(0, 1)) return inDecimals(`${decimal(x, 2)} + ${decimal(y, 2)}`, decimal(a + b, 2));
  // The larger one first.
  const [large, small] = a > b ? [a, b] : [b, a];
  return inDecimals(`${decimal(large, 2)} - ${decimal(small, 2)}`, decimal(large - small, 2));
};

/** Two fractions with one bottom, added or subtracted. Above 1 the answer is a mixed number. */
export const likeFractions = (between: Between): Asked => {
  const bottom = between(3, 12);
  const [a, b] = [between(1, bottom + 2), between(1, bottom + 2)];
  // The rest is not in lowest terms, or needs no work.
  if (a === b || [a, b].some((top) => top % bottom === 0)) return likeFractions(between);
  const isSum = between(0, 3) > 0;
  const [first, second] = isSum ? [a, b] : [Math.max(a, b), Math.min(a, b)];
  const top = isSum ? a + b : first - second;
  const question = `${frac(first, bottom)} ${isSum ? "+" : "-"} ${frac(second, bottom)}`;
  if (top <= bottom || top % bottom === 0) return ratio(question, top, bottom);
  const common = commonDivisor(top, bottom);
  return {
    question,
    answer: `${Math.floor(top / bottom)}${frac(top % bottom / common, bottom / common)}`,
    format: "mixed",
    units: "(mixed number)",
    any_form: false,
  };
};

/** 6 × 9 + 4 × 7. A number that both products have would be a trick of its own. */
const twoProducts = (between: Between): Asked => {
  const [a, b, c, d] = Array.from({ length: 4 }, () => between(3, 12));
  if (new Set([a, b, c, d]).size < 4) return twoProducts(between);
  const isSum = between(0, 3) > 0 || a * b <= c * d;
  return whole(
    `${a} \\times ${b} ${isSum ? "+" : "-"} ${c} \\times ${d}`,
    isSum ? a * b + c * d : a * b - c * d,
  );
};
/** 178336 ÷ 8 */
const longDivision = (between: Between) => {
  const [answer, divisor] = [between(2112, 12489), between(3, 9)];
  return whole(`${answer * divisor} \\div ${divisor}`, answer);
};

const byHalves = (between: Between) => {
  const divisor = between(1, 4) + 0.5;
  const answer = between(3, 22) * 2;
  return whole(`${divisor * answer} \\div ${divisor}`, answer);
};

/** 1409 ÷ 6 */
const withRemainder = (between: Between): Asked => {
  const [divisor, answer] = [between(3, 9), between(101, 299)];
  let rest = between(1, divisor - 1);
  while (commonDivisor(rest, divisor) > 1) rest--;
  return {
    question: `${answer * divisor + rest} \\div ${divisor}`,
    answer: `${answer}${frac(rest, divisor)}`,
    format: "mixed",
    units: "(mixed number)",
    any_form: false,
  };
};

interface Group {
  /** The first and last place where its question can be. */
  from: number;
  to: number;
  /** How many tests of 100 have it. */
  percent: number;
  kinds: ((between: Between) => Asked)[];
}

const GROUPS: Record<Level, Group[]> = {
  middle: [
    { from: 5, to: 9, percent: 100, kinds: [tenthsAdded, hundredthsAdded, longDivision] },
    { from: 11, to: 19, percent: 100, kinds: [product, partOfWhole, byHalves, likeFractions] },
    {
      from: 21,
      to: 39,
      percent: 100,
      kinds: [product, quotient, byHalves, withRemainder, twoProducts],
    },
  ],
  elementary: [
    { from: 9, to: 19, percent: 100, kinds: [tenthsAdded] },
    { from: 21, to: 29, percent: 100, kinds: [twoProducts, likeFractions] },
    { from: 32, to: 48, percent: 100, kinds: [product, partOfWhole, likeFractions] },
    { from: 51, to: 69, percent: 60, kinds: [product, partOfWhole, likeFractions, twoProducts] },
  ],
};

/** The questions, by their places in the test. No test has the same kind twice. */
export const makeFractions = (level: Level, random: RandomInt): [number, Question][] => {
  const between: Between = (low, high) => low + random(high - low + 1);
  const pick = <T>(items: T[]) => items[random(items.length)];
  const used = new Set<Group["kinds"][number]>();
  return GROUPS[level].filter(({ percent }) => random(100) < percent).map(({ from, to, kinds }) => {
    const kind = pick(kinds.filter((x) => !used.has(x)));
    used.add(kind);
    // Every 10th place has an estimate.
    const places = Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((x) => x % 10);
    const { question, answer, ...asked } = kind(between);
    return [pick(places), {
      name: "warmup",
      question: `$${question}$`,
      choices: null,
      answer: `$${answer}$`,
      rtl: false,
      ...asked,
    }];
  });
};
