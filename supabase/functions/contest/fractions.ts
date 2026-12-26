// Plain work with fractions and decimals, such as 3/4 × 8/15 or 60 ÷ 2.5. Real tests ask it often.
// It needs no trick, so it has no page and counts as a warm-up.

import type { RandomInt } from "../problems/random.ts";
import type { Level, Question } from "./build.ts";

type Between = (low: number, high: number) => number;
type Asked = Pick<Question, "question" | "answer" | "format" | "units" | "any_form">;

export const commonDivisor = (a: number, b: number): number => b ? commonDivisor(b, a % b) : a;

export const frac = (top: number, bottom: number) => `\\frac{${top}}{${bottom}}`;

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

const byHalves = (between: Between) => {
  const divisor = between(1, 4) + 0.5;
  const answer = between(3, 22) * 2;
  return whole(`${divisor * answer} \\div ${divisor}`, answer);
};

const withRemainder = (between: Between): Asked => {
  const divisor = between(3, 9);
  const answer = between(101, 299);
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
    { from: 5, to: 19, percent: 100, kinds: [product, partOfWhole, byHalves] },
    { from: 21, to: 39, percent: 100, kinds: [product, quotient, byHalves, withRemainder] },
  ],
  elementary: [
    { from: 32, to: 48, percent: 60, kinds: [product, partOfWhole] },
  ],
};

/** The questions, by their places in the test. */
export const makeFractions = (level: Level, random: RandomInt): [number, Question][] => {
  const between: Between = (low, high) => low + random(high - low + 1);
  const pick = <T>(items: T[]) => items[random(items.length)];
  return GROUPS[level].filter(({ percent }) => random(100) < percent).map(({ from, to, kinds }) => {
    // Every 10th place has an estimate.
    const places = Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((x) => x % 10);
    const { question, answer, ...asked } = pick(kinds)(between);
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
