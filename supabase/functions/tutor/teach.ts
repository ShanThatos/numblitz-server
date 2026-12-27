// The tutor's next words. How it teaches is private: those instructions are in the database, in
// private.tutor_setup, never in this repo.

import { givesAway, names } from "./answer.ts";
import { type Drawing, DRAWING_SCHEMA, readDrawing } from "./drawing.ts";
import type { Model, Photo } from "./model.ts";
import type { Notes } from "./solve.ts";

export interface Message {
  who: "student" | "tutor";
  text: string;
  /** The photo itself isn't kept. */
  has_photo?: boolean;
  drawing?: Drawing;
  /** The name of a trick whose page is linked. */
  page?: string;
  /** Where the student stands, in the tutor's eyes. Never sent to the app. */
  insight?: string;
  /** What the owner would have said instead. */
  note?: string;
}

export interface Reply {
  /** Null when the tutor stays silent, as it does for everything but math. */
  message: Message | null;
  /** The student went on to another problem, which has to be solved first. */
  isNewProblem: boolean;
}

export interface Page {
  name: string;
  title: string;
  category_name: string;
}

const SCHEMA = {
  type: "object",
  properties: {
    // Only a summary: Anthropic's models refuse to write down how they think.
    insight: {
      type: "string",
      description: "For the teacher who looks at this later, in one sentence: what the student has right, and where they are stuck",
    },
    is_math: {
      type: "boolean",
      description:
        "Whether the student's last message is about a math problem or a math idea, or goes on with one. " +
        "If not, nothing is sent and the rest can stay empty",
    },
    new_problem: {
      type: "boolean",
      description: "Whether the student's last message brings another problem than the one in your notes",
    },
    say: {
      type: "string",
      description: "What you say to the student. Math in LaTeX between dollar signs, a price as \\$5, **bold** if needed",
    },
    drawing: DRAWING_SCHEMA,
    page: {
      type: "string",
      description: "Left out, unless a NumBlitz page from the list practices exactly the idea you are teaching. Then its name",
    },
  },
  required: ["insight", "is_math", "new_problem", "say"],
};

const FITS_SCHEMA = {
  type: "object",
  properties: { fits: { type: "boolean" } },
  required: ["fits"],
};

/** Models like to link something, so a page needs a second yes. */
const fits = async (model: Model, page: Page, topic: string, timeoutMs: number) => {
  try {
    const answer = await model({
      instructions: "A math website has a practice page for each kind of problem. Say whether a student who has " +
        "worked on this would practice the very same kind of problem or idea on the page, not only a related one.",
      text: `The page: ${page.title} (${page.category_name})\n\nThe student's work: ${topic}`,
      schema: FITS_SCHEMA,
      effort: "low",
      timeoutMs,
    }) as { fits?: unknown } | null;
    return answer?.fits === true;
  } catch (error) {
    console.error("the page wasn't checked", error);
    return false;
  }
};

/** Says nothing about the problem, for when two tries both gave the answer away. */
export const SAFE_WORDS = "Let’s go one step back. Which part are you sure about so far, and where does it get unclear?";
const MOST_LETTERS = 1500;
/** "I won't hand over the answer" only starts an argument. "I can't tell how you got it" is fine. */
const REFUSES = /\bI (?:won[’']t|will not) |\bI (?:can[’']t|cannot) (?:just )?(?:hand|give|share)/i;

const aboutProblem = (notes: Notes | null) =>
  notes
    ? [
      "YOUR PRIVATE NOTES. The student can't see them.",
      `Problem: ${notes.problem}`,
      `Answer: ${notes.answer}`,
      `One way to solve it: ${notes.solution}`,
      notes.isSure
        ? "This answer was checked."
        : `You are NOT sure of this answer. ${notes.doubt} Tell the student so when it matters, and never bluff.`,
      notes.tricks.length ? `Pages that surely fit: ${notes.tricks.join(", ")}` : "",
    ].filter(Boolean).join("\n")
    : "The student hasn't brought a problem that you can read yet.";

export const transcript = (messages: Message[]) =>
  messages
    .map(({ who, text, has_photo, drawing, page }) =>
      [
        `${who === "student" ? "STUDENT" : "YOU"}: ${text}`,
        has_photo ? "(with a photo)" : "",
        drawing ? `(with your sketch: ${drawing.about})` : "",
        page ? `(with a link to the page ${page})` : "",
      ].filter(Boolean).join(" ")
    )
    .join("\n\n");

export const teach = async (
  model: Model,
  instructions: string,
  notes: Notes | null,
  messages: Message[],
  pages: Page[],
  photo: Photo | undefined,
  timeLeft: () => number,
  /** Whether to stop at a new problem, whose answer isn't known yet. */
  stopsAtNew: boolean,
): Promise<Reply> => {
  const list = pages.map(({ name, title }) => `${name}: ${title}`).join("\n");
  const said = messages.filter(({ who }) => who === "student").map((x) => x.text);
  const known = [notes?.problem ?? "", ...said].join("\n");
  // Models miss it when the answer comes early, and ask on as if it was wrong.
  const isAnswered = !!notes && !names(notes.problem, notes.answer) &&
    names(said.at(-1) ?? "", notes.answer) && !said.slice(0, -1).some((x) => names(x, notes.answer));
  const text = [
    aboutProblem(notes),
    `THE CONVERSATION SO FAR\n\n${transcript(messages)}`,
    isAnswered && "The student's last message has the final answer from your notes in it, for the first time. " +
      "Unless they clearly mean something else, begin by saying that it is right.",
  ].filter(Boolean).join("\n\n");
  // Before that, a page's title could say how to do it.
  const mayLink = !notes || said.some((x) => names(x, notes.answer));

  const attempt = async (more = ""): Promise<Reply> => {
    const answer = await model({
      instructions: `${instructions}\n\nPAGES ON NUMBLITZ\n${list}`,
      text: text + more,
      photo,
      schema: SCHEMA,
      effort: "medium",
      timeoutMs: Math.min(60_000, timeLeft()),
    }) as Record<string, unknown> | null;
    const say = typeof answer?.say === "string" ? answer.say.trim().slice(0, MOST_LETTERS) : "";
    const drawing = readDrawing(answer?.drawing);
    const page = mayLink && pages.find(({ name }) => name === answer?.page)?.name;
    if (answer?.is_math === false) return { isNewProblem: false, message: null };
    return {
      isNewProblem: stopsAtNew && answer?.new_problem === true,
      message: {
        who: "tutor",
        text: say,
        ...(drawing && { drawing }),
        ...(page && { page }),
        ...(typeof answer?.insight === "string" && { insight: answer.insight }),
      },
    };
  };
  const problemWith = ({ message }: Reply) => {
    if (!message) return null;
    const { text, drawing } = message;
    if (!text) return "Your last draft was empty.";
    const all = [text, drawing?.about ?? "", ...(drawing?.shapes ?? []).map((x) => x.text ?? "")].join("\n");
    return notes && givesAway(all, notes.answer, known)
      ? `Your last draft had the answer in it, which the student hasn't said yet: "${text}" Ask for something smaller, without that number.`
      : null;
  };

  const checked = async (reply: Reply): Promise<Reply> => {
    const page = pages.find(({ name }) => name === reply.message?.page);
    if (!reply.message || !page || notes?.tricks.includes(page.name)) return reply;
    const topic = notes?.problem ?? transcript(messages);
    if (await fits(model, page, topic, Math.min(10_000, timeLeft()))) return reply;
    const { page: _, ...message } = reply.message;
    return { ...reply, message };
  };

  const first = await attempt();
  if (first.isNewProblem) return first;
  const problem = problemWith(first) ??
    (REFUSES.test(first.message?.text ?? "")
      ? `Don't say what you won't do. Only ask your question. Your last draft was: "${first.message?.text}"`
      : null);
  if (!problem) return checked(first);
  const second = await attempt(`\n\nWRITE IT AGAIN. ${problem}`);
  if (!problemWith(second)) return checked(second);
  return { isNewProblem: false, message: { who: "tutor", text: SAFE_WORDS } };
};
