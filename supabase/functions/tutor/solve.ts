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
  /** All of it, with what a picture shows, because the photo itself isn't kept. */
  problem: string;
  answer: string;
  solution: string;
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
  typed: string;
  solution: string;
  answer: string;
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
    typed: {
      type: "string",
      description: 'If it is plain arithmetic, the way a child types it, such as "48 x 52". Otherwise empty',
    },
    solution: { type: "string", description: "Each step, short, for a tutor who must check a student's work" },
    answer: { type: "string", description: "Only the final value, without units or words. Lowest terms" },
    doubt: {
      type: "string",
      description:
        "Usually empty, also when the student or their book is wrong. Only when the answer could be another one: " +
        "what can't be read, what is missing, or how else the problem can be read",
    },
  },
  required: ["has_problem", "problem", "typed", "solution", "answer", "doubt"],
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
    typed: text("typed"),
    solution: text("solution"),
    answer: text("answer"),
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
    answer: chosen.answer,
    solution: chosen.solution,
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
