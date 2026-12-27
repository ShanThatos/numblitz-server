// A second look at what the student just said. A tutor with a plan easily takes a right step for a
// wrong one because it isn't the step in the plan. This looks only at whether it is true.

import type { Model } from "./model.ts";

export const VERDICTS = ["right", "wrong", "neither"] as const;
export type Verdict = typeof VERDICTS[number];

export interface Check {
  verdict: Verdict;
  why: string;
}

const SCHEMA = {
  type: "object",
  properties: {
    value: { type: "string", description: "What the student's last message comes to with the numbers of the problem. Empty if it has none" },
    asked: { type: "string", description: "What the tutor's last question asks for, and what that comes to" },
    whole: { type: "string", description: "What the problem itself asks for, and what that comes to" },
    fits: {
      type: "string",
      enum: ["asked", "whole", "other step", "nothing", "no claim"],
      description: "What the student's message is right for. whole: an expression that isn't what the tutor asked for, but has the " +
        "value of all that the problem asks for. other step: a true statement about something else, and the message says about " +
        "what. nothing: it is false. no claim: a question or an \"idk\"",
    },
    why: { type: "string", description: "One sentence: the numbers or the algebra that show it" },
  },
  required: ["value", "asked", "whole", "fits", "why"],
};

const VERDICT_OF: Record<string, Verdict> = {
  "asked": "right",
  "whole": "right",
  "other step": "right",
  "nothing": "wrong",
  "no claim": "neither",
};

const INSTRUCTIONS = `You check one message of a student who works on a math problem with a tutor: is it true for this
problem, and for what? The student may use another way than the notes, or be ahead of the tutor. Work out the
values before you decide. Careless writing and unfinished steps are fine.`;

const TELLS_SCHEMA = {
  type: "object",
  properties: {
    tells: {
      type: "boolean",
      description: "Whether the draft itself shows or says the final answer of the problem, or confirms one that the student hasn't said",
    },
  },
  required: ["tells"],
};

/** Small answers, such as 8, also stand in a draft for something else. True when it can't be told. */
export const tells = async (model: Model, problem: string, answer: string, talk: string, draft: string, timeoutMs: number) => {
  try {
    const { tells } = await model({
      instructions: "A tutor must not say the final answer of a problem before the student does. You read the tutor's next " +
        "message before it is sent. The same number can also stand in it for something else, such as a side, a digit, a step on " +
        "the way, a number from the problem or a number of the student's: that is fine. So is the " +
        "answer once the student has said it in any words: \"it doesn't exist\" is undefined.",
      text: `THE PROBLEM\n${problem}\nFinal answer: ${answer}\n\nTHE CONVERSATION\n${talk}\n\nTHE TUTOR'S NEXT MESSAGE\n${draft}`,
      schema: TELLS_SCHEMA,
      effort: "low",
      timeoutMs,
    }) as { tells?: unknown };
    return tells !== false;
  } catch (error) {
    console.error("the draft wasn't checked", error);
    return true;
  }
};

const quote = (description: string) => ({ type: "string", description: `${description} Quote it. Empty if there is nothing like that` });
const REVIEW_SCHEMA = {
  type: "object",
  properties: {
    idea: quote(
      "What the draft tells, writes as an equation or draws of the idea that makes the problem hard, though the student has " +
        "neither said it nor been asked for it before. A question that names what to do, such as \"which should you place " +
        "first?\" where placing first is the idea, tells it too. A name for what the student already said doesn't.",
    ),
    routine: quote(
      "The question, if this student surely answers it without a thought: arithmetic, a formula they know, something that the " +
        "problem or the tutor already said, the obvious next line of algebra, or something to read or count off the figure, " +
        "such as which point is above another. Such a thing is told, and the question is what follows from it.",
    ),
    wrong: quote(
      "What isn't true, as mathematics or about this problem, such as a yes to something that is only half right.",
    ),
    unclear: quote(
      "What this student can't make sense of: a blank that asks for something else than the question does, two questions at " +
        "once, a letter or word that nobody explained and that the student doesn't use.",
    ),
    better: {
      type: "string",
      description: "If you quoted anything: what the tutor could ask instead, in 15 words or fewer, without telling the idea",
    },
  },
  required: ["idea", "routine", "wrong", "unclear", "better"],
};

/** Reads a draft with fresh eyes, beside the notes. Null when there is nothing to change. */
export const review = async (model: Model, problem: string, talk: string, draft: string, timeoutMs: number) => {
  try {
    const found = await model({
      instructions: "You coach math tutors. You read a tutor's next message before the student gets it. The tutor should let the " +
        "student find each idea, and do the routine work itself. Most drafts are fine, so quote only what is clearly wrong. A " +
        "student who has said twice in a row that they are lost may be shown a step.",
      text: `${problem}\n\nTHE CONVERSATION\n${talk}\n\nTHE TUTOR'S NEXT MESSAGE\n${draft}`,
      schema: REVIEW_SCHEMA,
      effort: "low",
      timeoutMs,
    }) as Record<string, unknown>;
    const said = (key: string) => typeof found[key] === "string" ? found[key].trim() : "";
    const faults = [
      said("idea") && `It gives away what the student should find: ${said("idea")}`,
      said("routine") && `It asks for something too easy: ${said("routine")}`,
      said("wrong") && `It isn't true: ${said("wrong")}`,
      said("unclear") && `The student won't understand: ${said("unclear")}`,
    ].filter(Boolean);
    return faults.length ? `${faults.join("\n")}${said("better") && `\nPerhaps instead: ${said("better")}`}` : null;
  } catch (error) {
    console.error("the draft wasn't reviewed", error);
    return null;
  }
};

/** Worth a check: something with a number, a sign or a letter for one in it, or a whole sentence. */
export const hasClaim = (text: string) =>
  text.trim().split(/\s+/).length > 5 ||
  /\d|[=<>^+*/]|\b[a-z]\b/i.test(text.replace(/\b(?:i|a)\b/gi, "")) && text.trim() !== "?";

/** Null when it can't be told in time. The tutor then goes by its own judgment. */
export const check = async (model: Model, about: string, talk: string, said: string, timeoutMs: number): Promise<Check | null> => {
  try {
    const answer = await model({
      instructions: INSTRUCTIONS,
      text: `${about}\n\nTHE CONVERSATION\n\n${talk}\n\nCheck the student's last message.`,
      schema: SCHEMA,
      effort: "medium",
      timeoutMs,
    }) as { fits?: string; why?: string } | null;
    // A number alone answers something. If it isn't what was asked, only the tutor can tell what was meant.
    if (answer?.fits === "other step" && /^[\s$]*-?[\d.,/]+[\s$?.]*$/.test(said)) return null;
    const verdict = VERDICT_OF[answer?.fits ?? ""];
    const place = answer?.fits === "whole" ? "It is already all that the problem asks for. " : "";
    return verdict ? { verdict, why: place + (answer?.why ?? "") } : null;
  } catch (error) {
    console.error("the student's message wasn't checked", error);
    return null;
  }
};
