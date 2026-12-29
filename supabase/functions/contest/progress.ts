// The few tricks that a student should practice next, worked out from every quiz, practice and
// contest so far. Nothing about the list is stored, so a change of the rules here changes
// everyone's list at once.

import type { Question } from "./build.ts";
import { gradeQuiz, gradeTest, isAnswered } from "./grade.ts";

/** The list never gets longer, however much a student misses. */
export const MOST_TRICKS = 5;
/** A quiz that reaches this share, the mark for "done" in the app, puts nothing on the list. */
const GOOD_QUIZ = 0.8;
/** A miss is forgotten after this long. */
export const FORGET_MS = 30 * 24 * 3_600_000;
/** After this long, a miss counts half as much. */
const HALF_MS = 7 * 24 * 3_600_000;
/** So that one bad quiz doesn't outweigh several contests. */
const MOST_MISSES = 3;

/** How many questions of each trick were missed. */
type Misses = Map<string, number>;

/** A finished round of one trick, or a contest. */
export type Round = { at: string } & ({ trick: string; misses: number } | { missed: Misses });

/** A saved round of one trick. */
export interface Quiz {
  created_at: string;
  trick: string;
  /** Null for a practice without a clock, which keeps no answers. */
  problems: Pick<Question, "answer" | "any_form">[] | null;
  answers: string[] | null;
}

/** Questions that the student never got to say nothing, so they don't count. */
export const readContest = (at: string, questions: Question[], answers: string[]): Round => {
  const missed: Misses = new Map();
  gradeTest(questions, answers).marks.forEach((mark, i) => {
    const { name } = questions[i];
    if (mark === "wrong" || mark === "skipped") missed.set(name, (missed.get(name) ?? 0) + 1);
  });
  return { at, missed };
};

export const readQuiz = ({ created_at: at, trick, problems, answers }: Quiz): Round => {
  // Quizzes from before `any_form` followed other rules for zeros, so their misses don't count.
  if (!problems || !answers || problems.some(({ any_form }) => any_form === undefined))
    return { at, trick, misses: 0 };
  const { right, missed } = gradeTest(problems as Question[], answers);
  return { at, trick, misses: right >= GOOD_QUIZ * (right + missed) ? 0 : missed };
};

/** A finished custom quiz counts like a quiz on each of its topics that the student tried. */
export const readCustomQuiz = (at: string, questions: Question[], answers: string[]): Round[] => {
  const { marks } = gradeQuiz(questions, answers);
  return [...new Set(questions.map(({ name }) => name))].flatMap((trick) => {
    const own = questions.flatMap(({ name }, i) => name === trick ? [i] : []);
    if (!own.some((i) => isAnswered(answers[i]))) return [];
    const missed = own.filter((i) => marks[i] !== "right").length;
    const isGood = own.length - missed >= GOOD_QUIZ * own.length;
    return [{ at, trick, misses: isGood ? 0 : missed }];
  });
};

const dayOf = (time: number) =>
  new Date(time).toLocaleDateString("en-US", { timeZone: "America/Chicago" });

/**
 * The names of the tricks to practice, the most missed lately first. A miss puts a trick on the
 * list, and the next finished round of that trick takes it off, whatever the score.
 */
export const tricksToFix = (rounds: Round[], hasPage: (trick: string) => boolean, now: number) => {
  const misses = new Map<string, { time: number; count: number }[]>();
  const ranked = (time: number) => {
    const weigh = (trick: string) =>
      misses.get(trick)!.reduce((sum, x) => sum + x.count * 2 ** ((x.time - time) / HALF_MS), 0);
    for (const [trick, all] of misses) {
      const recent = all.filter((x) => time - x.time < FORGET_MS);
      if (recent.length) misses.set(trick, recent);
      else misses.delete(trick);
    }
    return [...misses.keys()]
      .map((trick) => ({ trick, weight: weigh(trick) }))
      .sort((a, b) => b.weight - a.weight)
      .map(({ trick }) => trick);
  };
  const add = (trick: string, time: number, count: number) => {
    if (count && hasPage(trick))
      misses.set(trick, [...(misses.get(trick) ?? []), { time, count: Math.min(count, MOST_MISSES) }]);
  };

  // The place of a trick that was practiced today stays empty until tomorrow, so that the list
  // gets shorter with every practice.
  let places = MOST_TRICKS;
  const inOrder = rounds
    .map((round) => ({ ...round, time: Date.parse(round.at) }))
    .sort((a, b) => a.time - b.time);
  for (const round of inOrder) {
    const list = ranked(round.time);
    if ("missed" in round) round.missed.forEach((count, trick) => add(trick, round.time, count));
    else if (!misses.has(round.trick)) add(round.trick, round.time, round.misses);
    else {
      if (dayOf(round.time) === dayOf(now) && list.indexOf(round.trick) < places) places--;
      misses.delete(round.trick);
    }
  }
  return ranked(now).slice(0, places);
};
