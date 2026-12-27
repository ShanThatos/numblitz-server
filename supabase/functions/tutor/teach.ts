// The tutor's next words. How it teaches is private: those instructions are in the database, in
// private.tutor_setup, never in this repo.

import { givesAway } from "./answer.ts";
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
  /** What the tutor thought about the student's message. Never sent to the app. */
  thought?: string;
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
    thought: {
      type: "string",
      description:
        "Private. First check the student's last message: work out whether each part is right. Then say where " +
        "exactly they are stuck, and what the smallest question is that could move them",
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
    page: { type: "string", description: "The name of one NumBlitz page from the list, or empty" },
  },
  required: ["thought", "is_math", "new_problem", "say", "page"],
};

/** Says nothing about the problem, for when two tries both gave the answer away. */
export const SAFE_WORDS = "Let’s go one step back. Which part are you sure about so far, and where does it get unclear?";
const MOST_LETTERS = 1500;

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
  const text = `${aboutProblem(notes)}\n\nTHE CONVERSATION SO FAR\n\n${transcript(messages)}`;
  const known = [
    notes?.problem ?? "",
    ...messages.filter(({ who }) => who === "student").map((x) => x.text),
  ].join("\n");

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
    const page = pages.find(({ name }) => name === answer?.page)?.name;
    if (answer?.is_math === false) return { isNewProblem: false, message: null };
    return {
      isNewProblem: stopsAtNew && answer?.new_problem === true,
      message: {
        who: "tutor",
        text: say,
        ...(drawing && { drawing }),
        ...(page && { page }),
        ...(typeof answer?.thought === "string" && { thought: answer.thought }),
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

  const first = await attempt();
  if (first.isNewProblem) return first;
  const problem = problemWith(first);
  if (!problem) return first;
  const second = await attempt(`\n\nWRITE IT AGAIN. ${problem}`);
  if (!problemWith(second)) return second;
  return { isNewProblem: false, message: { who: "tutor", text: SAFE_WORDS } };
};
