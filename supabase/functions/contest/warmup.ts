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

/** Each group of places gets its kinds in a new order every time. */
const PLACES: Record<Level, [number[], Kind[]][]> = {
  elementary: [
    [[1, 2, 3], [sum(21, 89), difference(17, 48), threeNumbers]],
    [[4, 5, 6], [byOneDigit(12, 39), divided(21, 89), byTens]],
    [[8], [divided(102, 309), byOneDigit(102, 309), difference(187, 489)]],
  ],
  middle: [
    [[1, 2], [sum(385, 2987), difference(187, 989)]],
  ],
};

const shuffled = <T>(items: T[], random: RandomInt) => {
  const left = [...items];
  return items.map(() => left.splice(random(left.length), 1)[0]);
};

/** The questions, by their places in the test. */
export const makeWarmups = (level: Level, random: RandomInt): [number, Question][] =>
  PLACES[level].flatMap(([places, kinds]) => {
    const order = shuffled(kinds, random);
    return places.map((place, i): [number, Kind] => [place, order[i]]);
  }).map(([place, kind]) => {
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
      any_form: false,
    }];
  });
