import type { Problem } from "../problems/generator.ts";

type Trait = (x: number, given: number[]) => boolean;

interface Known {
  x: number;
  numbers: number[];
}

export interface Alike {
  agrees: (x: number) => boolean;
  isPossibleSize: (x: number) => boolean;
  near: number[];
}

/** With fewer problems of the same kind, too much would be a coincidence. */
export const ENOUGH = 15;
const MOST_NUMBERS = 6;
const FEW = 5;

const isWhole = (x: number) => Math.abs(x - Math.round(x)) < 1e-9;
const isMultiple = (x: number, of: number) => isWhole(x) && isWhole(of) && Math.abs(of) > 1 && isWhole(x / of);
const isPowerOf = (x: number, base: number) => x > 1 && base > 1 && isWhole(Math.log(x) / Math.log(base)) && isWhole(x);
const isPrime = (x: number) => {
  if (!isWhole(x) || x < 2) return false;
  for (let i = 2; i * i <= x; i++) if (x % i === 0) return false;
  return true;
};

const DIVISORS = [2, 3, 4, 5, 9, 10, 11, 25, 100];
const BASES = [2, 3, 5, 10];

const limitsFor = (places: number[], isList: boolean): ((given: number[]) => number)[] => [
  ...[0, 1, 90, 100, 180].map((n) => () => n),
  ...(isList ? [(given: number[]) => Math.max(...given), (given: number[]) => Math.min(...given)] : []),
  (given) => given.reduce((a, b) => a + b, 0),
  ...places.flatMap((i) => [
    (given: number[]) => given[i],
    ...places.slice(i + 1).flatMap((j) => [
      (given: number[]) => given[i] + given[j],
      (given: number[]) => Math.abs(given[i] - given[j]),
    ]),
  ]),
];

const sidesOf = (known: Known[], places: number[]): Trait[] =>
  limitsFor(places, known[0].numbers.length > 0).flatMap((limit) => {
    const gaps = known.map(({ x, numbers }) => x - limit(numbers));
    const [most, least] = [Math.max(...gaps), Math.min(...gaps)];
    // If the answer is just the sum of two numbers, only the answer would be left.
    if (most < 1e-9 && least > -1e-9) return [];
    const sides: Trait[] = [];
    if (most < 1e-9) sides.push((x, given) => x - limit(given) < (most < -1e-9 ? -1e-9 : 1e-9));
    if (least > -1e-9) sides.push((x, given) => x - limit(given) > (least > 1e-9 ? 1e-9 : -1e-9));
    return sides;
  });

const traitsFor = (places: number[]): Trait[][] => [
  [
    (x) => isWhole(x) && !isMultiple(x, 2),
    (x) => isWhole(x * 2),
    (x) => isWhole(x * 4),
    ...DIVISORS.map((n): Trait => (x) => isMultiple(x, n)),
  ],
  [
    (x) => x > 0 && isWhole(Math.sqrt(x)),
    (x) => x > 0 && isWhole(Math.cbrt(x)),
    isPrime,
    ...BASES.map((n): Trait => (x) => isPowerOf(x, n)),
    ...places.map((i): Trait => (x, given) => isPowerOf(x, given[i])),
  ],
  places.flatMap((i): Trait[] => [
    (x, given) => isMultiple(x, given[i]),
    (x, given) => isMultiple(given[i], x),
  ]),
];

const NUMBER = /(?<![\w)}] ?)-?(?:\d*\\frac\{\d+\}\{\d+\}|\d*\.\d+|\d+)|(?:\d*\\frac\{\d+\}\{\d+\}|\d*\.\d+|\d+)/g;

const valueOf = (text: string) => {
  const [, minus, whole, top, bottom] = /^(-?)(\d*)\\frac\{(\d+)\}\{(\d+)\}$/.exec(text) ?? [];
  return bottom ? (minus ? -1 : 1) * (+whole + +top / +bottom) : +text;
};

const numbersIn = (question: string) => (question.replace(/(\d),(?=\d{3})/g, "$1").match(NUMBER) ?? []).map(valueOf);
const wordsIn = (question: string) => new Set(question.replace(/\\frac/g, "").match(/[A-Za-z]+|[+×^÷-]/g) ?? []);

const isSameKind = (a: Set<string>, b: Set<string>) => {
  const shared = [...a].filter((x) => b.has(x)).length;
  return shared >= 0.7 * (a.size + b.size - shared);
};

const UNITS = /\b(?:(?:sq|cu|square|cubic) )?(?:in|ft|yd|mi|mm|cm|m|km|inches|feet|yards|meters|centimeters)\b/g;

export const patternOf = (question: string) =>
  question
    .replace(/(\d),(?=\d{3})/g, "$1")
    .replace(NUMBER, "#")
    .replace(/ - /g, " + ")
    .replace(UNITS, "")
    .replace(/\b[A-Z][a-z]+\b/g, "")
    .replace(/(#\$?,(\\)? \$?)+/g, "#, ");

const nearest = (answer: number, agrees: (x: number) => boolean) => {
  const near: number[] = [];
  const most = Math.max(100, Math.min(2000, 3 * Math.abs(answer)));
  for (let gap = 1; gap <= most && near.length < 8; gap++) {
    for (const x of [answer - gap, answer + gap]) if (agrees(x)) near.push(x);
  }
  return near;
};

export const learnFrom = (problem: Problem, answer: number, others: Problem[]): Alike | null => {
  const given = numbersIn(problem.question);
  const alike = others.flatMap(({ question, answer, choices }) => {
    const x = valueOf(answer.replace(/^\$|\$$/g, ""));
    const numbers = numbersIn(question);
    return choices || Number.isNaN(x) || numbers.length !== given.length && given.length <= MOST_NUMBERS
      ? []
      : [{ question, x, numbers }];
  });
  const pattern = patternOf(problem.question);
  const words = wordsIn(problem.question);
  const same = alike.filter(({ question }) => patternOf(question) === pattern);
  const known = same.length >= ENOUGH ? same : alike.filter(({ question }) => isSameKind(words, wordsIn(question)));
  // The same answer again and again teaches nothing.
  if (known.length < ENOUGH || new Set(known.map(({ x }) => x)).size < 4) return null;
  const all = [...known, { x: answer, numbers: given }];
  const places = given.length > MOST_NUMBERS ? [] : [...given.keys()];
  const sides = sidesOf(all, places);
  const isPossibleSize = (x: number) => sides.every((has) => has(x, given));
  const groups = [
    sides,
    ...traitsFor(places).map((group) => group.filter((has) => all.every(({ x, numbers }) => has(x, numbers)))),
  ];
  // If too few numbers have all of it, the traits that are harder to see don't matter.
  for (; groups.length; groups.pop()) {
    const traits = groups.flat();
    if (!traits.length) return null;
    const agrees = (x: number) => traits.every((has) => has(x, given));
    const near = isWhole(answer) ? nearest(answer, agrees) : [];
    if (near.length >= FEW || !isWhole(answer) || groups.length === 1) return { agrees, isPossibleSize, near };
  }
  return null;
};
