// Easier quizzes and practice for elementary school (the owner's wish, December 2026).
//
// Tests know how hard a trick's problems are: the private table `trick_versions` splits each trick
// into versions, such as two-digit and three-digit numbers, and says at which questions elementary
// tests ask each one. Quizzes use the same places, so that nobody has to keep a second list:
// - Only problems that fit one of those versions come, and the early ones come more often.
// - Parts of a trick that elementary tests never ask stay out.
// - Where tests don't ask what the quiz asks, the column `elementary_quiz` has its place instead. It
//   also wins over the tests' places. Tests ignore it.
// Middle school gets everything that a trick has, and so does whoever doesn't say a level, such as
// older iPhone apps.

import { hasFigure, partsOf, type Trick } from "./generator.ts";

type Range = [number, number] | null;

export interface LevelRow {
  trick: string;
  /** The parts whose problems it has. */
  parts: string[];
  /** Conditions on their numbers. */
  rules: string;
  /** The first and last of 80 questions. */
  elementary: Range;
  /** Of 50 questions. */
  elementary_math: Range;
  elementary_quiz: Range;
}

/** What to read of `trick_versions` for that. */
export const LEVEL_ROWS = "trick_versions?select=trick,parts,rules,elementary,elementary_math,elementary_quiz";

/** What makes some of a quiz's problems, and how often. */
export type Maker = Trick & { chance?: number };

/** This many questions later on a test, a kind of problem comes half as often in a quiz. */
const HALF_AS_OFTEN = 15;
const MATH_TO_NUMBER_SENSE = 80 / 50;
/** Chances are whole numbers. */
const USUAL = 1000;

const middleOf = ([from, to]: [number, number]) => (from + to) / 2;

const placeOf = ({ elementary, elementary_math, elementary_quiz }: LevelRow) => {
  if (elementary_quiz) return middleOf(elementary_quiz);
  if (elementary) return middleOf(elementary);
  return elementary_math && middleOf(elementary_math) * MATH_TO_NUMBER_SENSE;
};

/**
 * What makes a trick's problems for elementary school. `parts` can name one twice, which then comes
 * twice as often. A trick without any places stays as it is.
 */
export const forElementary = (parts: Trick[], rows: LevelRow[]): Maker[] => {
  const versions = new Map(
    parts.map((part) => {
      const own = rows.filter((row) => row.parts.includes(part.name) && placeOf(row) !== null);
      const chosen = own.filter(({ elementary_quiz }) => elementary_quiz);
      return [part.name, chosen.length ? chosen : own];
    }),
  );
  const first = Math.min(...[...versions.values()].flat().map((row) => placeOf(row)!));
  if (first === Infinity) return parts;
  const shareOf = (row: LevelRow) => 2 ** ((first - placeOf(row)!) / HALF_AS_OFTEN);
  return parts.flatMap((part) => {
    const shares = versions.get(part.name)!.map(shareOf);
    const total = shares.reduce((sum, share) => sum + share, 0);
    // A part with many versions doesn't come more often than one with few.
    return versions.get(part.name)!.map(({ rules }, i) => ({
      ...part,
      rules,
      chance: Math.ceil(USUAL * Math.max(...shares) * shares[i] / total),
    }));
  });
};

/** What makes the problems of a topic's quiz. `rows` are its own for elementary school, and none otherwise. */
export const makersOf = (
  tricks: Map<string, Trick>,
  name: string,
  canDraw: boolean,
  rows: LevelRow[],
): Maker[] => {
  const parts = partsOf(tricks, name).filter((part) => canDraw || !hasFigure(part));
  return forElementary(parts, rows.filter(({ trick }) => trick === name));
};
