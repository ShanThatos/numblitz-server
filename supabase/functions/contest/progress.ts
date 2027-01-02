import type { Question } from "./build.ts";
import { gradeQuiz, gradeTest, isAnswered } from "./grade.ts";

export const MOST_TRICKS = 5;
const GOOD_QUIZ = 0.8;
export const FORGET_MS = 30 * 24 * 3_600_000;
const HALF_MS = 7 * 24 * 3_600_000;
const MOST_MISSES = 3;

type Misses = Map<string, number>;

export type Round = { at: string } & ({ trick: string; misses: number } | { missed: Misses });

export interface Quiz {
  created_at: string;
  trick: string;
  problems: Pick<Question, "answer" | "any_form">[] | null;
  answers: string[] | null;
}

export const missedIn = (questions: Question[], answers: string[]) => {
  const { marks } = gradeTest(questions, answers);
  return questions.filter((_, i) => marks[i] === "wrong" || marks[i] === "skipped");
};

export const readContest = (at: string, tricks: string[]): Round => {
  const missed: Misses = new Map();
  for (const trick of tricks) missed.set(trick, (missed.get(trick) ?? 0) + 1);
  return { at, missed };
};

export const readQuiz = ({ created_at: at, trick, problems, answers }: Quiz): Round => {
  // Quizzes from before `any_form` followed other rules for zeros, so their misses don't count.
  if (!problems || !answers || problems.some(({ any_form }) => any_form === undefined)) {
    return { at, trick, misses: 0 };
  }
  const { right, missed } = gradeTest(problems as Question[], answers);
  return { at, trick, misses: right >= GOOD_QUIZ * (right + missed) ? 0 : missed };
};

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

const dayOf = (time: number) => new Date(time).toLocaleDateString("en-US", { timeZone: "America/Chicago" });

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
    if (count && hasPage(trick)) {
      misses.set(trick, [...(misses.get(trick) ?? []), { time, count: Math.min(count, MOST_MISSES) }]);
    }
  };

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
