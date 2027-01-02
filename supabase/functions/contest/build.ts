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
interface Shape {
  length: number;
  trickGap: number;
  mostUses: number;
  ideaUses: number;
  mostNarrow: number;
}
export const MOST_USES = 6;
export const NUMBER_SENSE: Shape = {
  length: TEST_LENGTH,
  trickGap: TRICK_GAP,
  mostUses: MOST_USES,
  ideaUses: 2,
  mostNarrow: 4,
};
export const MATH: Shape = {
  length: MATH_LENGTH,
  trickGap: MATH_TRICK_GAP,
  mostUses: MOST_USES,
  ideaUses: 1,
  mostNarrow: 2,
};
export const IDEA_GAP = 24;
export const MOST_DRAWN = 7;
const FEWEST_DRAWN = 4;
export const DRAWN_GAP = 4;
const DRAWN_LATE = 4;
const USUAL_CHANCE = 100;
const NEW_HERE = 4;
const SAME_KIND = 2;
const NARROW_KINDS = ["bases", "roman_numerals", "gcf_lcm"];
const SHARED_KINDS = ["two squares"];
const PLAN_TRIES = 500;
const QUESTION_TRIES = 200;
const SENTENCE_TRIES = 10;
const TEST_TRIES = 60;
const LIKE_PROBLEMS = 150;
const MOST_MS = 20;

export type Level = "elementary" | "middle";
export type TestKind = Level | "math" | "elementary_math";
export const isNumberSense = (kind: TestKind): kind is Level => kind === "elementary" || kind === "middle";

/** A question with its answer. It must not reach the browser before the test is graded. */
export interface Question extends Problem {
  exact?: number;
  written?: string;
  /** The numbers it was made from, for its steps. Only the server needs them. */
  made?: Made;
}

const NO_TRICK = "warmup";

export const withoutNumbers = ({ made: _, ...question }: Question): Question => question;

export interface Version {
  trick: string;
  hasPage?: boolean;
  version: string;
  kind: string;
  from: number;
  to: number;
  chance?: number | null;
  ideas?: string[] | null;
  makers: Trick[];
}

const pick = <T>(items: T[], random: RandomInt) => items[random(items.length)];

const pickByChance = <T>(items: T[], chanceOf: (item: T) => number, random: RandomInt) => {
  const chances = items.map((item) => Math.ceil(chanceOf(item)));
  let left = random(chances.reduce((sum, chance) => sum + chance, 0));
  return items[chances.findIndex((chance) => (left -= chance) < 0)];
};

type Earlier = Pick<
  Question,
  "name" | "question" | "choices" | "written" | "made" | "figure"
>[];

const inWords = ({ question, figure }: Pick<Question, "question" | "figure">) =>
  figure ? `${question} ${figure.about}` : question;

const ideasOf = ({ ideas, makers }: Version) => ideas?.length ? ideas : makers.map(({ name }) => name);

const shareIdea = (x: Version, y: Version) =>
  !x.ideas?.length || !y.ideas?.length ||
  x.ideas.some((idea) => y.ideas!.includes(idea));

const planOnce = (
  places: (Version[] | null)[],
  { trickGap, mostUses, ideaUses, mostNarrow }: Shape,
  withDrawing: Set<Version | null>,
  random: RandomInt,
) => {
  const plan: (Version | null)[] = [];
  const uses = new Map<string, Version[]>();
  const kinds = new Map<string, number>();
  const ideas = new Map<string, number[]>();
  let drawn = 0;
  const mostDrawn = FEWEST_DRAWN + random(MOST_DRAWN - FEWEST_DRAWN + 1);
  for (const suited of places) {
    if (!suited) {
      plan.push(null);
      continue;
    }
    const near = (gap: number) => plan.slice(-gap).filter((x) => x !== null);
    const alike = (x: Version, gap: number) => near(gap).some((y) => y.trick === x.trick && shareIdea(x, y));
    const nearKinds = near(KIND_GAP).map(({ kind }) => kind);
    const nearShared = near(trickGap).map(({ kind }) => kind).filter((kind) => SHARED_KINDS.includes(kind));
    const usesOf = (name: string) => uses.get(name)?.length ?? 0;
    const canComeBack = (idea: string) => {
      const before = ideas.get(idea);
      return !before ||
        before.length < ideaUses && plan.length - before.at(-1)! > IDEA_GAP;
    };
    const canDraw = drawn < mostDrawn && !near(DRAWN_GAP).some((x) => withDrawing.has(x));
    const isLate = drawn < Math.floor(plan.length / places.length * mostDrawn);
    const kindUses = (kind: string) => kinds.get(kind) ?? 0;
    const free = suited.filter((x) =>
      !alike(x, trickGap) && !near(trickGap / 2).some(({ trick }) => trick === x.trick) &&
      !nearKinds.includes(x.kind) &&
      !nearShared.includes(x.kind) &&
      usesOf(x.trick) < mostUses &&
      (canDraw || !withDrawing.has(x)) &&
      (kindUses(x.kind) < mostNarrow || !NARROW_KINDS.includes(x.kind)) &&
      !uses.get(x.trick)?.some((y) => y === x || y.from >= x.from && shareIdea(x, y)) &&
      ideasOf(x).every(canComeBack)
    );
    if (!free.length) return null;
    const isNew = (x: Version) => !usesOf(x.trick) && !(SHARED_KINDS.includes(x.kind) && kindUses(x.kind));
    const chanceOf = (x: Version) =>
      (x.chance ?? USUAL_CHANCE) / SAME_KIND ** kindUses(x.kind) *
      (isLate && withDrawing.has(x) ? DRAWN_LATE : 1) *
      (isNew(x) ? NEW_HERE : 1);
    const version = pickByChance(free, chanceOf, random);
    for (const idea of ideasOf(version)) {
      ideas.set(idea, [...(ideas.get(idea) ?? []), plan.length]);
    }
    kinds.set(version.kind, kindUses(version.kind) + 1);
    if (withDrawing.has(version)) drawn++;
    plan.push(version);
    uses.set(version.trick, [...(uses.get(version.trick) ?? []), version]);
  }
  return plan;
};

export const planTest = (
  versions: Version[],
  taken: Set<number>,
  random: RandomInt = secureRandomInt,
  shape: Shape = NUMBER_SENSE,
) => {
  const places = Array.from(
    { length: shape.length },
    (_, i) => taken.has(i + 1) ? null : versions.filter((x) => x.from <= i + 1 && i + 1 <= x.to),
  );
  const withDrawing = new Set(
    versions.filter(({ makers }) => makers.some(hasFigure)),
  );
  for (let tries = 0; tries < PLAN_TRIES; tries++) {
    const plan = planOnce(places, shape, withDrawing, random);
    if (plan) return plan;
  }
  return null;
};

const partsOf = (
  { choices, written, ...asked }: Pick<Question, "question" | "choices" | "written" | "figure">,
) =>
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

const sentenceOf = (question: string) => {
  const sentence = question
    .replace(/\\frac\{\d+\}\{\d+\}|\d[\d,.]*/g, "#")
    .replace(/[-+$\s]+/g, " ")
    .replace(/#(,? #)+/g, "#")
    .replace(/factor/g, "divisor")
    .replace(/GCF/g, "GCD");
  const words = sentence.replace(/\\[a-z]+/gi, "").match(/[a-z]{2,}/gi) ?? [];
  return words.length > 2 ? sentence : null;
};

const LETTERS = "ABCDEFG";

export const withoutChoices = (problem: Problem): Problem | null => {
  const { question, choices, answer } = problem;
  if (!choices) return answer.includes("\\overline") ? null : problem;
  const right = choices[LETTERS.indexOf(answer)];
  if (!/^\$\\frac\{\d+\}\{\d+\}\$$/.test(right) || !choices.every((x) => question.includes(x))) {
    return null;
  }
  return {
    ...problem,
    choices: null,
    answer: right,
    format: "fraction",
    units: "(fraction)",
    any_form: false,
  };
};

const makePlain = (kind: TestKind, random: RandomInt) =>
  new Map([
    ...makeWarmups(kind, random),
    ...(isNumberSense(kind) ? [...makeEstimates(kind, random), ...makeFractions(kind, random)] : []),
  ]);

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

const buildOnce = (
  versions: Version[],
  kind: TestKind,
  old: Set<string>,
  spent: Set<Version>,
  random: RandomInt,
  steps: Map<string, Methods>,
): Question[] | null => {
  const isMath = !isNumberSense(kind);
  const made = makePlain(kind, random);
  const taken = new Set(made.keys());
  const unspent = versions.filter((x) => !spent.has(x));
  const plan = planTest(unspent, taken, random, isMath ? MATH : NUMBER_SENSE);
  if (!plan) {
    if (!spent.size) throw new Error("no plan fits these versions");
    spent.clear();
    return null;
  }
  const questions: Question[] = [];
  const keys: Asked["key"][] = [];
  const parts = new Set(old);
  const sentences = new Set<string>();
  for (const question of made.values()) {
    const written = partsOf(question);
    if (parts.has(written)) return null;
    parts.add(written);
    const sentence = sentenceOf(inWords(question));
    if (sentence) sentences.add(sentence);
  }

  const ask = (problem: Question, wrong?: Asked["wrong"], maker?: Trick): Question | null => {
    if (!isMath) return problem;
    const [solution] = solutionsFor(steps, problem, "choices") ?? [];
    // Good choices need all numbers, also those that stand in the drawing.
    const described = { ...problem, question: inWords(problem) };
    const asked = withChoices(
      described,
      solution?.steps ?? null,
      random,
      wrong,
      maker && !problem.choices ? moreOf(maker, problem) : [],
    );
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
      if (before && !problem.choices && writtenAnswer(before) === problem.answer) continue;
      const question = ask(
        {
          ...problem,
          name: version.hasPage === false ? NO_TRICK : version.trick,
          ...(made && { made }),
        },
        wrong,
        maker,
      );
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
    const before = questions.at(-1);
    if (!version && before && writtenAnswer(before) === writtenAnswer(question)) return null;
    questions.push(question);
  }
  return questions;
};

export const buildTest = (
  versions: Version[],
  kind: TestKind,
  avoided: Earlier = [],
  random: RandomInt = secureRandomInt,
  steps: Map<string, Methods> = new Map(),
): Question[] => {
  const old = new Set(avoided.map(partsOf));
  const spent = new Set<Version>();
  for (let tries = 0; tries < TEST_TRIES; tries++) {
    const test = buildOnce(versions, kind, old, spent, random, steps);
    if (test) return test;
  }
  throw new Error("these versions have too few problems for a new test");
};
