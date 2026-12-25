// Estimation problems. Every 10th question of a number sense contest is one, and any whole
// number within 5% of the exact answer is right.

import type { RandomInt } from "../problems/random.ts";
import type { Question } from "./build.ts";

type Between = (low: number, high: number) => number;
type Kind = (between: Between) => { question: string; exact: number };

const sum: Kind = (between) => {
  const [a, b, c] = [between(2112, 5987), between(1112, 2987), between(312, 987)];
  return { question: `${a} + ${b} - ${c}`, exact: a + b - c };
};
const longSum: Kind = (between) => {
  const [a, b, c] = [between(312, 987), between(12, 98), between(2112, 9887)];
  return { question: `${a} + ${b} + ${c}`, exact: a + b + c };
};
const productAndSum: Kind = (between) => {
  const [a, b, c] = [between(112, 488), between(12, 88), between(112, 988)];
  return { question: `${a} \\times ${b} + ${c}`, exact: a * b + c };
};
const product = (low: number, high: number): Kind => (between) => {
  const [a, b] = [between(112, 988), between(low, high)];
  return { question: `${a} \\times ${b}`, exact: a * b };
};
const byTwoDigits = product(12, 88);
const byThreeDigits = product(112, 988);
const threeProduct: Kind = (between) => {
  const [a, b, c] = [between(12, 38), between(12, 38), between(12, 38)];
  return { question: `${a} \\times ${b} \\times ${c}`, exact: a * b * c };
};
const quotient: Kind = (between) => {
  const divisor = between(18, 79);
  const dividend = divisor * between(210, 890) + between(1, divisor - 1);
  return { question: `${dividend} \\div ${divisor}`, exact: dividend / divisor };
};
const root: Kind = (between) => {
  const n = between(12_000, 940_000);
  return { question: `\\sqrt{${n}}`, exact: Math.sqrt(n) };
};
const square: Kind = (between) => {
  const n = between(112, 488);
  return { question: `${n}^2`, exact: n * n };
};
const cube: Kind = (between) => {
  const n = between(21, 69);
  return { question: `${n}^3`, exact: n ** 3 };
};

/** For questions 10, 20 and so on, from easy to hard. No test has the same kind twice. */
export const KINDS: Kind[][] = [
  [sum, longSum],
  [productAndSum, byTwoDigits],
  [byTwoDigits, quotient],
  [quotient, root],
  [root, square, threeProduct],
  [square, threeProduct],
  [threeProduct, byThreeDigits, cube],
  [byThreeDigits, cube],
];

/** The questions, by their places in the test. */
export const makeEstimates = (random: RandomInt): [number, Question][] => {
  const used = new Set<Kind>();
  return KINDS.map((kinds, i) => {
    const free = kinds.filter((kind) => !used.has(kind));
    const kind = free[random(free.length)];
    used.add(kind);
    const { question, exact } = kind((low, high) => low + random(high - low + 1));
    return [(i + 1) * 10, {
      name: "estimate",
      question: `$${question}$`,
      choices: null,
      answer: `$${Math.round(exact)}$`,
      format: "number",
      units: "",
      rtl: false,
      any_form: false,
      exact,
    }];
  });
};

export const isGoodEstimate = (given: number, exact: number) =>
  Number.isInteger(given) && Math.abs(given - exact) <= exact * 0.05 + 1e-9;
