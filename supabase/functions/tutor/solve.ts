// Before the tutor teaches a problem, it solves it in private, and checks that.
//
// NumBlitz's own engine is the best check: where a trick solves the problem, its steps lead to the
// right answer or to none. For all other problems the model works twice, without seeing its other try,
// and a third time if the two disagree. If that doesn't settle it, the tutor knows that it isn't sure.

import { isSameAnswer } from "./answer.ts";
import type { Sketch } from "./drawing.ts";
import type { Model, Photo } from "./model.ts";

/** What the tutor knows, and the student must not see. */
export interface Notes {
  /** All of it, with what a picture shows, because the model sees a photo only once. */
  problem: string;
  /** A few words for the list of conversations. */
  title?: string;
  answer: string;
  solution: string;
  /** The theorem, formula or idea that it rests on, by its name. Older conversations have none. */
  topic?: string;
  /** What that says. */
  meaning?: string;
  /** What a student who brings this problem surely does with ease, so the tutor does it for them. */
  routine?: string;
  /** Who brings it: 1 for grades 3 to 5, 2 for grades 6 to 8, 3 for AMC 8, 4 for AMC 10, 5 for AMC 12 and AIME. */
  level?: number;
  /** A first question that is worth this student's time. */
  opening?: string;
  /** What makes it hard: worth asking about. */
  challenge?: string;
  /** How to teach it, from the topic to the answer. */
  plan?: string[];
  isSure: boolean;
  /** Why it isn't sure, or how else the problem can be read. */
  doubt: string;
  /** Names of tricks that surely work on it. */
  tricks: string[];
  /** The problem's own picture, which the tutor's drawings can start from. */
  picture?: Sketch;
}

interface Try {
  has_problem: boolean;
  problem: string;
  title: string;
  typed: string;
  solution: string;
  answer: string;
  topic: string;
  meaning: string;
  level: number;
  routine: string;
  challenge: string;
  opening: string;
  plan: string[];
  doubt: string;
}

/** NumBlitz's engine: the tricks for a problem, and its steps for a problem with this answer. */
export interface Engine {
  find(text: string): Promise<{ problem: string | null; tricks: string[] }>;
  steps(trick: string, problem: string, answer: string): Promise<string | null>;
}

const SCHEMA = {
  type: "object",
  properties: {
    has_problem: { type: "boolean", description: "Whether there is a whole math problem to solve" },
    problem: {
      type: "string",
      description:
        "The problem, word for word, with math in LaTeX between dollar signs. Describe every picture " +
        "exactly: shapes, labels, lengths, and what is where. Leave out the student's own work",
    },
    title: {
      type: "string",
      description: "A name for this problem in a list of many, in 2 to 6 plain words that tell it from others, such as " +
        '"Shaded area in a hexagon" or "51² − 49²". No LaTeX, and never the answer or how to find it',
    },
    typed: {
      type: "string",
      description: 'If it is plain arithmetic, the way a child types it, such as "48 x 52". Otherwise empty',
    },
    solution: { type: "string", description: "Each step, short, for a tutor who must check a student's work" },
    answer: { type: "string", description: "Only the final value, without units or words. Lowest terms" },
    topic: {
      type: "string",
      description: "The theorem, formula, property or method that the problem rests on, by the name that a math book " +
        "gives it, such as Triangle Inequality Theorem, Multiplication Principle or Difference of Squares. Only the name. Empty if it needs only plain skills, such as adding fractions, percents, an equation or the order of operations",
    },
    meaning: { type: "string", description: "What it says, in one short sentence, and with letters where that is usual" },
    level: {
      type: "integer",
      description: "Who brings a problem like this: 1 a student in grades 3 to 5, 2 in grades 6 to 8 with schoolwork, " +
        "3 one who trains for AMC 8 or MATHCOUNTS, 4 for AMC 10, 5 for AMC 12 or AIME",
    },
    routine: {
      type: "string",
      description: "Judge from the problem who brings it: the grade, and how strong in competitions. Then the skills in it " +
        "that such a student has done a hundred times, in a few words, such as: simplifying, factoring, plugging in values. " +
        "For an easy problem that is little or nothing, because there the basic steps are the point",
    },
    challenge: { type: "string", description: "In a few words, the one or two ideas that make this problem hard for that student" },
    opening: {
      type: "string",
      description: "The first question to this student, in 15 words or fewer: about the first idea of the challenge, so that a " +
        "student at this level has to think, but can say something. It names neither the idea nor what to do. Never " +
        "arithmetic, a formula they know, what a word means to someone who knows it, or something that can be read off the " +
        "problem. From level 3 on it is a question that such a student would find interesting. If a condition of the " +
        "problem, such as whole numbers, a right angle or all different, decides what the right reply is, the question " +
        "says it. Otherwise they answer an easier question",
    },
    plan: {
      type: "array",
      items: { type: "string" },
      description: "How a good teacher gets from the topic to the answer with a student in 2 to 6 steps, one short line each. " +
        "A step begins with ASK when the student should find it, because it is part of the challenge, or with SHOW when it is " +
        "routine and the teacher just writes it down. The equation that ties two things together, the split into cases, what to " +
        "add, count twice or cancel, and the extra line in a drawing are ideas: ASK. Then: " +
        "what to find, its equation or inequality, and what a drawing would show. The topic comes first. Then the " +
        "shortest algebra with letters, wherever the problem has an unknown, never trying one number after another. " +
        "For plain arithmetic, the shortcut and the property behind it",
    },
    doubt: {
      type: "string",
      description:
        "Usually empty, also when the student or their book is wrong. Only when the answer could be another one: " +
        "what can't be read, what is missing, or how else the problem can be read",
    },
  },
  required: ["has_problem", "problem", "title", "typed", "solution", "answer", "topic", "meaning", "level", "routine", "challenge", "opening", "plan", "doubt"],
};

const INSTRUCTIONS = `You prepare competition math problems for a tutor. Solve the problem that the
student brings, and check the result in a second way before you answer. The student may be wrong, and so
may an answer in their book: work it out yourself. If part of the problem can't be read, say so in
"doubt" and don't guess. If there is no whole problem yet, set has_problem to false and leave the rest
empty. The last problem that the student brought is the one that counts.`;

const readTry = (value: unknown): Try => {
  const given = (value ?? {}) as Record<string, unknown>;
  const text = (name: string) => typeof given[name] === "string" ? (given[name] as string).trim() : "";
  return {
    has_problem: given.has_problem === true && !!text("problem") && !!text("answer"),
    problem: text("problem"),
    title: text("title"),
    typed: text("typed"),
    solution: text("solution"),
    answer: text("answer"),
    topic: text("topic"),
    meaning: text("meaning"),
    routine: text("routine"),
    level: typeof given.level === "number" ? given.level : 0,
    opening: text("opening"),
    challenge: text("challenge"),
    plan: Array.isArray(given.plan) ? given.plan.filter((x): x is string => typeof x === "string" && !!x.trim()) : [],
    doubt: text("doubt"),
  };
};

const askEngine = async (engine: Engine, { typed, answer }: Try) => {
  if (!typed || typed.length > 160) return null;
  try {
    const { problem, tricks } = await engine.find(typed);
    if (!problem) return null;
    const steps = await Promise.all(
      tricks.slice(0, 3).map((trick) => engine.steps(trick, problem, answer)),
    );
    const found = steps.findIndex((x) => x);
    return { tricks, steps: found < 0 ? null : steps[found] };
  } catch (error) {
    // It only helps, so the tutor goes on without it.
    console.error("the engine didn't answer", error);
    return null;
  }
};

/** Null when the student hasn't brought a problem yet. */
export const solve = async (
  model: Model,
  engine: Engine,
  text: string,
  photo: Photo | undefined,
  timeLeft: () => number,
): Promise<Notes | null> => {
  const attempt = async (more = "") =>
    readTry(
      await model({
        instructions: INSTRUCTIONS + more,
        text,
        photo,
        schema: SCHEMA,
        effort: "medium",
        timeoutMs: Math.min(75_000, timeLeft()),
      }),
    );
  const settled = await Promise.allSettled([attempt(), attempt()]);
  const tries = settled.flatMap((x) => x.status === "fulfilled" ? [x.value] : []);
  if (!tries.length) throw (settled[0] as PromiseRejectedResult).reason;
  const found = tries.filter((x) => x.has_problem);
  if (!found.length) return null;

  const [first, second] = found;
  const notes = (chosen: Try, isSure: boolean, doubt = chosen.doubt): Notes => ({
    problem: chosen.problem,
    title: chosen.title,
    answer: chosen.answer,
    solution: chosen.solution,
    topic: chosen.topic,
    meaning: chosen.meaning,
    routine: chosen.routine,
    level: chosen.level,
    opening: chosen.opening,
    challenge: chosen.challenge,
    plan: chosen.plan,
    isSure,
    doubt,
    tricks: [],
  });

  for (const one of found) {
    const known = await askEngine(engine, one);
    if (known?.steps)
      return { ...notes(one, true), solution: known.steps, tricks: known.tricks };
  }
  if (!second) return notes(first, false, first.doubt || "It was worked out only once.");
  if (isSameAnswer(first.answer, second.answer))
    return notes(first, !first.doubt && !second.doubt, first.doubt || second.doubt);

  const both = `${first.answer} and ${second.answer}`;
  const third = await attempt(
    ` Two people got different answers, ${both}. Work it out from the start and see who is right, or neither.`,
  ).catch(() => null);
  const agreed = third?.has_problem &&
    found.some((x) => isSameAnswer(x.answer, third.answer));
  return agreed && !third.doubt
    ? notes(third, true)
    : notes(third?.has_problem ? third : first, false, third?.doubt || `Working it out gave both ${both}.`);
};
