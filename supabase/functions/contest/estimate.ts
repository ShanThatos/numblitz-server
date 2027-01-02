// Estimation problems. Every 10th question of a number sense contest is one, and any whole
// number within 5% of the exact answer is right. plain.ts works them out, from their text.
// The quizzes of the pages about estimating ask the same problems (`PAGES`). Such a page is a row in
// `mathgen_models` with the format "estimate" and no code.

import type { Problem } from "../problems/generator.ts";
import type { RandomInt } from "../problems/random.ts";
import type { Level, Question } from "./build.ts";

type Between = (low: number, high: number) => number;
interface Asked {
  question: string;
  exact: number;
  units?: string;
}
type Kind = (between: Between) => Asked;

const formula = (tex: string, exact: number): Asked => ({ question: `$${tex}$`, exact });

const oneOf = <T>(items: T[], between: Between) => items[between(0, items.length - 1)];

/** Not a round number, so that there is something to estimate. */
const notRound = (n: number) => n < 10 || n % 10 ? n : n + 1;

/** A number with one decimal place that isn't 0: 919 is 91.9. */
const tenths = (n: number) => (n % 10 ? n : n + 3) / 10;

/** Whether a square is worth knowing, or the number is right beside a round one: 41² is about 40². */
const isEasyToSquare = (n: number) => n <= 25 || n % 5 === 0 || [1, 9].includes(n % 10);
const easyToSquare = (low: number, high: number, between: Between): number => {
  const n = between(low, high);
  return isEasyToSquare(n) ? n : easyToSquare(low, high, between);
};

const sum: Kind = (between) => {
  const [a, b, c] = [between(2112, 5987), between(1112, 2987), between(312, 987)];
  return formula(`${a} + ${b} - ${c}`, a + b - c);
};
const longSum: Kind = (between) => {
  const [a, b, c] = [between(312, 987), between(12, 98), between(2112, 9887)];
  return formula(`${a} + ${b} + ${c}`, a + b + c);
};
const sumOfFour = (large: [number, number], small: [number, number]): Kind => (between) => {
  const left = [large, large, small, small].map(([low, high]) => between(low, high));
  const numbers = Array.from({ length: 4 }, () => left.splice(between(0, left.length - 1), 1)[0]);
  return formula(numbers.join(" + "), numbers.reduce((a, b) => a + b));
};
const fourSmall = sumOfFour([112, 987], [12, 98]);
const fourLarge = sumOfFour([2112, 9887], [212, 987]);
const mixedFive: Kind = (between) => {
  const first = between(6112, 9887);
  const rest = [between(1112, 2487), between(1112, 2487), between(212, 987), between(212, 987)];
  const signs = rest.map(() => between(0, 1) ? 1 : -1);
  // At least one is taken away.
  if (!signs.includes(-1)) signs[between(0, 3)] = -1;
  const total = rest.reduce((sum, n, i) => sum + signs[i] * n, first);
  // Rounding to hundreds must be close enough.
  if (total < 3000) return mixedFive(between);
  return formula(
    `${first}${rest.map((n, i) => ` ${signs[i] > 0 ? "+" : "-"} ${n}`).join("")}`,
    total,
  );
};

const productAndSum: Kind = (between) => {
  const [a, b, c] = [between(112, 488), between(12, 88), between(112, 988)];
  return formula(`${a} \\times ${b} + ${c}`, a * b + c);
};
const product = (first: [number, number], second: [number, number]): Kind => (between) => {
  const [a, b] = [between(...first), between(...second)].map(notRound);
  return formula(`${a} \\times ${b}`, a * b);
};
const byTwoDigits = product([112, 988], [12, 88]);
const byThreeDigits = product([112, 988], [112, 988]);
const largeProduct = product([1112, 9888], [112, 988]);
/** Both are right beside a round number: 302 × 41. */
const easyProduct: Kind = (between) => {
  const near = (n: number) => n + oneOf([-2, -1, 1, 2], between);
  const [a, b] = [near(between(2, 9) * 100), near(between(2, 9) * 10)];
  return formula(`${a} \\times ${b}`, a * b);
};
const threeProduct: Kind = (between) => {
  const [a, b, c] = [between(12, 38), between(12, 38), between(12, 38)].map(notRound);
  return formula(`${a} \\times ${b} \\times ${c}`, a * b * c);
};
/** 306 × 976 + 215 × 976 */
const sharedProducts: Kind = (between) => {
  const [a, b, c] = [between(112, 688), between(112, 688), between(112, 988)];
  const [first, second] = between(0, 1)
    ? [`${a} \\times ${c}`, `${b} \\times ${c}`]
    : [`${c} \\times ${a}`, `${c} \\times ${b}`];
  return formula(`${first} + ${second}`, (a + b) * c);
};
const twoProducts: Kind = (between) => {
  const [a, b, c, d] = [between(112, 488), between(21, 88), between(112, 488), between(21, 88)];
  return formula(`${a} \\times ${b} + ${c} \\times ${d}`, a * b + c * d);
};
/** 387 × 62 ÷ 21, where the last two nearly cancel. */
const productThenQuotient: Kind = (between) => {
  const divisor = between(21, 48);
  const times = between(2, 9);
  const b = divisor * times + oneOf([-1, 1], between);
  const a = between(112, 988);
  return formula(`${a} \\times ${b} \\div ${divisor}`, a * b / divisor);
};

const timesDecimal: Kind = (between) => {
  const [a, b] = [between(1012, 3988), tenths(between(217, 933))];
  return formula(between(0, 1) ? `${a} \\times ${b}` : `${b} \\times ${a}`, a * b);
};
/** A number that is almost `top` / `bottom` of `whole`: 4286 is almost 3/7 of 10,000. */
interface Part {
  top: number;
  bottom: number;
  whole: number;
}
const partOf = (top: number, bottom: number, digits: number[]): [string, Part][] =>
  digits.map((count) => {
    const whole = 10 ** count;
    // 571428 is 4 × 142857, and has no digit that is rounded.
    const cut = count === 6 ? Math.floor : Math.round;
    return [`${cut(whole * top / bottom)}`, { top, bottom, whole }];
  });
const PARTS_OF_100: Record<string, Part> = Object.fromEntries(
  Object.entries({ "33.333": 3, "16.667": 6, "14.2857": 7, "12.5": 8, "11.111": 9 })
    .map(([text, bottom]) => [text, { top: 1, bottom, whole: 100 }]),
);
const SEVENTH = Object.fromEntries(partOf(1, 7, [4, 5, 6]));
const SEVENTHS = Object.fromEntries([2, 3, 4, 5, 6].flatMap((top) => partOf(top, 7, [4, 5, 6])));
const OTHER_PARTS = Object.fromEntries(
  [[1, 3], [2, 3], [1, 6], [5, 6], [1, 9]].flatMap(([top, bottom]) => partOf(top, bottom, [4, 5])),
);
export const PARTS: Record<string, Part> = {
  ...PARTS_OF_100,
  ...SEVENTH,
  ...SEVENTHS,
  ...OTHER_PARTS,
};
const timesPart = (parts: Record<string, Part>, [low, high]: [number, number]): Kind => {
  const texts = Object.keys(parts);
  return (between) => {
    const part = oneOf(texts, between);
    const { bottom } = parts[part];
    // Near a small number, one more or less would be too far away.
    const times = between(Math.ceil(low / bottom), Math.floor(high / bottom));
    const n = bottom * times + oneOf([-1, 0, 1], between);
    return formula(between(0, 1) ? `${part} \\times ${n}` : `${n} \\times ${part}`, +part * n);
  };
};
/** 14.2857 × 637 */
const partOfHundred = timesPart(PARTS_OF_100, [42, 882]);
/** 142857 × 63, or 1429 × 356 */
const seventh = timesPart(SEVENTH, [42, 688]);
/** 428571 × 56 */
const severalSevenths = timesPart(SEVENTHS, [42, 288]);
/** 3333 × 246, or 8333 × 72 */
const otherPart = timesPart(OTHER_PARTS, [42, 488]);
/** 566 × 12 5/6 */
const timesMixed: Kind = (between) => {
  const bottom = between(3, 10);
  const top = oneOf([1, bottom - 1], between);
  const [n, whole] = [between(112, 848), between(3, 18)];
  const mixed = `${whole}\\frac{${top}}{${bottom}}`;
  return formula(
    between(0, 1) ? `${n} \\times ${mixed}` : `${mixed} \\times ${n}`,
    n * (whole + top / bottom),
  );
};
const percent: Kind = (between) => {
  const p = between(11, 91);
  const [part, n] = [p % 5 ? p : p + 1, between(412, 9888)];
  return { question: `What is $${part}\\%$ of $${n}$?`, exact: part * n / 100 };
};

/** 24.98% of 27,900, which is almost a fourth of it. */
export const NEAR_PERCENTS: Record<
  string,
  [words: string, top: number, bottom: number]
> = {
  "9.98": ["a tenth", 1, 10],
  "10.03": ["a tenth", 1, 10],
  "12.49": ["an eighth", 1, 8],
  "19.97": ["a fifth", 1, 5],
  "20.04": ["a fifth", 1, 5],
  "24.98": ["a fourth", 1, 4],
  "25.02": ["a fourth", 1, 4],
  "33.3": ["a third", 1, 3],
  "49.9": ["half", 1, 2],
  "50.2": ["half", 1, 2],
  "66.7": ["two thirds", 2, 3],
  "74.9": ["three fourths", 3, 4],
  "75.1": ["three fourths", 3, 4],
};
const nearPercent: Kind = (between) => {
  const part = oneOf(Object.keys(NEAR_PERCENTS), between);
  const n = between(41, 988) * 10 * oneOf([1, 1, 10], between);
  return {
    question: `What is $${part}\\%$ of $${n}$?`,
    exact: +part * n / 100,
  };
};

const quotient = (
  [least, most]: [number, number],
  [low, high]: [number, number],
): Kind =>
(between) => {
  const divisor = between(least, most);
  const dividend = divisor * between(low, high) + between(1, divisor - 1);
  return formula(`${dividend} \\div ${divisor}`, dividend / divisor);
};
const largeQuotient = quotient([21, 49], [310, 3890]);
const quotientOfThousands = quotient([18, 79], [210, 890]);
/** 5616 ÷ 39.4 */
const byDecimal: Kind = (between) => {
  const divisor =
    (between(2, 9) * 100 + oneOf([-9, -8, -7, -6, -4, -3, -2, 2, 3, 4, 6, 7, 8, 9], between)) / 10;
  const dividend = Math.round(divisor * between(112, 890));
  return formula(`${dividend} \\div ${divisor}`, dividend / divisor);
};

const root = (low: number, high: number): Kind => (between) => {
  const n = between(low, high);
  return formula(`\\sqrt{${n}}`, Math.sqrt(n));
};
const smallRoot = root(1500, 9400);
/** The roots of old elementary tests are of numbers up to 64,000. */
const elementaryRoot = root(12_000, 98_000);
const middleRoot = root(12_000, 940_000);
const largeRoot = root(940_000, 9_900_000);
const cubeRoot: Kind = (between) => {
  const n = between(31_000, 980_000);
  return { question: `What is the cube root of $${n}$?`, exact: Math.cbrt(n) };
};
/** The numbers are so close together that their average is almost the answer. */
const twoRoots: Kind = (between) => {
  const a = between(212, 588);
  const b = Math.round(a * between(108, 149) / 100);
  const [first, second] = between(0, 1) ? [a, b] : [b, a];
  return formula(`\\sqrt{${first}} \\times \\sqrt{${second}}`, Math.sqrt(a * b));
};
const rootTimesCubeRoot: Kind = (between) => {
  const n = between(712, 3988);
  return formula(`\\sqrt[3]{${n}} \\times \\sqrt{${n}}`, Math.cbrt(n) * Math.sqrt(n));
};
/** 101 × √52,900, where the root is a whole number. */
const timesRoot: Kind = (between) => {
  const n = oneOf([1, 2, 3, 4, 5, 6], between) * 100 +
    oneOf([-3, -2, -1, 1, 2, 3], between);
  const root = between(11, 48) * 10;
  return formula(`${n} \\times \\sqrt{${root * root}}`, n * root);
};
const square: Kind = (between) => {
  const n = notRound(between(112, 488));
  return formula(`${n}^2`, n * n);
};
const cube: Kind = (between) => {
  const n = notRound(between(21, 69));
  return formula(`${n}^3`, n ** 3);
};
const fourthPower: Kind = (between) => {
  const n = notRound(between(12, 25));
  return formula(`${n}^4`, n ** 4);
};
/** 71³ ÷ 69², which is about 70. */
const cubeBySquare: Kind = (between) => {
  const times = oneOf([1, 1, 2, 3, 4], between);
  const other = times === 1 ? between(63, 290) : between(21, 69);
  const n = times === 1 ? other + oneOf([-1, 1], between) : other * times;
  return formula(`${n}^3 \\div ${other}^2`, n ** 3 / other ** 2);
};
const sumOfSquares: Kind = (between) => {
  const n = between(12, 30);
  return formula(`1^2 + 2^2 + 3^2 + \\dots + ${n}^2`, n * (n + 1) * (2 * n + 1) / 6);
};

/** 21π × 1994 */
const timesPi: Kind = (between) => {
  const [times, n] = [between(11, 29), between(1112, 4588)];
  return formula(`${times}\\pi \\times ${n}`, times * Math.PI * n);
};
const powerOfPi: Kind = (between) => {
  const exponent = between(4, 9);
  // Two powers that are far apart would be the same question as one.
  if (exponent > 6 || between(0, 1)) return formula(`\\pi^${exponent}`, Math.PI ** exponent);
  return formula(
    `\\pi^${exponent} + \\pi^${exponent - 1}`,
    Math.PI ** exponent + Math.PI ** (exponent - 1),
  );
};
/** With π and e, the base of natural logarithms: π³ × e², or 6 × e⁴. */
const powersOfE: Kind = (between) => {
  const power = between(2, 4);
  if (between(0, 2)) {
    const times = between(12, 88);
    return formula(`${times} \\times e^${power}`, times * Math.E ** power);
  }
  const other = between(2, 3);
  return formula(`\\pi^${other} \\times e^${power}`, Math.PI ** other * Math.E ** power);
};

const areaOfCircle: Kind = (between) => {
  const r = easyToSquare(12, 81, between);
  return {
    question: `What is the area of a circle with a radius of $${r}$?`,
    exact: Math.PI * r * r,
  };
};
const aroundCircle: Kind = (between) => {
  const d = between(112, 988);
  return {
    question: `What is the circumference of a circle with a diameter of $${d}$?`,
    exact: Math.PI * d,
  };
};
const outsideOfSphere: Kind = (between) => {
  const r = easyToSquare(12, 91, between);
  return {
    question: `What is the surface area of a sphere with a radius of $${r}$?`,
    exact: 4 * Math.PI * r * r,
  };
};
const volumeOfSphere: Kind = (between) => {
  const r = oneOf(
    [15, 25, 50, 59, 60, 61, 69, 70, 71, 79, 80, 81, 89, 90, 91, 20, 30, 40],
    between,
  );
  return {
    question: `What is the volume of a sphere with a radius of $${r}$?`,
    exact: 4 / 3 * Math.PI * r ** 3,
  };
};
const volumeOfBox: Kind = (between) => {
  const [a, b, c] = [between(12, 58), between(12, 58), between(12, 58)].map(notRound);
  return {
    question: `What is the volume of a box that is $${a}$ inches long, $${b}$ inches wide ` +
      `and $${c}$ inches high?`,
    exact: a * b * c,
    units: "cubic inches",
  };
};
const outsideOfTetrahedron: Kind = (between) => {
  const edge = easyToSquare(12, 61, between);
  return {
    question: `What is the surface area of a regular tetrahedron with edges of $${edge}$?`,
    exact: Math.sqrt(3) * edge * edge,
  };
};
const throughCube: Kind = (between) => {
  const edge = between(212, 988);
  return {
    question: `How long is the inner diagonal of a cube with edges of $${edge}$?`,
    exact: Math.sqrt(3) * edge,
  };
};
const heightOfTriangle: Kind = (between) => {
  const side = between(112, 988);
  return {
    question: `What is the height of an equilateral triangle with sides of $${side}$?`,
    exact: Math.sqrt(3) / 2 * side,
  };
};
const squareFromDiagonal: Kind = (between) => {
  const d = notRound(between(212, 588));
  return { question: `What is the area of a square with a diagonal of $${d}$?`, exact: d * d / 2 };
};

/** How many small units are in some large ones. */
export interface Amount {
  small: string;
  large: string;
  /** Multiplied, how many of the small ones a large one has. */
  steps: number[];
  /** Why, in a sentence. */
  fact: string;
  most: number;
  least: number;
}
export const AMOUNTS: Amount[] = [
  {
    small: "feet",
    large: "miles",
    steps: [5280],
    fact: "A mile is 5280 feet.",
    least: 12,
    most: 88,
  },
  {
    small: "yards",
    large: "miles",
    steps: [1760],
    fact: "A mile is 1760 yards.",
    least: 12,
    most: 88,
  },
  {
    small: "inches",
    large: "miles",
    steps: [5280, 12],
    fact: "A mile is 5280 feet, and a foot is 12 inches.",
    least: 2,
    most: 9,
  },
  {
    small: "ounces",
    large: "pounds",
    steps: [16],
    fact: "A pound is 16 ounces.",
    least: 112,
    most: 988,
  },
  {
    small: "fluid ounces",
    large: "gallons",
    steps: [128],
    fact: "A gallon is 128 fluid ounces.",
    least: 13,
    most: 88,
  },
  {
    small: "pounds",
    large: "tons",
    steps: [2000],
    fact: "A ton is 2000 pounds.",
    least: 112,
    most: 988,
  },
  {
    small: "square inches",
    large: "square feet",
    steps: [144],
    fact: "A square foot is 12 × 12 = 144 square inches.",
    least: 13,
    most: 88,
  },
  {
    small: "cubic inches",
    large: "gallons",
    steps: [231],
    fact: "A gallon is 231 cubic inches.",
    least: 13,
    most: 88,
  },
  {
    small: "hours",
    large: "days",
    steps: [24],
    fact: "A day has 24 hours.",
    least: 112,
    most: 988,
  },
  {
    small: "minutes",
    large: "days",
    steps: [24, 60],
    fact: "A day has 24 hours, and an hour has 60 minutes.",
    least: 3,
    most: 31,
  },
  {
    small: "hours",
    large: "years of 365 days",
    steps: [365, 24],
    fact: "A year has 365 days, and a day has 24 hours.",
    least: 2,
    most: 12,
  },
  {
    small: "seconds",
    large: "hours",
    steps: [60, 60],
    fact: "An hour has 60 minutes, and a minute has 60 seconds.",
    least: 12,
    most: 48,
  },
];
const amountOf = (amounts: Amount[]): Kind => (between) => {
  const { small, large, steps, least, most } = oneOf(amounts, between);
  const n = notRound(between(least, most));
  return {
    question: `About how many ${small} are in $${n}$ ${large}?`,
    exact: steps.reduce((a, b) => a * b, n),
  };
};
// 2000 × 438 needs no estimate, and grades 3 to 5 know neither areas in inches nor cubic inches.
const isShort = ({ small }: Amount) => small !== "pounds";
const amount = amountOf(AMOUNTS.filter(isShort));
const easyAmount = amountOf(AMOUNTS.filter((x) => isShort(x) && !/square|cubic/.test(x.small)));

const NAMES = ["Mia", "Leo", "Ava", "Omar", "Ruby", "Theo", "Nora", "Luis"];
const story: Kind = (between) => {
  if (between(0, 1)) {
    const cents = between(48, 119) * 25;
    const pay = cents % 100 ? cents : cents + 25;
    const hours = between(18, 88);
    const name = oneOf(NAMES, between);
    return {
      question: `${name} earns $${(pay / 100).toFixed(2)}$ dollars an hour. ` +
        `About how many dollars does ${name} earn in $${hours}$ hours?`,
      exact: pay * hours / 100,
    };
  }
  const [each, n] = [tenths(between(212, 488)), between(13, 88)];
  const [known, asked] = oneOf([
    ["A car goes $#$ miles on a gallon of gas.", "miles does it go on $#$ gallons?"],
    ["A train goes $#$ miles an hour.", "miles does it go in $#$ hours?"],
    ["A printer makes $#$ pages a minute.", "pages does it make in $#$ minutes?"],
    ["One box weighs $#$ pounds.", "pounds do $#$ boxes weigh?"],
    ["One board is $#$ inches long.", "inches long are $#$ boards in a row?"],
  ], between);
  return {
    question: `${known.replace("#", `${each}`)} About how many ${asked.replace("#", `${n}`)}`,
    exact: each * n,
  };
};

/** The kinds that each page teaches. The sum of squares has none: it needs its formula first. */
export const PAGES: Record<string, Kind[]> = {
  estimating_sums: [fourSmall, longSum, fourLarge, sum, mixedFive],
  estimating_products: [
    easyProduct,
    byTwoDigits,
    byThreeDigits,
    largeProduct,
    timesDecimal,
    timesMixed,
    threeProduct,
    volumeOfBox,
    productAndSum,
    sharedProducts,
    twoProducts,
    story,
  ],
  estimating_quotients: [
    quotientOfThousands,
    largeQuotient,
    byDecimal,
    productThenQuotient,
  ],
  estimating_percents: [percent, nearPercent],
  estimating_parts_of_100: [partOfHundred, seventh, severalSevenths, otherPart],
  estimating_powers: [square, cube, fourthPower, cubeBySquare],
  estimating_roots: [
    smallRoot,
    elementaryRoot,
    middleRoot,
    largeRoot,
    cubeRoot,
    twoRoots,
    rootTimesCubeRoot,
    timesRoot,
  ],
  estimating_units: [easyAmount, amount],
  estimating_shapes: [
    areaOfCircle,
    aroundCircle,
    outsideOfSphere,
    volumeOfSphere,
    throughCube,
    heightOfTriangle,
    outsideOfTetrahedron,
    squareFromDiagonal,
  ],
  estimating_pi_and_e: [timesPi, powerOfPi, powersOfE],
};
const NO_PAGE = "estimate";
const pageOf = (kind: Kind) =>
  Object.keys(PAGES).find((page) => PAGES[page].includes(kind)) ?? NO_PAGE;

const ask = (kind: Kind, name: string, random: RandomInt) => {
  const { question, exact, units = "" } = kind((low, high) => low + random(high - low + 1));
  return {
    name,
    question,
    choices: null,
    answer: `$${Math.round(exact)}$`,
    format: "number",
    units,
    rtl: false,
    any_form: false,
    exact,
  };
};

/** The kinds of a page that elementary tests ask, or all of them where they ask none. */
const elementaryKinds = (page: string) => {
  const asked = PAGES[page].filter((kind) => KINDS.elementary.some((kinds) => kinds.includes(kind)));
  return asked.length ? asked : PAGES[page];
};

/** Asks all kinds of a page about equally often, and no question twice. */
export const makeEstimateQuiz = (
  page: string,
  amount: number,
  random: RandomInt,
  isElementary = false,
): (Problem & { exact: number })[] => {
  const all = isElementary ? elementaryKinds(page) : PAGES[page];
  const problems = new Map<string, ReturnType<typeof ask>>();
  let kinds: Kind[] = [];
  for (let tries = 0; problems.size < amount; tries++) {
    if (tries > 100 * amount) throw new Error(`${page} has too few problems`);
    if (!kinds.length) kinds = [...all];
    const [kind] = kinds.splice(random(kinds.length), 1);
    const problem = ask(kind, page, random);
    problems.set(problem.question, problem);
  }
  return [...problems.values()];
};

/** Twice as likely: real tests ask for only about one shape in three tests. */
const twice = (kinds: Kind[]) => [...kinds, ...kinds];

/** For questions 10, 20 and so on, from easy to hard. No test has the same kind twice. */
export const KINDS: Record<Level, Kind[][]> = {
  elementary: [
    [fourSmall, fourLarge, longSum, sum],
    [mixedFive, sum, fourLarge, easyProduct, longSum, quotientOfThousands],
    [easyProduct, timesDecimal, productAndSum, byTwoDigits, nearPercent, story],
    [
      byTwoDigits,
      percent,
      story,
      timesDecimal,
      nearPercent,
      quotientOfThousands,
      easyAmount,
    ],
    [
      byThreeDigits,
      easyAmount,
      timesMixed,
      quotientOfThousands,
      percent,
      timesRoot,
      smallRoot,
    ],
    [
      byThreeDigits,
      square,
      easyAmount,
      elementaryRoot,
      timesMixed,
      timesRoot,
      largeQuotient,
    ],
    [
      smallRoot,
      elementaryRoot,
      volumeOfBox,
      threeProduct,
      sharedProducts,
      cubeBySquare,
      square,
    ],
    [
      largeQuotient,
      threeProduct,
      sharedProducts,
      timesRoot,
      volumeOfBox,
      cubeBySquare,
      productThenQuotient,
      twoProducts,
    ],
  ],
  middle: [
    [fourLarge, mixedFive, sum, longSum],
    [
      byTwoDigits,
      quotientOfThousands,
      productAndSum,
      easyProduct,
      timesDecimal,
      nearPercent,
    ],
    [
      largeQuotient,
      byThreeDigits,
      timesDecimal,
      square,
      middleRoot,
      middleRoot,
      otherPart,
      amount,
      threeProduct,
      twoProducts,
    ],
    [
      largeRoot,
      largeRoot,
      byDecimal,
      partOfHundred,
      seventh,
      percent,
      nearPercent,
      story,
      sharedProducts,
      threeProduct,
      threeProduct,
    ],
    [
      cubeRoot,
      cubeRoot,
      cubeRoot,
      timesRoot,
      twoRoots,
      timesMixed,
      largeProduct,
      severalSevenths,
      twoProducts,
      threeProduct,
      volumeOfBox,
    ],
    [
      cubeRoot,
      cubeRoot,
      twoRoots,
      powerOfPi,
      powersOfE,
      productThenQuotient,
      amount,
      fourthPower,
    ],
    [
      powersOfE,
      timesPi,
      cube,
      cubeBySquare,
      threeProduct,
      amount,
      productThenQuotient,
      aroundCircle,
    ],
    [
      ...twice([
        rootTimesCubeRoot,
        story,
        amount,
        twoRoots,
        timesPi,
        powerOfPi,
        cubeRoot,
      ]),
      areaOfCircle,
      outsideOfSphere,
      volumeOfSphere,
      outsideOfTetrahedron,
      throughCube,
      squareFromDiagonal,
      heightOfTriangle,
      sumOfSquares,
    ],
  ],
};

/** The questions, by their places in the test. */
export const makeEstimates = (level: Level, random: RandomInt): [number, Question][] => {
  const used = new Set<Kind>();
  return KINDS[level].map((kinds, i) => {
    const free = kinds.filter((kind) => !used.has(kind));
    const kind = free[random(free.length)];
    used.add(kind);
    return [(i + 1) * 10, ask(kind, pageOf(kind), random)];
  });
};

export const isGoodEstimate = (given: number, exact: number) =>
  Number.isInteger(given) && Math.abs(given - exact) <= exact * 0.05 + 1e-9;
