// Grades a test the way number sense contests do.

import type { Question } from "./build.ts";
import { isGoodEstimate } from "./estimate.ts";

const RIGHT_POINTS = 5;
const MISS_POINTS = 4;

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

/** "007" and "7.0" become "7", ".50" becomes "0.5". Null if there is no digit. */
const normalizeNumber = (text: string) => {
  if (!/\d/.test(text)) return null;
  const [whole, decimals = ""] = text.split(".");
  const wholeDigits = whole.replace(/^0+/, "") || "0";
  const decimalDigits = decimals.replace(/0+$/, "");
  return decimalDigits ? `${wholeDigits}.${decimalDigits}` : wholeDigits;
};

const normalizeAnswer = (answer: string) => {
  const match = /^\$(-?)(\d*\.?\d*)(?:\\frac\{(\d+)\}\{(\d+)\})?\$$/.exec(answer);
  if (!match) return answer;
  const [, sign, wholeText, top, bottom] = match as (string | undefined)[];
  const whole = wholeText ? normalizeNumber(wholeText) : "";
  if (whole === null) return answer;
  if (top === undefined || bottom === undefined) {
    if (!whole) return answer;
    return whole === "0" ? whole : `${sign ?? ""}${whole}`;
  }
  return `${sign ?? ""}${whole} ${normalizeNumber(top) ?? ""}/${normalizeNumber(bottom) ?? ""}`;
};

/** The same rules as lib/answers.ts in numblitz-app, which grades quizzes. Change both together. */
export const isCorrectAnswer = (given: string, expected: string) =>
  normalizeAnswer(given) === normalizeAnswer(expected);

/** An empty answer box still sends its LaTeX, but without any digit. */
const isAnswered = (given: string | undefined): given is string =>
  given !== undefined && /[\dA-E]/.test(given);

const isRight = (given: string, { answer, exact }: Question) => {
  if (exact === undefined) return isCorrectAnswer(given, answer);
  const whole = /^\$(-?\d+)\$$/.exec(given);
  return !!whole && isGoodEstimate(Number(whole[1]), exact);
};

/** Skipping costs as much as a wrong answer, but questions after the last answer cost nothing. */
export const gradeTest = (questions: Question[], answers: string[]): Grade => {
  const reached = questions.findLastIndex((_, i) => isAnswered(answers[i])) + 1;
  const marks = questions.map((question, i): Mark => {
    if (i >= reached) return "not reached";
    const given = answers[i];
    if (!isAnswered(given)) return "skipped";
    return isRight(given, question) ? "right" : "wrong";
  });
  const right = marks.filter((mark) => mark === "right").length;
  const missed = reached - right;
  return { score: right * RIGHT_POINTS - missed * MISS_POINTS, right, missed, reached, marks };
};
