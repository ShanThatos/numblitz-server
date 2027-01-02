import type { Problem } from "../problems/generator.ts";
import type { Step } from "../problems/steps.ts";

export interface Evident {
  two: boolean;
  five: boolean;
  isClear: boolean;
}

const UNKNOWN: Evident = { two: false, five: false, isClear: false };
const PRIMES = { two: 2, five: 5 };

const FACTOR = String.raw`\(?-?\d+\)?(?:\^\{?\d+\}?)?`;
const CALCULATION = new RegExp(
  String.raw`^${FACTOR}(?: (?:[+-]|\\times|\\div) ${FACTOR})+$|^${FACTOR.replace(/\?$/, "")}$`,
);

const numbersIn = (text: string) => (text.replace(/(\d),(?=\d{3})/g, "$1").match(/\d+/g) ?? []).map(Number);

const knownFrom = (text: string, given: number[], results: Map<number, Evident>): Evident => {
  if (!CALCULATION.test(text)) return UNKNOWN;
  const parts = [...text.matchAll(new RegExp(String.raw`(?:^|([+-]|\\times|\\div) )\(?-?(\d+)\)?`, "g"))]
    .map(([, sign, n]) => ({ sign, n: +n, known: results.get(+n) }));
  const canTell = (name: "two" | "five") => {
    const terms: boolean[] = [];
    let isZero = false;
    for (const { sign, n, known } of parts) {
      const isKnown = known?.[name] ?? true;
      const hasPrime = isKnown && n % PRIMES[name] === 0;
      if (!sign || /[+-]/.test(sign)) {
        terms.push(isKnown);
        isZero = hasPrime;
        continue;
      }
      const before = terms.pop()!;
      if (sign === "\\times") {
        isZero ||= hasPrime;
        terms.push(isZero || before && isKnown);
      } else {
        terms.push(before && isKnown && !hasPrime);
        isZero &&= terms.at(-1)!;
      }
    }
    return terms.every(Boolean);
  };
  return { two: canTell("two"), five: canTell("five"), isClear: parts.every(({ n }) => given.includes(n)) };
};

const fromSteps = (question: string, steps: Step[], answer: number): Evident => {
  const given = numbersIn(question);
  const results = new Map<number, Evident>();
  const formulas = steps.flatMap(({ math }) => math).flatMap((line) => line.match(/\$[^$]+\$/g) ?? []);
  for (const formula of formulas) {
    const [work, so] = formula.slice(1, -1).split(/, so /);
    const sides = work.split(" = ");
    const result = /^-?\d+$/.exec(sides.at(-1)!)?.[0];
    if (result) {
      const found = sides.slice(0, -1).map((side) => knownFrom(side, given, results));
      results.set(Math.abs(+result), found.find((x) => x.two || x.five) ?? UNKNOWN);
    }
    const last = /(\d+)$/.exec(so ?? "")?.[1];
    if (last && +last !== Math.abs(+(result ?? NaN))) results.set(+last, UNKNOWN);
  }
  return results.get(Math.abs(answer)) ?? UNKNOWN;
};

const fromCalculation = (question: string): Evident | null => {
  if (!/^\$(?:[\d. +-]|\\times|\\div)+\$$/.test(question)) return null;
  const divisors = [...question.matchAll(/\\div ([\d.]+)/g)].map(([, n]) => +n.replace(".", ""));
  return { two: divisors.every((n) => n % 2 > 0), five: divisors.every((n) => n % 5 > 0), isClear: true };
};

const fromWords = (question: string): Evident | null => {
  if (
    /\b(?:odd|even) (?:whole )?numbers?\b/.test(question) &&
    /What is the (?:smallest|largest|least|greatest|middle|first|last)(?: of them| (?:odd |even )?number)\b/.test(
      question,
    )
  ) return { two: true, five: false, isClear: true };
  if (
    /^What is the (?:square|cube) root of \$[\d,]+\$\?$|^\$\\sqrt\{\d+\}(?: (?:[+-]|\\times) \\sqrt\{\d+\})*\$$/.test(
      question,
    )
  ) {
    return { two: true, five: !/ [+-] /.test(question), isClear: true };
  }
  if (/What is the (?:largest|smallest) prime factor/.test(question)) return { two: true, five: false, isClear: true };
  const [, divisor] = /-digit number \$[\d\\, ]*n\$.* divisible by \$?(\d+)/.exec(question) ?? [];
  if (divisor) return { two: +divisor % 2 === 0, five: false, isClear: true };
  const [, by] =
    /remainder of \$[\d,]+ \\div (\d+)\$|^What is \$[\d,]+ \\pmod (\d+)\$/.exec(question)?.filter(Boolean) ?? [];
  if (by) return { two: +by % 2 === 0, five: +by % 5 === 0, isClear: true };
  if (/(?:What is (?:the|their) |\\text\{)(?:LCM|least common multiple)\b(?!.*(?:times|minus|plus))/.test(question)) {
    return { two: true, five: true, isClear: true };
  }
  if (
    /(?:What is (?:the|their) |\\text\{)(?:GC[DF]|greatest common (?:divisor|factor))\b(?!.*(?:times|minus|plus))/.test(
      question,
    )
  ) {
    const numbers = numbersIn(question);
    return { two: numbers.some((n) => n % 2 > 0), five: numbers.some((n) => n % 5 > 0), isClear: true };
  }
  return null;
};

export const evidentFrom = (
  { question, figure }: Problem,
  steps: Step[] | null,
  answer: number,
  isWhole: boolean,
): Evident => {
  // Nobody sees that a sum is even when its numbers are spread over a drawing.
  if (figure && steps?.some(({ math }) => math.some((line) => / [+-] /.test(line)))) return UNKNOWN;
  return fromCalculation(question) ??
    (isWhole ? fromWords(question) ?? fromSteps(question, steps ?? [], answer) : UNKNOWN);
};

export const agrees = ({ two, five }: Evident, choice: number, answer: number) =>
  (!two || (choice % 2 === 0) === (answer % 2 === 0)) &&
  // Beside small answers, multiples of 5 are as likely as others, and too few numbers would be left.
  (!five || Math.abs(answer) < (answer % 5 ? 20 : 10) || (choice % 5 === 0) === (answer % 5 === 0));
