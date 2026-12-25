// The plain arithmetic that contests begin with. It needs no trick, so it has no page.

import type { RandomInt } from "../problems/random.ts";
import type { Level, Question } from "./build.ts";

type Kind = (between: (low: number, high: number) => number) => [string, number];

const sum = (low: number, high: number): Kind => (between) => {
  const [a, b] = [between(low, high), between(low, high)];
  return [`${a} + ${b}`, a + b];
};
const difference = (low: number, high: number): Kind => (between) => {
  const b = between(low, high);
  const rest = between(low, high);
  return [`${b + rest} - ${b}`, rest];
};
const threeNumbers: Kind = (between) => {
  const [a, b, c] = [between(11, 39), between(3, 9), between(11, 39)];
  return [`${a} + ${b} + ${c}`, a + b + c];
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

const PLACES: Record<Level, [number, Kind][]> = {
  elementary: [
    [1, sum(21, 89)],
    [2, difference(17, 48)],
    [3, byOneDigit(12, 39)],
    [4, threeNumbers],
    [5, divided(21, 89)],
    [6, byTens],
    [8, divided(102, 309)],
  ],
  middle: [
    [1, sum(385, 2987)],
    [2, difference(187, 989)],
  ],
};

/** The questions, by their places in the test. */
export const makeWarmups = (level: Level, random: RandomInt): [number, Question][] =>
  PLACES[level].map(([place, kind]) => {
    const [question, answer] = kind((low, high) => low + random(high - low + 1));
    return [place, {
      name: "warmup",
      question: `$${question}$`,
      choices: null,
      answer: `$${answer}$`,
      format: "number",
      units: "",
      // Sums are easier from the right.
      rtl: /[+-]|times/.test(question),
    }];
  });
