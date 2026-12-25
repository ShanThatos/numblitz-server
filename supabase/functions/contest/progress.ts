// What a student still gets wrong, worked out from every answer so far. Nothing about it is stored,
// so a change of the rules here changes everyone's list at once.

import type { Question } from "./build.ts";
import { gradeTest } from "./grade.ts";

/** This many right in a row take a trick off the list. */
export const RIGHT_TO_FIX = 3;

/** Whether each question of a trick was answered right, in the order they were asked. */
export type Answered = [trick: string, right: boolean][];

/** A saved quiz of one trick. */
export interface Quiz {
  created_at: string;
  trick: string;
  problems: Pick<Question, "answer" | "any_form">[];
  answers: string[];
}

export interface Practice {
  saved_at: string;
  marks: Answered;
}

/** Questions that the student never got to say nothing, so they are left out. */
const answered = (questions: Question[], answers: string[], trickOf: (i: number) => string) =>
  gradeTest(questions, answers).marks.flatMap((mark, i): Answered =>
    mark === "not reached" ? [] : [[trickOf(i), mark === "right"]]
  );

export const answeredInTest = (questions: Question[], answers: string[]) =>
  answered(questions, answers, (i) => questions[i].name);

export const answeredInQuiz = ({ trick, problems, answers }: Quiz): Answered =>
  // Quizzes from before `any_form` followed other rules for zeros, so they don't count.
  problems.every(({ any_form }) => any_form !== undefined)
    ? answered(problems as Question[], answers, () => trick)
    : [];

/** Oldest first. */
export const findMistakes = (sets: { at: string; answered: Answered }[]) => {
  const tricks = new Map<string, { streak: number; missed: number }>();
  const inOrder = [...sets].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  inOrder.flatMap((set) => set.answered).forEach(([trick, isRight], i) => {
    const state = tricks.get(trick);
    if (!isRight) tricks.set(trick, { streak: 0, missed: i });
    else if (state && state.streak < RIGHT_TO_FIX) state.streak++;
  });
  const all = [...tricks].map(([trick, state]) => ({ trick, ...state }));
  return {
    /** The ones closest to done first, then the ones missed last. */
    to_fix: all
      .filter(({ streak }) => streak < RIGHT_TO_FIX)
      .sort((a, b) => b.streak - a.streak || b.missed - a.missed)
      .map(({ trick, streak }) => ({ trick, streak })),
    fixed: all.filter(({ streak }) => streak === RIGHT_TO_FIX).map(({ trick }) => trick),
  };
};
