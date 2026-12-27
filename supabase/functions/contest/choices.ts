// Gives a problem the five choices of a general math test: its answer and four wrong ones that
// someone could really get, such as a number from halfway through the work.
//
// A trick can name them itself, with @wrong (generator.ts). The others come from the work, from small
// slips, and from slips on those: if each came from the answer, the answer would be the one that all
// others look like.
//
// Every choice is written like the answer, as a whole number, decimal, fraction, mixed number or
// amount of money, and no two have the same value.

import type { Problem } from "../problems/generator.ts";
import type { Num } from "../problems/number.ts";
import type { RandomInt } from "../problems/random.ts";
import type { Step } from "../problems/steps.ts";
import { learnFrom } from "./alike.ts";
import { agrees, evidentFrom } from "./evident.ts";

export const CHOICES = 5;
const LETTERS = "ABCDE";
/** At most this many wrong choices come from the work. The others are small slips. */
const MOST_FROM_WORK = 2;
/** At most this many of the choices that a trick names are close to the answer, in the way of areAlike. */
const MOST_BESIDE = 2;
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
/** Whether only a calculation is asked, such as 2737 ÷ 17, whose answer anyone can guess roughly. */
const isCalculation = (question: string) => /^\$(?:[\d. +-]|\\times|\\div)+\$$/.test(question);
const isAboutList = (question: string) => /median|quartile|range|deviation/.test(question);

const swapped = (n: number) => {
  const digits = [...String(Math.abs(n))];
  // Nobody reads 30 as 03.
  if (digits.length < 2 || digits.length === 2 && digits[1] === "0") return n;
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
  // The last digit is easy to find, so a wrong one could be ruled out.
  return digits.slice(0, -1).flatMap((digit, i) =>
    [1, base - 1].map((more) => valueOf(+digits.with(i, (digit + more) % base).join("")))
  );
};

/** Whether two choices look as if one was made from the other: 238 and 248, 7 and 14, or 2/3 and 3/2. */
const areAlike = (a: Value, b: Value, scale: number, base: number) => {
  const [x, y] = [a, b].map(([top, bottom]) => top * scale / bottom);
  if (base) {
    const [p, q] = [`${x}`, `${y}`];
    return p.length === q.length && [...p].filter((digit, i) => digit !== q[i]).length === 1;
  }
  const times = Math.abs(x / y);
  if ([1, 2, 10, 1 / 2, 1 / 10].some((n) => Math.abs(times - n) < 1e-9)) return true;
  if (scale === 1 && a[1] * b[1] > 1)
    return a[0] === b[1] && a[1] === b[0] || a[1] === b[1] && Math.abs(a[0] - b[0]) <= 2;
  const gap = Math.round(Math.abs(x - y));
  return /^[125]0*$/.test(`${gap}`) || Number.isInteger(x) && swapped(x) === y;
};

/** What small slips lead to. */
const slips = (
  [top, bottom]: Value,
  form: Form,
  places: number,
  problem: Problem,
  /** All choices must be odd, or all even, and so on: only such slips help. */
  isEvident: boolean,
): Value[] => {
  const { question, units } = problem;
  const base = baseOf(units);
  if (base && base !== 10) return otherDigits(top, base);
  const near = (steps: number[]) => steps.flatMap((x) => [valueOf(top + x, bottom), valueOf(top - x, bottom)]);
  const isPlain = isCalculation(question);
  const isLarge = isPlain && Math.abs(top / bottom) >= 10;
  // Nobody takes 11258 for 1998 + 3631.
  const doubled = isLarge ? [] : [valueOf(top * 2, bottom), valueOf(top, bottom * 2)];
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
    if (isEvident)
      return [...near(top % 5 ? [2, 4, 6, 8, 10, 20] : [10, 20, 30]), ...doubled, valueOf(swapped(top))];
    const small = Math.abs(top) < 10;
    return [
      ...near(small ? [1, 2, 3] : Math.abs(top) < 40 ? [1, 2, 4, 5, 10] : isPlain && Math.abs(top) >= 400 ? [1, 2, 10, 20, 100] : [1, 2, 10, 20]),
      ...doubled,
      valueOf(swapped(top)),
      // A slip with the zeros. In a story, 300 beside 30 would stand out.
      ...(top % 10 || !isPlain ? [] : [valueOf(top / 10), valueOf(top * 10)]),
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
  // Half of a whole number ends in .5, a quarter in .25 or .75: beside 42.25, 42.27 would stand out.
  if (form === "decimal" && bottom % 2 === 0 && (bottom <= 16 || bottom % 8 === 0) && !/\.\d|round/i.test(question))
    return [...near([2, 4, 6, bottom, bottom * 2]), valueOf(top * 2, bottom)];
  const inDollars = top % bottom === 0;
  // Beside 260.00, 260.10 would stand out.
  const unit = form === "money" ? (inDollars ? [100, 200, 500, 1000] : [10, 100, 200, 500]) : isAboutList(question) ? [5, 10, 15, 20] : places > 2 ? [2, 10, 100] : [1, 2, 10];
  const scale = form === "money" ? 100 : 10 ** places;
  const digits = top * scale / bottom;
  // Everybody can see that the root of 19 is between 4 and 5.
  const isRounded = /rounded to the nearest (tenth|hundredth)/.test(question);
  return [
    ...unit.flatMap((x) => [valueOf(digits + x, scale), valueOf(digits - x, scale)]),
    ...(form === "money" || isAboutList(question) || isRounded ? [] : [valueOf(top * 10, bottom), valueOf(top, bottom * 10)]),
    ...(isRounded ? [] : doubled),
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
  const values = [results, given].map((list) => list.map(readValue));
  // The 9.3 of 32.77 + 9.3 is no result, only written as 9.30.
  const isGiven = (x: Value) => values[1].some((y) => x[0] === y[0] && x[1] === y[1]);
  return [values[0].filter((x) => !isGiven(x)), values[1]];
};

/** 36.39 - 3.8 with the last digits under each other, not the points: 36.39 - .38. */
const misaligned = (question: string): Value[] => {
  const [, a, sign, b] = /^\$(\d*\.\d+) ([+-]) (\d*\.\d+)\$$/.exec(question) ?? [];
  if (!a) return [];
  const [x, y] = [a, b].map((n) => n.length - 1 - n.indexOf("."));
  const places = Math.max(x, y);
  if (x === y) return [];
  const [top, other] = [a, b].map((n) => +n.replace(".", ""));
  return [valueOf(sign === "+" ? top + other : top - other, 10 ** places)];
};

/** Whether a wrong answer could be below zero, as far as the question tells. */
const canBeNegative = (question: string) =>
  !/distance|how many|positive (?:root|solution)|sum of all positive|\^2 \+ [a-z]\^2\$|whole number|probability|area|perimeter|circumference|volume|radius|angle/i.test(question) &&
  (/[(,$ ]-\d/.test(question) || /(^|[^a-z])x([^a-z]|$)/.test(question) && question.includes("-"));

/** Nobody gets 0 here, however small the answer is. */
const NEVER_ZERO = /GCF|GCD|LCM|common|divisor|factor|root|\\sqrt|\^\{-?\d+\/|together|\\frac\{1\}\{n\}|different ways|\bneeds?\b|per hour/;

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
  if (/\b(?:what|which)(?: is)?(?: the)?(?: [\w-]+){0,3} digit\b(?! numbers?\b)/i.test(asked) || /\$n\$ is a digit/.test(question))
    limits.push(9);
  if (/smaller angle/.test(asked)) limits.push(180);
  const [, below] = /positive whole numbers less than \$?(\d+)/.exec(asked) ?? [];
  if (below) limits.push(+below - 1);
  const [, hypotenuse] = /hypotenuse of \$(\d+)\$/.exec(question) ?? [];
  // Beside 3, 4 and 5 too few would be left.
  if (+hypotenuse > 5 && /other leg/.test(asked)) limits.push(+hypotenuse - 1);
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
  const isZeroFine = (right[0] < 5 * right[1] || /-digit number \$/.test(question)) && !units && !NEVER_ZERO.test(question);
  // "The largest prime number smaller than 65" can't be 67.
  const [, side, end] = /(?:prime|odd|even) number (?:that comes )?(smaller|less|before|larger|greater|after)(?: than)? \$?(\d[\d,]*)/.exec(question) ?? [];
  const limit = +(end ?? "").replaceAll(",", "");
  const isBeyond = (x: Value) =>
    !!side && (/smaller|less|before/.test(side) ? x[0] >= limit * x[1] : x[0] <= limit * x[1]);
  // 4.666… is 4 and a part, and 350% is 3 and a part.
  const [, whole, percent] = /^\$(?:(\d+)\.[^+-]*|(\d+)\\%)\$$/.exec(/times|div/.test(question) ? "" : question) ?? [];
  const wholePart = whole ? +whole : percent ? Math.floor(+percent / 100) : 0;
  const least = Math.max(0, ...lcmOf(problem, right) ?? []);
  // The answer can be a sum of such numbers.
  const hasLimit = !isBeyond(right);
  return (x: Value) =>
    (x[0] === 0 ? isZeroFine : x[0] > 0 || isSigned) &&
    size(x) <= most && size(x) >= least && !(hasLimit && isBeyond(x)) &&
    (!wholePart || wholePart !== Math.floor(size(right)) || Math.floor(size(x)) === wholePart) &&
    (x[0] === 0 || size(x) >= size(right) / MOST_TIMES_OFF) &&
    // "1 hours" would look wrong.
    !(size(x) === 1 && /^(\w+s|feet)\b/.test(units)) &&
    !(base && [...String(x[0])].some((digit) => +digit >= base));
};

/** The problem's units, for a choice. Words in brackets only say how to write an answer. */
const unitsOf = (units: string) =>
  !units || units.startsWith("(") && !units.startsWith("(base ") ? "" : /^\w|^\(/.test(units) ? ` ${units}` : units;

/**
 * The same problem with five choices, or null if it doesn't have them. `steps` is how to work it
 * out, if that is known, and `likely` the wrong answers that its trick names: the first ones first.
 * `others` are more problems of the same kind, which show what their answers have in common.
 */
export const withChoices = (
  problem: Problem,
  steps: Step[] | null,
  random: RandomInt,
  likely: Num[][] = [],
  others: Problem[] = [],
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

  const base = baseOf(problem.units);
  const [work, given] = fromWork(question, steps);
  // A part of 2737 ÷ 17, such as 100, is much too small to be all of it.
  const share = (x: Value) => x[0] * right[1] / (x[1] * right[0]);
  const results = (isCalculation(question) || /Roman numeral|Arabic numeral/.test(question)) && form === "number" && Math.abs(right[0]) >= 100
    ? work.filter((x) => share(x) > 0.6 && share(x) < 1.7)
    : work;
  const opposite = ([top, bottom]: Value) => valueOf(-top, bottom);
  const scale = base || form === "number" ? 1 : form === "money" ? 100 : form === "decimal" ? 10 ** places : 1;
  // The other forms have no last digit to look at.
  const evident = evidentFrom(problem, steps, right[0] * scale / right[1], form === "number" && !base);
  const alike = learnFrom(problem, right[0] / right[1], others);
  const isLikely = (value: Value) => {
    const digits = value[0] * scale / value[1];
    if (alike && !alike.agrees(value[0] / value[1])) return false;
    // A point in the wrong place is another matter.
    return !Number.isInteger(digits) || agrees(evident, digits, right[0] * scale / right[1]);
  };
  // These have only a few choices that make sense.
  const isNarrow = !!(gcfOf(problem, right) ?? lcmOf(problem, right));

  // A whole group of choices around one that is much too small would be easy to rule out.
  const isCloseTo = (a: Value, b: Value) => {
    const [x, y] = [a, b].map(([top, bottom]) => top / bottom);
    // Beside 21.69 + 8.4 = 30.09, three choices around 22 would be ruled out together.
    const most = isCalculation(question) ? 1.25 : 1.55;
    return base > 0 || form === "number" && Math.abs(x - y) <= 5 || x / y > 1 / most && x / y < most;
  };

  // Beside 200 × 16 = 3200, only round numbers look possible.
  const isRound = isCalculation(question) && form === "number" && Math.abs(right[0]) >= 100 && right[0] % 10 === 0;

  const slipsOf = (value: Value) => slips(value, form, places, problem, evident.two || evident.five).filter(isLikely);
  const pick = () => {
    const chosen = [write(right, form, places)!];
    const isBelow = ([top, bottom]: Value) => top * right[1] < right[0] * bottom;
    // So that the answer isn't mostly the one in the middle.
    const below = random(CHOICES);
    const room = { true: below, false: CHOICES - 1 - below };
    const wrong: Value[] = [];
    // A likely mistake may be one that a careful student rules out, but only one, and not at a glance.
    let unlikely = evident.isClear ? 1 : 0;
    const add = (value: Value, isAllowed: (side: "true" | "false") => boolean, isNamed = false) => {
      const side = `${isBelow(value)}` as const;
      const written = isAllowed(side) &&
        // The trick may also put 2.1 beside 21.
        (write(value, form, places) ?? (isNamed && form === "number" ? write(value, "decimal", 1) : null));
      if (!written || chosen.includes(written) || !isLikely(value) && ++unlikely > 1) return false;
      chosen.push(written);
      wrong.push(value);
      room[side]--;
      return true;
    };
    const take = (values: Value[], most: number) => {
      const left = [...values];
      for (let taken = 0; left.length && taken < most && chosen.length < CHOICES;) {
        const [value] = left.splice(random(left.length), 1);
        if (add(value, (side) => room[side] > 0 && isFit(value) && (!isRound || value[0] % (10 * value[1]) === 0))) taken++;
      }
    };
    // The trick knows best which ones make sense, and one of its first list always comes. In the first
    // round the others keep the answer from being mostly in the middle. In both rounds they keep it
    // from being the one that most others are close to.
    let beside = 0;
    for (const isAllowed of [(side: "true" | "false") => room[side] > 0, () => true])
      likely.forEach((group, i) => {
        const left = group.map(({ num, den }) => valueOf(Number(num), Number(den)));
        while (left.length && chosen.length < CHOICES) {
          const [value] = left.splice(random(left.length), 1);
          // Small numbers are all close to each other.
          const isBeside = Math.abs(right[0] / right[1]) >= 10 && areAlike(value, right, scale, base === 10 ? 0 : base);
          const isFirst = !wrong.length && i === 0 && likely.length > 1;
          if (isBeside && beside >= MOST_BESIDE) continue;
          if (add(value, isFirst ? () => true : isAllowed, true) && isBeside) beside++;
        }
      });
    // The most common slip of all, but if it always came, the answer would always be one of two opposites.
    if (isSigned && random(2)) {
      const side = `${right[0] > 0}` as const;
      room[side] = Math.max(1, room[side]);
      take([opposite(right)], 1);
    }
    take(misaligned(question), 1);
    take(results.filter(([top, bottom]) => !alike || alike.isPossibleSize(top / bottom)), MOST_FROM_WORK);
    // The numbers of a list are good guesses at its median, but few others are asked for twice.
    if (isAboutList(question)) take(given.filter(isLikely), 1);
    const near = [...slipsOf(right)];
    if (near.length < 2 * CHOICES) near.push(...(alike?.near ?? []).map((x) => valueOf(x)).filter(isLikely));
    // In a calculation the last digit alone would tell the answer, unless other choices have it too.
    if (isCalculation(question) || !isNarrow && evident.two && evident.five && Math.abs(right[0]) >= 20) {
      const scale = 10 ** places;
      const sameEnd = ([top, bottom]: Value) =>
        [10, -10, 20, -20, 100, -100].map((x) => valueOf(top * scale + x * bottom, bottom * scale)).filter((x) => isCloseTo(x, right) && isLikely(x));
      const before = wrong.length;
      take(sameEnd(right), 1);
      if (wrong.length > before) take(sameEnd(wrong[before]), 1);
    }
    take(near, isNarrow ? CHOICES : 1);
    // If most choices had the same sign, that would be the right one.
    const other = wrong.find(([top, bottom]) => top && top * right[1] !== -right[0] * bottom);
    if (isSigned && other && random(3)) take([opposite(other)], 1);
    // The next ones are slips from a wrong choice, so that the answer isn't what all others look like.
    for (let i = 0; i < wrong.length && !isNarrow; i++)
      // In another base they keep the last digit, so a wrong one would come again and again.
      if (isCloseTo(wrong[i], right) && (!base || base === 10 || wrong[i][0] % 10 === right[0] % 10))
        take(slipsOf(wrong[i]).filter((x) => isCloseTo(x, wrong[i])), 1);
    if (isSigned) near.push(...near.map(opposite));
    take(near, CHOICES);
    // One side can have too few.
    room.true = room.false = CHOICES;
    take(near, CHOICES);
    take(moreSlips(right, form).filter(isLikely), CHOICES);
    // Better a choice that some can rule out than none.
    unlikely = -CHOICES;
    take([...near, ...slips(right, form, places, problem, false), ...moreSlips(right, form)], CHOICES);
    return { chosen, values: [right, ...wrong] };
  };

  // Nobody should find the answer by looking for the choice that most others are close to. It may be
  // that one now and then, or it could be ruled out.
  let picked = pick();
  for (let tries = 0; tries < 20; tries++) {
    const [ofRight, ...others] = picked.values.map((x) =>
      picked.values.filter((y) => y !== x && areAlike(x, y, scale, base === 10 ? 0 : base)).length
    );
    if (ofRight < Math.max(...others) || !random(6)) break;
    picked = pick();
  }
  const { chosen } = picked;
  if (chosen.length < CHOICES) return null;

  const [answer, ...choices] = chosen;
  // They were chosen in the order of how likely each mistake is, which must not show.
  for (let i = choices.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [choices[i], choices[j]] = [choices[j], choices[i]];
  }
  const place = random(CHOICES);
  choices.splice(place, 0, answer);
  const dollar = form === "money" ? "\\$" : "";
  return {
    ...problem,
    choices: choices.map((x) => `${dollar}$${x}$${unitsOf(problem.units)}`),
    answer: LETTERS[place],
    format: "multiplechoice",
    any_form: false,
  };
};
