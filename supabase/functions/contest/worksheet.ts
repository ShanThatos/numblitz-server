import { generateQuiz, type Trick } from "../problems/generator.ts";
import { type LevelRow, makersOf } from "../problems/level.ts";
import { type RandomInt, secureRandomInt } from "../problems/random.ts";
import type { Question } from "./build.ts";
import { makeEstimateQuiz } from "./estimate.ts";

export const MOST_PROBLEMS = 50;
export const MOST_TOPICS = 5;

export interface Topic {
  name: string;
  count: number;
}

export const readTopics = (value: unknown, most = MOST_PROBLEMS): Topic[] | null => {
  if (!Array.isArray(value) || !value.length || value.length > MOST_TOPICS) return null;
  const topics = value.map((x): Topic => ({ name: x?.name, count: x?.count }));
  const isFine = topics.every(({ name, count }) =>
    typeof name === "string" && Number.isInteger(count) && count > 0
  );
  const total = topics.reduce((sum, { count }) => sum + count, 0);
  const isOnce = new Set(topics.map(({ name }) => name)).size === topics.length;
  return isFine && isOnce && total <= most ? topics : null;
};

const problemsOf = (
  tricks: Map<string, Trick>,
  { name, count }: Topic,
  canDraw: boolean,
  levelRows: LevelRow[] | null,
  random: RandomInt,
): Question[] =>
  tricks.get(name)!.format === "estimate"
    ? makeEstimateQuiz(name, count, random, levelRows !== null)
    : generateQuiz(makersOf(tricks, name, canDraw, levelRows ?? []), count, random)
      .map((problem) => ({ ...problem, name }));

const shuffle = <T>(items: T[], random: RandomInt) => {
  for (let i = items.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
};

export const makeWorksheet = (
  tricks: Map<string, Trick>,
  topics: Topic[],
  isShuffled: boolean,
  canDraw: boolean,
  levelRows: LevelRow[] | null = null,
  random: RandomInt = secureRandomInt,
): Question[] => {
  const questions = topics.flatMap((topic) => problemsOf(tricks, topic, canDraw, levelRows, random));
  return isShuffled ? shuffle(questions, random) : questions;
};
