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
