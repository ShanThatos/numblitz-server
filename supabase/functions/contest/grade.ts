// Grades a test the way number sense contests do, or general math contests.

import type { Question } from "./build.ts";
import { isGoodEstimate } from "./estimate.ts";

/** What an answer adds to the score. */
export interface Points {
  right: number;
  wrong: number;
  skipped: number;
}
/** Skipping costs as much as a wrong answer. */
export const NUMBER_SENSE_POINTS: Points = { right: 5, wrong: -4, skipped: -4 };
/** From the TMSCA mathematics tests of 2026-27. */
export const MATH_POINTS: Points = { right: 5, wrong: -2, skipped: 0 };

export type Mark = "right" | "wrong" | "skipped" | "not reached";

export interface Grade {
  score: number;
  right: number;
  /** Wrong or skipped. */
  missed: number;
  /** The last question with an answer, counting from 1, or 0 without answers. */
  reached: number;
  marks: Mark[];
}

const NUMBER = /^(0|[1-9]\d*)$/;
const DECIMAL = /^([1-9]\d*)?\.\d*[1-9]$/;
const FRACTION = /^([1-9]\d*)?\\frac\{([1-9]\d*)\}\{([1-9]\d*)\}$/;

const commonDivisor = (a: bigint, b: bigint): bigint => b ? commonDivisor(b, a % b) : a;

/**
 * The top and bottom of a number that is written as contests ask: fractions in lowest terms, and
 * no zero that could be left out. Null for any other text, such as 0.5, .50, 2/4 or 1 3/2.
 */
const readNumber = (text: string): [bigint, bigint] | null => {
  const [, minus, digits] = /^\$(-?)(.+)\$$/.exec(text) ?? [];
  if (!digits) return null;
  const sign = BigInt(minus ? -1 : 1);
  if (NUMBER.test(digits)) return [sign * BigInt(digits), BigInt(1)];
  if (DECIMAL.test(digits)) {
    const places = digits.length - 1 - digits.indexOf(".");
    return [sign * BigInt(digits.replace(".", "")), BigInt("1" + "0".repeat(places))];
  }
  const fraction = FRACTION.exec(digits);
  if (!fraction) return null;
  const [whole, top, bottom] = [fraction[1] ?? 0, fraction[2], fraction[3]].map(BigInt);
  const isReduced = bottom > BigInt(1) && commonDivisor(top, bottom) === BigInt(1);
  if (!isReduced || whole && top > bottom) return null;
  return [sign * (whole * bottom + top), bottom];
};

/** The same rules as lib/answers.ts in numblitz-app, which grades quizzes. Change both together. */
export const isCorrectAnswer = (
  given: string,
  { answer, any_form }: Pick<Question, "answer" | "any_form">,
) => {
  if (given === answer) return true;
  if (!any_form) return false;
  const [mine, right] = [readNumber(given), readNumber(answer)];
  return !!mine && !!right && mine[0] * right[1] === right[0] * mine[1];
};

/** An empty answer box still sends its LaTeX, but without any digit. */
export const isAnswered = (given: string | undefined): given is string =>
  given !== undefined && /[\dA-G]/.test(given);

const isRight = (given: string, question: Question) => {
  const { exact } = question;
  if (exact === undefined) return isCorrectAnswer(given, question);
  const whole = /^\$([1-9]\d*)\$$/.exec(given);
  return !!whole && isGoodEstimate(Number(whole[1]), exact);
};

/** Questions after the last answer cost nothing. */
export const gradeTest = (
  questions: Question[],
  answers: string[],
  points: Points = NUMBER_SENSE_POINTS,
): Grade => {
  const reached = questions.findLastIndex((_, i) => isAnswered(answers[i])) + 1;
  const marks = questions.map((question, i): Mark => {
    if (i >= reached) return "not reached";
    const given = answers[i];
    if (!isAnswered(given)) return "skipped";
    return isRight(given, question) ? "right" : "wrong";
  });
  const count = (kind: Mark) => marks.filter((mark) => mark === kind).length;
  const [right, wrong, skipped] = [count("right"), count("wrong"), count("skipped")];
  const score = right * points.right + wrong * points.wrong + skipped * points.skipped;
  return { score, right, missed: wrong + skipped, reached, marks };
};

/** A custom quiz has no points. Every question counts, so one that was never reached is skipped too. */
export const gradeQuiz = (questions: Question[], answers: string[]) => {
  const { right, marks } = gradeTest(questions, answers);
  return {
    right,
    missed: questions.length - right,
    marks: marks.map((mark) => mark === "not reached" ? "skipped" : mark),
  };
};
