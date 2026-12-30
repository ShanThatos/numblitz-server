// Puts together a test, for everyone in a contest or for one student's practice: 80 questions that
// get harder. A general math test has 50.
//
// The rules:
// - Each question comes from a version of a trick, such as its easy or its hard problems, and only
//   at a place where contests ask that kind of question.
// - Real tests ask some things more often than others, such as percents. So each version has its own
//   chance, which was fitted to them.
// - A trick comes at most MOST_USES times, each time in a harder version, and with at least TRICK_GAP
//   questions between (MATH_TRICK_GAP in general math, which has fewer questions). Tricks that feel
//   alike, such as times 25 and times 75, aren't close together either. Tricks that share one idea
//   (SHARED_KINDS) keep the distance of a single trick.
// - One part of a trick comes at most once in general math, and in number sense twice, far apart.
// - Each question of a kind makes another one of that kind less likely, and the narrow kinds, such as
//   bases, have a limit.
// - No question comes twice, whichever way it is written, and two in a row never have one answer. No
//   sentence comes twice with other numbers either. Only formulas, such as 35 × 95, can.
// - In number sense nothing is multiple choice, as in real contests: "Which is larger, 1/3 or 1/4?"
//   takes 1/3. In general math every question has five choices, which choices.ts makes.
// - It differs from the latest tests of its level: no trick has the place it had in one of them, no
//   question comes back, and some tricks of the last test sit this one out.
// - A practice test has no question of a contest that isn't over yet.

import { type Asked, Generator, hasFigure, type Made, type Problem, type Trick } from "../problems/generator.ts";
import { equal } from "../problems/language.ts";
import { type RandomInt, secureRandomInt } from "../problems/random.ts";
import type { Methods } from "../problems/steps.ts";
import { ENOUGH, patternOf } from "./alike.ts";
import { withChoices } from "./choices.ts";
import { makeEstimates } from "./estimate.ts";
import { makeFractions } from "./fractions.ts";
import { solutionsFor } from "./plain.ts";
import { makeWarmups } from "./warmup.ts";

export const TEST_LENGTH = 80;
export const MATH_LENGTH = 50;
export const TRICK_GAP = 12;
export const MATH_TRICK_GAP = 6;
export const KIND_GAP = 2;
/** How long a test is, and how far apart it keeps the questions of one trick. */
interface Shape {
  length: number;
  trickGap: number;
  /** How often one trick can come. */
  mostUses: number;
  /** How often one part of a trick can come. */
  partUses: number;
  /** How many questions of one narrow kind it can have. */
  mostNarrow: number;
}
/** Wide tricks, such as Solving for x, come more than twice in many real tests. */
export const MOST_USES = 4;
export const NUMBER_SENSE: Shape = {
  length: TEST_LENGTH,
  trickGap: TRICK_GAP,
  mostUses: MOST_USES,
  partUses: 2,
  mostNarrow: 4,
};
export const MATH: Shape = {
  length: MATH_LENGTH,
  trickGap: MATH_TRICK_GAP,
  mostUses: MOST_USES,
  partUses: 1,
  mostNarrow: 2,
};
/** How many questions are between two of the same part of a trick. */
export const PART_GAP = 24;
/** Questions with a drawing take room and time: how many a test can have, and how many others are between two. */
export const MOST_DRAWN = 5;
export const DRAWN_GAP = 4;
/** How much likelier a drawing is where a test has fewer so far than its share. */
const DRAWN_LATE = 4;
/** Of a version that has no chance of its own. */
const USUAL_CHANCE = 100;
/** How many of the latest tests a new one must differ from. */
export const RECENT_TESTS = 4;
/** How much likelier a trick is when this test, or the last one, hasn't used it. */
const NEW_HERE = 4;
const NOT_IN_LAST = 3;
/** One in this many of the tricks of the last test sits the next one out, where others fit. */
const RESTING = 4;
/** How much likelier it is when no recent test had it within NEAR places from here. */
const NOT_NEAR = 8;
const NEAR = 5;
/** How much less likely each question of a kind makes the next one. */
const SAME_KIND = 2;
/** The kinds about a single idea, where a few questions are plenty. */
const NARROW_KINDS = ["bases", "roman_numerals", "gcf_lcm"];
/**
 * One idea that several pages teach, so its tricks count as one: 47 × 53 and 24² - 16² are both
 * (a - b)(a + b). Each page alone would bring its own questions, side by side.
 */
const SHARED_KINDS = ["two squares"];
const PLAN_TRIES = 500;
const QUESTION_TRIES = 200;
/** Most versions ask in few ways, so another one has to come soon. */
const SENTENCE_TRIES = 10;
const TEST_TRIES = 60;
/** How many more problems show what the answers of one kind have in common, and the most time for them. */
const LIKE_PROBLEMS = 150;
const MOST_MS = 20;

export type Level = "elementary" | "middle";
/** What a test asks: number sense for one of the levels, or general math for middle or elementary school. */
export type TestKind = Level | "math" | "elementary_math";
export const isNumberSense = (kind: TestKind): kind is Level => kind === "elementary" || kind === "middle";

/** A question with its answer. It must not reach the browser before the test is graded. */
export interface Question extends Problem {
  /** The exact answer of an estimation question, where any close number is right. */
  exact?: number;
  /** The answer itself, where the choices were made for a test and `answer` is only a letter. */
  written?: string;
  /** The numbers it was made from, for its steps. Only the server needs them. */
  made?: Made;
}

/** Some questions have no trick to learn, so they go by this name. Only `made` says what made them. */
const NO_TRICK = "warmup";
const trickOf = ({ name, made }: Pick<Question, "name" | "made">) => name === NO_TRICK && made ? made.by : name;

/** The question as anyone may see it once the answers are out. */
export const withoutNumbers = ({ made: _, ...question }: Question): Question => question;

/** Some of a trick's problems, all about equally hard. */
export interface Version {
  trick: string;
  /** Without a page, a test asks it but there is no trick to link to. */
  hasPage?: boolean;
  version: string;
  /** Tricks that feel alike share a kind. */
  kind: string;
  /** The first and last question it suits, counting from 1. */
  from: number;
  to: number;
  /** How often tests ask it where it suits, compared with the others. */
  chance?: number | null;
  /** What makes the problems. */
  makers: Trick[];
}

const pick = <T>(items: T[], random: RandomInt) => items[random(items.length)];

const pickByChance = <T>(items: T[], chanceOf: (item: T) => number, random: RandomInt) => {
  const chances = items.map((item) => Math.ceil(chanceOf(item)));
  let left = random(chances.reduce((sum, chance) => sum + chance, 0));
  return items[chances.findIndex((chance) => (left -= chance) < 0)];
};

/** What a new test needs to know about an earlier one. */
type Earlier = Pick<Question, "name" | "question" | "choices" | "written" | "made" | "figure">[];

/** With what its drawing shows: "What is the area of this triangle?" alone can be any triangle. */
const inWords = ({ question, figure }: Pick<Question, "question" | "figure">) =>
  figure ? `${question} ${figure.about}` : question;

/** What a place in the test allows, whatever comes before it. Null where it is taken. */
type Place = { suited: Version[]; recentTricks: Set<string> } | null;

/** Whether a version of this trick made the question. A question without a page names only its part. */
const isFrom = ({ trick, makers }: Version, question: Earlier[number]) =>
  [trick, ...makers.map(({ name }) => name)].includes(trickOf(question));

const readPlaces = (versions: Version[], taken: Set<number>, recent: Earlier[], length: number) =>
  Array.from({ length }, (_, i): Place => {
    const place = i + 1;
    if (taken.has(place)) return null;
    const around = recent.flatMap((test) => test.slice(Math.max(0, i - NEAR), place + NEAR));
    return {
      suited: versions.filter((x) =>
        x.from <= place && place <= x.to && !recent.some((test) => test[i] && isFrom(x, test[i]))
      ),
      recentTricks: new Set(around.map(trickOf)),
    };
  });

const planOnce = (
  places: Place[],
  { trickGap, mostUses, partUses, mostNarrow }: Shape,
  lastTricks: Set<string>,
  withDrawing: Set<Version | null>,
  random: RandomInt,
) => {
  const plan: (Version | null)[] = [];
  /** The versions that are planned so far, by their tricks. */
  const uses = new Map<string, Version[]>();
  const kinds = new Map<string, number>();
  /** Where each part of a trick was asked. */
  const parts = new Map<string, number[]>();
  let drawn = 0;
  const resting = new Set([...lastTricks].filter(() => random(RESTING) === 0));
  for (const place of places) {
    if (!place) {
      plan.push(null);
      continue;
    }
    const near = (gap: number) => plan.slice(-gap).filter((x) => x !== null);
    const nearTricks = near(trickGap).map(({ trick }) => trick);
    const nearKinds = near(KIND_GAP).map(({ kind }) => kind);
    const nearShared = near(trickGap).map(({ kind }) => kind).filter((kind) => SHARED_KINDS.includes(kind));
    const usesOf = (name: string) => uses.get(name)?.length ?? 0;
    const canComeBack = (part: string) => {
      const before = parts.get(part);
      return !before || before.length < partUses && plan.length - before.at(-1)! > PART_GAP;
    };
    const canDraw = drawn < MOST_DRAWN && !near(DRAWN_GAP).some((x) => withDrawing.has(x));
    const isLate = drawn < Math.floor(plan.length / places.length * MOST_DRAWN);
    const kindUses = (kind: string) => kinds.get(kind) ?? 0;
    const free = place.suited.filter((x) =>
      !nearTricks.includes(x.trick) && !nearKinds.includes(x.kind) &&
      !nearShared.includes(x.kind) &&
      usesOf(x.trick) < mostUses &&
      (canDraw || !withDrawing.has(x)) &&
      (kindUses(x.kind) < mostNarrow || !NARROW_KINDS.includes(x.kind)) &&
      !uses.get(x.trick)?.some((y) => y === x || y.from >= x.from) &&
      x.makers.every(({ name }) => canComeBack(name))
    );
    if (!free.length) return null;
    const rested = free.filter(({ trick }) => !resting.has(trick));
    const isNew = (x: Version) =>
      !usesOf(x.trick) && !(SHARED_KINDS.includes(x.kind) && kindUses(x.kind));
    const chanceOf = (x: Version) =>
      (x.chance ?? USUAL_CHANCE) / SAME_KIND ** kindUses(x.kind) *
      (isLate && withDrawing.has(x) ? DRAWN_LATE : 1) *
      (isNew(x) ? NEW_HERE : 1) *
      (lastTricks.has(x.trick) ? 1 : NOT_IN_LAST) *
      (place.recentTricks.has(x.trick) ? 1 : NOT_NEAR);
    const version = pickByChance(rested.length ? rested : free, chanceOf, random);
    for (const { name } of version.makers) parts.set(name, [...(parts.get(name) ?? []), plan.length]);
    kinds.set(version.kind, kindUses(version.kind) + 1);
    if (withDrawing.has(version)) drawn++;
    plan.push(version);
    uses.set(version.trick, [...(uses.get(version.trick) ?? []), version]);
  }
  return plan;
};

/** Picks the version for each question, or null at the places that are taken. Null if nothing fits. */
export const planTest = (
  versions: Version[],
  taken: Set<number>,
  recent: Earlier[] = [],
  random: RandomInt = secureRandomInt,
  shape: Shape = NUMBER_SENSE,
) => {
  const places = readPlaces(versions, taken, recent, shape.length);
  const lastTricks = new Set(recent[0]?.map(trickOf));
  const withDrawing = new Set(versions.filter(({ makers }) => makers.some(hasFigure)));
  for (let tries = 0; tries < PLAN_TRIES; tries++) {
    const plan = planOnce(places, shape, lastTricks, withDrawing, random);
    if (plan) return plan;
  }
  return null;
};

/**
 * The chances suit a test that differs from RECENT_TESTS others, because those make the tricks that
 * are asked often rarer. So a student's first tests follow planned ones that nobody has seen.
 */
const withUnseen = (
  versions: Version[],
  taken: Set<number>,
  recent: Earlier[],
  random: RandomInt,
  shape: Shape,
) => {
  const unseen: Earlier[] = [];
  while (recent.length + unseen.length < RECENT_TESTS) {
    const plan = planTest(versions, taken, unseen, random, shape);
    if (!plan) break;
    unseen.unshift(plan.map((x) => ({ name: x?.trick ?? NO_TRICK, question: "", choices: null })));
  }
  return [...recent, ...unseen];
};

/**
 * The same for "25 × 36" and "36 × 25", "25²" and "25 × 25", 2/5 ÷ 10/7 and 2/5 × 7/10, or "Which is
 * larger" and "smaller".
 */
const partsOf = (
  { choices, written, ...asked }: Pick<Question, "question" | "choices" | "written" | "figure">,
) =>
  // Choices that were made for a test aren't part of the problem.
  [inWords(asked), ...(written ? [] : choices ?? [])]
    .join(" ")
    .replace(/\^\{(\d+)\}/g, "^$1")
    .replace(/(\d+)\^2(?!\d)/g, "$1 \\times $1")
    .replace(/\\div (?=\\frac)/g, "\\times ")
    .replace(/smaller/g, "larger")
    .replace(/GCF/g, "GCD")
    .match(/[\d.]+|\\?[a-z]+|[^\s$]/gi)!
    .sort()
    .join(" ");

/** A question without its numbers and signs, or null if it is only a formula. */
const sentenceOf = (question: string) => {
  const sentence = question
    .replace(/\\frac\{\d+\}\{\d+\}|\d[\d,.]*/g, "#")
    .replace(/[-+$\s]+/g, " ")
    // A list can be longer.
    .replace(/#(,? #)+/g, "#")
    .replace(/factor/g, "divisor")
    .replace(/GCF/g, "GCD");
  const words = sentence.replace(/\\[a-z]+/gi, "").match(/[a-z]{2,}/gi) ?? [];
  return words.length > 2 ? sentence : null;
};

const LETTERS = "ABCDEFG";

/**
 * How a number sense test asks a problem, or null if it can't: when it makes no sense without its
 * choices, or when its answer is a repeating decimal, which nobody can type.
 */
export const withoutChoices = (problem: Problem): Problem | null => {
  const { question, choices, answer } = problem;
  if (!choices) return answer.includes("\\overline") ? null : problem;
  const right = choices[LETTERS.indexOf(answer)];
  if (!/^\$\\frac\{\d+\}\{\d+\}\$$/.test(right) || !choices.every((x) => question.includes(x)))
    return null;
  return {
    ...problem,
    choices: null,
    answer: right,
    format: "fraction",
    units: "(fraction)",
    any_form: false,
  };
};

/** The questions without a trick, by their places. */
const makePlain = (kind: TestKind, random: RandomInt) =>
  new Map([
    ...makeWarmups(kind, random),
    ...(isNumberSense(kind) ? [...makeEstimates(kind, random), ...makeFractions(kind, random)] : []),
  ]);

/**
 * More problems like one that is asked. They only show what answers of this kind have in common, so
 * they are made with a faster random, and fewer of them if a trick is slow.
 */
export const moreOf = (maker: Trick, asked: Problem): Problem[] => {
  const generator = new Generator(maker, (n) => Math.floor(Math.random() * n));
  const problems: Problem[] = [];
  const pattern = patternOf(inWords(asked));
  const end = performance.now() + MOST_MS;
  for (let same = 0; same < 2 * ENOUGH && problems.length < LIKE_PROBLEMS && performance.now() < end;) {
    const { problem: made } = generator.generate();
    const problem = { ...made, question: inWords(made) };
    problems.push(problem);
    if (patternOf(problem.question) === pattern) same++;
  }
  return problems;
};

const writtenAnswer = ({ answer, written }: Question) => written ?? answer;

/** Null if a version has run out of problems that are new, and then `spent` gets that version. */
const buildOnce = (
  versions: Version[],
  kind: TestKind,
  recent: Earlier[],
  /** The parts of the questions that mustn't come back. */
  old: Set<string>,
  spent: Set<Version>,
  random: RandomInt,
  steps: Map<string, Methods>,
): Question[] | null => {
  const isMath = !isNumberSense(kind);
  const made = makePlain(kind, random);
  const taken = new Set(made.keys());
  const unspent = versions.filter((x) => !spent.has(x));
  const plan = planTest(unspent, taken, recent, random, isMath ? MATH : NUMBER_SENSE);
  if (!plan) {
    if (!spent.size) throw new Error("no plan fits these versions");
    // With other luck, the spent ones may still have a problem.
    spent.clear();
    return null;
  }
  const questions: Question[] = [];
  const keys: Asked["key"][] = [];
  // With the ones that come later in the test.
  const parts = new Set(old);
  const sentences = new Set<string>();
  for (const question of made.values()) {
    const written = partsOf(question);
    if (parts.has(written)) return null;
    parts.add(written);
    const sentence = sentenceOf(inWords(question));
    if (sentence) sentences.add(sentence);
  }

  /** How the test asks a problem. Null if it can't. */
  const ask = (problem: Question, wrong?: Asked["wrong"], maker?: Trick): Question | null => {
    if (!isMath) return problem;
    const [solution] = solutionsFor(steps, problem, "choices") ?? [];
    // Good choices need all numbers, also those that stand in the drawing.
    const described = { ...problem, question: inWords(problem) };
    const asked = withChoices(described, solution?.steps ?? null, random, wrong, maker && !problem.choices ? moreOf(maker, problem) : []);
    if (!asked) return null;
    return { ...asked, question: problem.question, ...(!problem.choices && { written: problem.answer }) };
  };

  const make = (version: Version): Question | null => {
    const generators = version.makers.map((maker) => ({ maker, generator: new Generator(maker, random) }));
    let repeats = 0;
    for (let tries = 0; tries < QUESTION_TRIES && repeats < SENTENCE_TRIES; tries++) {
      const { maker, generator } = pick(generators, random);
      const { problem: asked, key, made, wrong } = generator.generate();
      const problem = isMath ? asked : withoutChoices(asked);
      if (!problem) continue;
      if (parts.has(partsOf(problem)) || key && keys.some((x) => x && equal(x, key))) continue;
      const sentence = sentenceOf(inWords(problem));
      if (sentence && sentences.has(sentence)) {
        repeats++;
        continue;
      }
      const before = questions.at(-1);
      // Two letters in a row can be the same.
      if (before && !problem.choices && writtenAnswer(before) === problem.answer) continue;
      // Only the trick has a page, so its parts go by its name.
      const question = ask({
        ...problem,
        name: version.hasPage === false ? NO_TRICK : version.trick,
        ...(made && { made }),
      }, wrong, maker);
      if (!question) continue;
      parts.add(partsOf(problem));
      if (sentence) sentences.add(sentence);
      keys.push(key);
      return question;
    }
    spent.add(version);
    return null;
  };

  for (const [i, version] of plan.entries()) {
    const question = version ? make(version) : ask(made.get(i + 1)!);
    if (!question) return null;
    // The warm-ups and estimates are made first, so they can still match their neighbors.
    const before = questions.at(-1);
    if (!version && before && writtenAnswer(before) === writtenAnswer(question)) return null;
    questions.push(question);
  }
  return questions;
};

/**
 * `recent` has the latest tests of this level, newest first. The questions in `secret` aren't asked
 * either, but don't change anything else. `steps` has the ways to work out each trick's problems,
 * which only general math needs, for its choices.
 */
export const buildTest = (
  versions: Version[],
  kind: TestKind,
  recent: Earlier[] = [],
  secret: Earlier = [],
  random: RandomInt = secureRandomInt,
  steps: Map<string, Methods> = new Map(),
): Question[] => {
  const old = new Set([...recent.flat(), ...secret].map(partsOf));
  const spent = new Set<Version>();
  const shape = isNumberSense(kind) ? NUMBER_SENSE : MATH;
  const earlier = withUnseen(versions, new Set(makePlain(kind, random).keys()), recent, random, shape);
  for (let tries = 0; tries < TEST_TRIES; tries++) {
    const test = buildOnce(versions, kind, earlier, old, spent, random, steps);
    if (test) return test;
  }
  throw new Error("these versions have too few problems for a new test");
};
