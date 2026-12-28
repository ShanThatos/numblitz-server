// One conversation is about one question. A student may bring several at once, typed, in one photo or in
// photos one after the other. Then the tutor teaches none of them yet: it asks which one to do here (the
// owner's wish, December 2026). The others need conversations of their own: see sort.ts.

import { type Model, ModelError, type Photo } from "./model.ts";
import { type Message, transcript } from "./teach.ts";

/** One of several questions that a student brought. */
export interface Choice {
  /** The whole question, with what a picture shows, because the model sees a photo only once. */
  text: string;
  /** The id of the small copy of the photo that it is in. */
  photo?: string;
}

export interface Picked {
  /**
   * `one` is for a single question, also when the student brought several and says which. `several`: it
   * isn't clear yet which one to do. `none`: there is no math in it.
   */
  kind: "one" | "several" | "none";
  /** All that they can choose from. Empty if they brought only one question. */
  choices: Choice[];
  /** Only for `one`, and only if there were several. */
  chosen?: Choice;
  /** What the student said about the chosen question, such as their own answer. */
  work: string;
}

export const PICK_WORDS = {
  first: "One question at a time. Which one should we do here? Each of the others gets its own chat.",
  again: "We can only do one question in this chat. Which one do you want to start with?",
};
/** The name of a conversation until a question is chosen. */
export const PICK_TITLE = "Several questions";

const KINDS = ["one", "several", "none"] as const;

const SCHEMA = {
  type: "object",
  properties: {
    labels: {
      type: "array",
      items: { type: "string" },
      description: "Go through the last message, and through its whole photo from top to bottom, column by column. For each separate question " +
        "there: its number, or its first words if it has none. All of them, also when the student wants just one. A marked, circled " +
        "or half-solved one is one of them, not the only one. Leave out a neighbor that the edge of the photo cuts off, so that " +
        "its question can't be read to the end: nobody can choose it",
    },
    questions: {
      type: "array",
      items: { type: "string" },
      description: "Empty if labels has none, or if it has one and nothing is waiting. Otherwise all of them, also when the student wants just one, because the others are " +
        "for later. Each whole and word for word, so " +
        "that it can be solved without the others. With its own number if it has one, such as \"7. What is …\", with instructions that " +
        "stand above several, with its choices, with math in LaTeX between dollar signs, and with every picture described exactly: " +
        "shapes, labels, lengths. Never an answer",
    },
    kind: {
      type: "string",
      enum: KINDS,
      description: "one: there is only one question, or the student says which one to do. several: there are two or more, and they don't " +
        "say which one, or they want more than one. none: the message has nothing to do with math or with choosing a question",
    },
    chosen: {
      type: "string",
      description: "Only for one, and only if there are several questions here or waiting: the one that the student wants, copied word for word " +
        "from the waiting ones or from `questions`. Otherwise empty",
    },
    work: {
      type: "string",
      description: "Only with chosen: what the student says about that question itself, such as their answer, their work or where they are " +
        "stuck, in their own words. Not the question, and not the words that only say which one it is. Usually empty",
    },
  },
  required: ["labels", "questions", "kind", "chosen", "work"],
};

const INSTRUCTIONS = `A math tutor works with a student on exactly one question in each chat. You look at what the student
brings, and find out whether that is one question or several.

These are ONE question:
- a problem with its parts, if the parts share the same story, numbers or figure: "A box is 3 by 4 by 5. (a) Find the
  volume. (b) Find the surface area."
- a problem with several unknowns or equations that belong together, or with answer choices
- a problem with the student's own work, notes, answer, or questions about it: "is it 12? why do I divide by 2?"
- a problem together with an idea that it needs: "what's a factorial, and how do I use it for OCTOPUS?"
- one concept, with examples of it, or a comparison of two: "what's the difference between GCF and LCM?"
- a problem that is spread over the words and the photo, such as a photo of a figure and a question about it
- in a chat that already goes on about something: an answer, a step, or examples of the same concept

These are SEVERAL:
- two or more problems that can be solved without each other, however short or similar: "12 x 12 and 13 x 13", "3/4 + 1/8,
  15% of 80, 7!", lines of a list, exercises on a worksheet, problems on a page of a test
- lettered exercises that only share an instruction: "Simplify. a) 6/8 b) 10/15"
- a photo with one problem, and words that ask about another one
- a problem, and a concept that it doesn't need

A photo often shows bits of a neighboring problem at its edge. What is cut off so that nobody could solve it doesn't count.

When there are several, look whether the student says which one: "help with number 5", "the triangle one" or "the second".
Then it is one, and that is chosen. Only words choose: a circle, a mark or work beside one in a photo doesn't. If they type one of the problems of the
photo, they want that one, also if they say nothing else about it: the photo is only where it comes from. "Any", "you pick", "idk" and "start with the first" choose the first one. "All of them", "both", "1 and 3",
"help me with these" or "do 1 first, then 2 here" choose none yet: several. A plea to do them all changes nothing.

If questions are waiting, the tutor has just asked which one to do. Numbers such as "2" or "#2" mean the question's own
number if it has one, otherwise its place in the list. If the message brings a new question:
- they want that one now: "actually, what's 15% of 60?", "this one instead", or one typed question with nothing else. Then
  it is the chosen one: write it whole
- they only add it to the others: "and this", "also this one", or a photo without words. Then it is several, and the new
  one is in \`questions\`, also when it is a single one
"ok", "what?" or anything else that doesn't choose is several too.`;

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Without the question's own number, such as "7." or "b)", which is easily lost. */
const withoutNumber = (text: string) => plain(text.replace(/^\s*\(?(?:\d{1,3}|[a-z])[.)]\s+/i, ""));

const isSame = (a: string, b: string) => withoutNumber(a) === withoutNumber(b);

/** The one of the choices that these words are, or have in them. */
export const choiceIn = (choices: Choice[], text: string) => {
  const wanted = plain(text);
  return choices.find((x) => plain(x.text) === wanted) ??
    choices.find((x) => isSame(x.text, text)) ??
    choices.find((x) => withoutNumber(x.text).length > 8 && wanted.includes(withoutNumber(x.text)));
};

/** `messages` ends with the one to look at. `waiting` are the questions that the tutor just asked to choose from. */
export const pick = async (
  model: Model,
  waiting: Choice[],
  messages: Message[],
  photo: Photo | undefined,
  /** Where the photo will be kept. */
  photoId: string | undefined,
  timeLeft: () => number,
): Promise<Picked> => {
  const before = messages.slice(0, -1);
  const text = [
    before.length && `THE CHAT SO FAR\n${transcript(before)}`,
    waiting.length && `QUESTIONS THAT ARE WAITING\n${waiting.map((x, i) => `(${i + 1}) ${x.text}`).join("\n")}`,
    `THE STUDENT'S LAST MESSAGE\n${transcript(messages.slice(-1))}`,
  ].filter(Boolean).join("\n\n");
  const ask = async (isLast = false): Promise<Picked> => {
    const given = await model({
      instructions: INSTRUCTIONS,
      text,
      photo,
      schema: SCHEMA,
      effort: "low",
      // A worksheet takes a while to write down.
      timeoutMs: Math.min(40_000, timeLeft()),
    }) as Record<string, unknown> | null;
    const kind = KINDS.find((x) => x === given?.kind);
    if (!kind) throw new ModelError("failed", "nobody knows how many questions there are");
    const words = (name: string) => typeof given?.[name] === "string" ? (given[name] as string).trim() : "";
    const listed = Array.isArray(given?.questions)
      ? given.questions.filter((x): x is string => typeof x === "string" && !!x.trim())
      : [];
    const labels = Array.isArray(given?.labels)
      ? given.labels.filter((x): x is string => typeof x === "string" && !!x.trim())
      : [];
    const isMissing = labels.length > 1 && listed.length < 2;
    if (isMissing && !isLast) throw new ModelError("failed", "the questions are missing");
    const from = photoId && { photo: photoId };
    // Their numbers are enough to choose from, and the photo has the rest.
    const added = (isMissing ? labels : listed).map((x) => ({ text: x.trim(), ...from }));
    const choices = [...waiting, ...added.filter((x) => !choiceIn(waiting, x.text))];
    if (kind === "none") return { kind, choices, work: "" };
    // A new chat for one question of a worksheet starts with its words and the whole photo.
    const typed = photo && kind === "several" && added.find((x) => isSame(x.text, messages.at(-1)!.text));
    if (typed) return { kind: "one", choices, chosen: typed, work: "" };
    // Without a word from the student nothing is chosen, whatever the model thinks.
    if (kind === "several" || (added.length > 1 && !messages.at(-1)!.text)) {
      if (choices.length < 2) throw new ModelError("failed", "several questions, but not which");
      return { kind: "several", choices, work: "" };
    }
    if (choices.length < 2) return { kind, choices: [], work: "" };
    const chosen = words("chosen");
    if (!chosen) return { kind: "several", choices, work: "" };
    return { kind, choices, chosen: choiceIn(choices, chosen) ?? { text: chosen, ...from }, work: words("work") };
  };
  return ask().catch(() => ask(true));
};
