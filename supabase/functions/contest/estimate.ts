// Estimation problems. Every 10th question of a number sense contest is one, and any whole
// number within 5% of the exact answer is right.

import type { RandomInt } from "../problems/random.ts";

export interface Estimate {
  question: string;
  exact: number;
}

type Kind = (random: RandomInt) => Estimate;

const between = (random: RandomInt, low: number, high: number) => low + random(high - low + 1);

const sum: Kind = (random) => {
  const numbers = Array.from({ length: 4 }, () => between(random, 112, 1987));
  return { question: `$${numbers.join(" + ")}$`, exact: numbers.reduce((a, b) => a + b) };
};

const product = (low: number, high: number): Kind => (random) => {
  const a = between(random, 112, 988);
  const b = between(random, low, high);
  return { question: `$${a} \\times ${b}$`, exact: a * b };
};
const byTwoDigits = product(12, 88);
const byThreeDigits = product(112, 988);

const quotient: Kind = (random) => {
  const divisor = between(random, 18, 79);
  const dividend = divisor * between(random, 210, 890) + between(random, 1, divisor - 1);
  return { question: `$${dividend} \\div ${divisor}$`, exact: dividend / divisor };
};

const root: Kind = (random) => {
  const n = between(random, 12_000, 940_000);
  return { question: `$\\sqrt{${n}}$`, exact: Math.sqrt(n) };
};

const square: Kind = (random) => {
  const n = between(random, 112, 488);
  return { question: `$${n}^2$`, exact: n * n };
};

/** For questions 10, 20 and so on, from easy to hard. */
const KINDS: Kind[][] = [
  [sum],
  [sum, byTwoDigits],
  [byTwoDigits, quotient],
  [byTwoDigits, quotient, root],
  [quotient, root, square],
  [quotient, root, square],
  [root, square, byThreeDigits],
  [root, square, byThreeDigits],
];

/** `level` is 0 for question 10 and 7 for question 80. */
export const makeEstimate = (level: number, random: RandomInt): Estimate => {
  const kinds = KINDS[level];
  return kinds[random(kinds.length)](random);
};

export const isGoodEstimate = (given: number, exact: number) =>
  Number.isInteger(given) && Math.abs(given - exact) <= exact * 0.05 + 1e-9;
