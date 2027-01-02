import { hasFigure, partsOf, type Trick } from "./generator.ts";

type Range = [number, number] | null;

export interface LevelRow {
  trick: string;
  parts: string[];
  rules: string;
  elementary: Range;
  elementary_math: Range;
  elementary_quiz: Range;
}

export const LEVEL_ROWS = "trick_versions?select=trick,parts,rules,elementary,elementary_math,elementary_quiz";

export type Maker = Trick & { chance?: number };

const HALF_AS_OFTEN = 15;
const MATH_TO_NUMBER_SENSE = 80 / 50;
const USUAL = 1000;

const middleOf = ([from, to]: [number, number]) => (from + to) / 2;

const placeOf = ({ elementary, elementary_math, elementary_quiz }: LevelRow) => {
  if (elementary_quiz) return middleOf(elementary_quiz);
  if (elementary) return middleOf(elementary);
  return elementary_math && middleOf(elementary_math) * MATH_TO_NUMBER_SENSE;
};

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
    return versions.get(part.name)!.map(({ rules }, i) => ({
      ...part,
      rules,
      chance: Math.ceil(USUAL * Math.max(...shares) * shares[i] / total),
    }));
  });
};

export const makersOf = (
  tricks: Map<string, Trick>,
  name: string,
  canDraw: boolean,
  rows: LevelRow[],
): Maker[] => {
  const parts = partsOf(tricks, name).filter((part) => canDraw || !hasFigure(part));
  return forElementary(parts, rows.filter(({ trick }) => trick === name));
};
