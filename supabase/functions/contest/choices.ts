// Gives a problem the five choices of a general math test: its answer and four wrong ones that
// someone could really get, such as a number from halfway through the work.
//
// Every choice is written like the answer, as a whole number, decimal, fraction, mixed number or
// amount of money, and no two have the same value.

import type { Problem } from "../problems/generator.ts";
import type { RandomInt } from "../problems/random.ts";
import type { Step } from "../problems/steps.ts";

export const CHOICES = 5;
const LETTERS = "ABCDE";
/** At most this many wrong choices come from the work. The others are small slips. */
const MOST_FROM_WORK = 2;
/** Nobody would pick a number that is this many times too large or too small. */
const MOST_TIMES_OFF = 12;

/** A number as top and bottom, in lowest terms. The bottom is above zero. */
type Value = [top: number, bottom: number];
type Form = "number" | "decimal" | "fraction" | "mixed" | "money";

const commonDivisor = (a: number, b: number): number => b ? commonDivisor(b, a % b) : Math.abs(a);

const valueOf = (top: number, bottom = 1): Value => {
  const d = commonDivisor(top, bottom) * Math.sign(bottom) || 1;
  return [top / d, bottom / d];
};

const NUMBER = String.raw`(?:\d*\\frac\{\d+\}\{\d+\}|\d*\.\d+|\d+)`;

const readValue = (text: string): Value => {
  const sign = text.startsWith("-") ? -1 : 1;
  const [, whole, top, bottom] = /^-?(\d*)\\frac\{(\d+)\}\{(\d+)\}$/.exec(text) ?? [];
  if (bottom) return valueOf(sign * (+whole * +bottom + +top), +bottom);
  const digits = text.replace("-", "");
  const places = digits.includes(".") ? digits.length - 1 - digits.indexOf(".") : 0;
  return valueOf(sign * +digits.replace(".", ""), 10 ** places);
};

const formOf = (text: string, format: string): Form =>
  format === "money"
    ? "money"
    : /^-?\d+\\frac/.test(text)
    ? "mixed"
    : text.includes("\\frac")
    ? "fraction"
    : text.includes(".")
    ? "decimal"
    : "number";

/** Null if the value can't be written this way, or would stand out by its many digits. */
const write = ([top, bottom]: Value, form: Form, places: number): string | null => {
  const minus = top < 0 ? "-" : "";
  const size = Math.abs(top);
  if (form === "number") return bottom === 1 ? `${top}` : null;
  if (form === "fraction") return bottom === 1 ? null : `${minus}\\frac{${size}}{${bottom}}`;
  if (form === "mixed") {
    const whole = Math.floor(size / bottom);
    return bottom === 1 || !whole ? null : `${minus}${whole}\\frac{${size % bottom}}{${bottom}}`;
  }
  const most = form === "money" ? 2 : places + 1;
  const digits = size * 10 ** most / bottom;
  if (!Number.isInteger(digits)) return null;
  const text = (digits / 10 ** most).toFixed(most).replace(/^0\./, ".");
  return minus + (form === "money" ? text : text.replace(/\.?0+$/, ""));
};

const baseOf = (units: string) => Number(/^\(base (\d+)\)$/.exec(units)?.[1] ?? 0);
const isAboutList = (question: string) => /median|quartile|range|deviation/.test(question);

const swapped = (n: number) => {
  const digits = [...String(Math.abs(n))];
  if (digits.length < 2) return n;
  digits.splice(-2, 2, ...digits.slice(-2).reverse());
  return Math.sign(n) * +digits.join("");
};

/** The prime numbers that divide n, such as 2 and 3 for 72. */
const primesOf = (n: number) => {
  const primes: number[] = [];
  for (let p = 2, left = Math.abs(n); left > 1; p++) {
    if (p * p > left) p = left;
    if (left % p === 0) primes.push(p);
    while (left % p === 0) left /= p;
  }
  return primes;
};

const divisorsOf = (n: number) => {
  const divisors: number[] = [];
  for (let i = 1; i * i <= n; i++) if (n % i === 0) divisors.push(i, n / i);
  return divisors;
};

/** What is asked, without the story before it. */
const askedIn = (question: string) => question.split(/(?<=[.!]) (?=[A-Z])/).at(-1)!;

/** The numbers whose GCF or LCM is asked, or null. */
const sharedBy = (word: RegExp, { question }: Problem, right: Value, isShared: (n: number) => boolean) => {
  const isAsked = new RegExp(`(What is (the|their) |^\\$\\\\text\\{)(${word.source})\\b(?!.*(times|minus|plus))`);
  if (right[1] !== 1 || !isAsked.test(question)) return null;
  const numbers = (question.match(/\d+/g) ?? []).map(Number);
  return numbers.length > 1 && numbers.every(isShared) ? numbers : null;
};
const gcfOf = (problem: Problem, right: Value) =>
  sharedBy(/GCF|GCD|greatest common (?:factor|divisor)/, problem, right, (n) => n % right[0] === 0);
const lcmOf = (problem: Problem, right: Value) =>
  sharedBy(/LCM|least common multiple/, problem, right, (n) => right[0] % n === 0);

/** For an answer in another base: the same digits with one of them wrong. */
const otherDigits = (n: number, base: number) => {
  const digits = [...String(n)].map(Number);
  return digits.flatMap((digit, i) =>
    [1, base - 1].map((more) => valueOf(+digits.with(i, (digit + more) % base).join("")))
  );
};

/** What small slips lead to. */
const slips = (
  [top, bottom]: Value,
  form: Form,
  places: number,
  problem: Problem,
): Value[] => {
  const { question, units } = problem;
  const base = baseOf(units);
  if (base && base !== 10) return otherDigits(top, base);
  const near = (steps: number[]) => steps.flatMap((x) => [valueOf(top + x, bottom), valueOf(top - x, bottom)]);
  const doubled = [valueOf(top * 2, bottom), valueOf(top, bottom * 2)];
  // An even number would be easy to rule out.
  if (/prime number (that|smaller|greater|less)/.test(question)) return near([2, 4, 6, 8, 10, 12]);
  const [shared, multiples] = [gcfOf(problem, [top, bottom]), lcmOf(problem, [top, bottom])];
  // Other numbers that divide one of them.
  if (shared) return shared.flatMap(divisorsOf).map((x) => valueOf(x));
  if (multiples)
    return [
      ...multiples.flatMap((x) => [valueOf(top - x), valueOf(top + x)]),
      valueOf(multiples.reduce((a, b) => a * b)),
      ...doubled,
    ];
  if (form === "number") {
    // Beside 3200, 3199 would stand out.
    if (top % 10 === 0 && Math.abs(top) >= 100) {
      let zeros = 10;
      while (top % (zeros * 10) === 0 && zeros * 100 <= Math.abs(top)) zeros *= 10;
      return [...near([zeros, zeros * 2, zeros * 10]), ...doubled, valueOf(swapped(top)), valueOf(top / 10), valueOf(top * 10)];
    }
    // Beside 3^5 = 243, 3^4 and 3^6 are the likely ones.
    const [prime, other] = primesOf(top);
    if (/\^|log/.test(question) && !other && prime ** 3 <= top)
      return [...near([1, 2, 10]), ...[prime, prime * prime].flatMap((x) => [valueOf(top * x), valueOf(top, x)])];
    const small = Math.abs(top) < 10;
    return [
      ...near(small ? [1, 2, 3] : Math.abs(top) < 40 ? [1, 2, 4, 5, 10] : [1, 2, 10, 20]),
      ...doubled,
      valueOf(swapped(top)),
      // A slip with the zeros.
      ...(top % 10 ? [] : [valueOf(top / 10), valueOf(top * 10)]),
    ];
  }
  if (form === "fraction" || form === "mixed") {
    if (Math.abs(top) === 1 && bottom > 12) {
      const [prime, second = prime * prime] = primesOf(bottom);
      return [prime, second, 10].flatMap((x) => [valueOf(top, bottom * x), valueOf(top * x, bottom)]);
    }
    return [
      ...near([1, 2, bottom]),
      // Beside 1 7/10, nobody would believe elevenths.
      ...(bottom > 9 ? near([3, 4]) : [valueOf(top, bottom + 1), valueOf(top, Math.max(2, bottom - 1))]),
      ...(top ? [valueOf(bottom, top)] : []),
      ...doubled,
    ];
  }
  const unit = form === "money" ? [10, 100, 200, 500] : isAboutList(question) ? [5, 10, 15, 20] : places > 2 ? [2, 10, 100] : [1, 2, 10];
  const scale = form === "money" ? 100 : 10 ** places;
  const digits = top * scale / bottom;
  return [
    ...unit.flatMap((x) => [valueOf(digits + x, scale), valueOf(digits - x, scale)]),
    ...(form === "money" || isAboutList(question) ? [] : [valueOf(top * 10, bottom), valueOf(top, bottom * 10)]),
    ...doubled,
  ];
};

/** Where the slips are too few, as for an answer such as 1 or 1/2. */
const moreSlips = ([top, bottom]: Value, form: Form): Value[] => {
  if (form === "number") return [4, 5, 6, 7, 8].flatMap((x) => [valueOf(top + x), valueOf(top - x)]);
  if (form !== "fraction" && form !== "mixed") return [];
  const sign = Math.sign(top) || 1;
  const front = Math.floor(Math.abs(top) / bottom);
  return [[1, 3], [2, 3], [1, 4], [3, 4], [1, 5], [2, 5]].map(([a, b]) => valueOf(sign * (front * b + a), b));
};

/** The results along the way, and the numbers of the question. */
const fromWork = (question: string, steps: Step[] | null) => {
  const results = (steps ?? []).flatMap(({ math }) => math).flatMap((line) => {
    const last = line.replace(/\$/g, "").split(/[=≈]/).slice(1).at(-1)?.trim() ?? "";
    return new RegExp(`^-?${NUMBER}$`).test(last) ? [last] : [];
  });
  const given = question.match(new RegExp(NUMBER, "g")) ?? [];
  return [results, given].map((list) => list.map(readValue));
};

/** Whether a wrong answer could be below zero, as far as the question tells. */
const canBeNegative = (question: string) =>
  !/distance|how many|whole number|probability|area|perimeter|circumference|volume|radius|angle/i.test(question) &&
  (/[(,$ ]-\d/.test(question) || /(^|[^a-z])x([^a-z]|$)/.test(question) && question.includes("-"));

/** Nobody gets 0 here, however small the answer is. */
const NEVER_ZERO = /GCF|GCD|LCM|common|divisor|factor|root|\\sqrt|\^\{-?\d+\/|together|\\frac\{1\}\{n\}/;

/** The largest answer that the question leaves open. */
const mostOf = (problem: Problem, right: Value) => {
  const { question, units } = problem;
  const size = Math.abs(right[0] / right[1]);
  const asked = askedIn(question);
  const shared = gcfOf(problem, right);
  if (shared) return Math.min(...shared);
  const limits: number[] = [];
  const [, divisor] = /(?:\\(?:div|pmod) |divided by \$?)(\d+)\$/.exec(asked) ?? [];
  if (divisor && /the remainder|pmod/.test(asked)) limits.push(+divisor - 1);
  // Not "What is the smallest 3-digit number?"
  if (/\b(?:what|which)(?: is)?(?: the)?(?: [\w-]+){0,3} digit\b(?! numbers?\b)/i.test(asked)) limits.push(9);
  if (/smaller angle/.test(asked)) limits.push(180);
  if (/\b(?:probability|chance)\b/.test(asked) && !/\b(?:how many|odds|times)\b/i.test(asked))
    limits.push(units === "%" ? 100 : 1);
  // A decimal or percent below 1 to write as a fraction, or a fraction to write in lowest terms.
  if (/^\$[^+×-]*(overline|%)|lowest terms/.test(question)) limits.push(1);
  // A limit below the answer was read wrong.
  return Math.min(...limits.filter((x) => x >= size), (size || 1) * MOST_TIMES_OFF);
};

/** Leaves out what the question itself rules out: such a choice would need no work. */
const fits = (problem: Problem, right: Value, isSigned: boolean) => {
  const { question, units } = problem;
  const base = baseOf(units);
  const size = (x: Value) => Math.abs(x[0] / x[1]);
  const most = mostOf(problem, right);
  const isZeroFine = right[0] < 5 * right[1] && !units && !NEVER_ZERO.test(question);
  const least = Math.max(0, ...lcmOf(problem, right) ?? []);
  return (x: Value) =>
    (x[0] === 0 ? isZeroFine : x[0] > 0 || isSigned) &&
    size(x) <= most && size(x) >= least &&
    (x[0] === 0 || size(x) >= size(right) / MOST_TIMES_OFF) &&
    // "1 hours" would look wrong.
    !(size(x) === 1 && /^\w+s\b/.test(units)) &&
    !(base && [...String(x[0])].some((digit) => +digit >= base));
};

/** The problem's units, for a choice. Words in brackets only say how to write an answer. */
const unitsOf = (units: string) =>
  !units || units.startsWith("(") && !units.startsWith("(base ") ? "" : /^\w|^\(/.test(units) ? ` ${units}` : units;

/**
 * The same problem with five choices, or null if it doesn't have them. `steps` is how to work it
 * out, if that is known.
 */
export const withChoices = (
  problem: Problem,
  steps: Step[] | null,
  random: RandomInt,
): Problem | null => {
  if (problem.choices) return problem.choices.length === CHOICES ? problem : null;
  const text = problem.answer.replace(/^\$|\$$/g, "");
  if (!new RegExp(`^-?${NUMBER}$`).test(text)) return null;
  const right = readValue(text);
  const form = formOf(text, problem.format);
  const places = form === "decimal" ? text.length - 1 - text.indexOf(".") : 0;
  const { question } = problem;
  const isSigned = right[0] < 0 || canBeNegative(question);
  const isFit = fits(problem, right, isSigned);

  const chosen = [write(right, form, places)!];
  const isBelow = ([top, bottom]: Value) => top * right[1] < right[0] * bottom;
  // So that the answer isn't mostly the one in the middle.
  const below = random(CHOICES);
  const room = { true: below, false: CHOICES - 1 - below };
  const take = (values: Value[], most: number) => {
    const left = [...values];
    for (let taken = 0; left.length && taken < most && chosen.length < CHOICES;) {
      const [value] = left.splice(random(left.length), 1);
      const side = `${isBelow(value)}` as const;
      const written = room[side] > 0 && isFit(value) && write(value, form, places);
      if (!written || chosen.includes(written)) continue;
      chosen.push(written);
      room[side]--;
      taken++;
    }
  };
  const [results, given] = fromWork(question, steps);
  if (isSigned) {
    // The most common slip of all, so there is always room for it.
    const side = `${right[0] > 0}` as const;
    room[side] = Math.max(1, room[side]);
    take([valueOf(-right[0], right[1])], 1);
  }
  take(results, MOST_FROM_WORK);
  // The numbers of a list are good guesses at its median, but few others are asked for twice.
  if (isAboutList(question)) take(given, 1);
  const near = slips(right, form, places, problem);
  take(near, CHOICES);
  // One side can have too few.
  room.true = room.false = CHOICES;
  take(near, CHOICES);
  take(moreSlips(right, form), CHOICES);
  if (chosen.length < CHOICES) return null;

  const [answer, ...wrong] = chosen;
  const place = random(CHOICES);
  wrong.splice(place, 0, answer);
  const dollar = form === "money" ? "\\$" : "";
  return {
    ...problem,
    choices: wrong.map((x) => `${dollar}$${x}$${unitsOf(problem.units)}`),
    answer: LETTERS[place],
    format: "multiplechoice",
    any_form: false,
  };
};
