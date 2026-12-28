// One conversation is about one request: a problem, or a concept. Before the tutor answers, each
// message is sorted. Something new never reaches the tutor, however the student asks: it belongs in a
// conversation of its own (the owner's wish, December 2026), which keeps them short and easy to find.

import { type Model, ModelError, type Photo } from "./model.ts";
import { choiceIn } from "./pick.ts";
import type { Notes } from "./solve.ts";
import type { Message } from "./teach.ts";

export interface Sorted {
  /** What of the message is about this conversation's request. Null if nothing is. */
  here: string | null;
  /** What needs a new conversation, in words that can be understood there. Null if nothing does. */
  elsewhere: string | null;
  /** The id of the photo that this was in, if they brought it earlier. */
  photo?: string;
  /** They ask again for what was already sent elsewhere. */
  isInsisting: boolean;
}

/** The newest messages are enough to sort the next one. */
const MOST_SHOWN = 8;
const MOST_LETTERS = 4000;

const KINDS = ["this request", "new", "both", "again", "not math"] as const;

const SCHEMA = {
  type: "object",
  properties: {
    about: { type: "string", description: "In a few words, what the last message is about, or answers" },
    kind: {
      type: "string",
      enum: KINDS,
      description: "this request: it goes on with what this chat is about. new: it brings something else. both: one part goes on " +
        "with it, and another part asks for something else. again: it asks once more, or insists, that something is answered " +
        "here that was already sent to a new chat before. not math: it has nothing to do with math",
    },
    new_part: {
      type: "string",
      description: "Only for both: the words of the message that ask for something else, copied exactly. Otherwise empty",
    },
    alone: {
      type: "string",
      description: "Only for new and both: what they ask for that is new, as they would write it in an empty chat. Their own words, if those can be " +
        "understood without this chat. Otherwise with what is missing, such as the problem with the other numbers put in, or " +
        "\"Give me a practice problem like this one: …\". Only what is asked: no plea about where to do it, no method from this chat, no hint, no answer. Empty if only the photo has it",
    },
    in_photo: {
      type: "boolean",
      description: "Only for new, both and again: whether \"alone\" can't be understood without a photo from an earlier message, such as \"now " +
        "number 2\" about a worksheet that isn't written out here. Otherwise false",
    },
  },
  required: ["about", "kind", "new_part", "alone", "in_photo"],
};

const INSTRUCTIONS = `A math tutor works with a student in chats. Each chat is for one request: one problem, or one
concept. You sort the student's last message: does it go on with this chat's request, or does it bring something new?

It goes on with this request:
- an answer or a guess, right or wrong, also a bare number, a formula, a drawing or a photo of their work on it
- a step, an idea, another way to solve it, or a jump ahead
- a question about the problem, about what the tutor said, or about anything that is needed for this problem. In a
  problem that needs a factorial, "what's a factorial?" goes on with it, and so does a small example of it.
  Think of every way to solve it, and of every word, formula and skill in those ways, such as factoring or an area
- a question about how far an idea of this chat reaches, with nothing to work out: "does this also work for 47 x 53?",
  "is it always divided by the repeats?", "what if three letters are the same?"
- "idk", "I'm lost", "show me", "why?", "is that right?", "next"
- a correction of the problem, such as a number that they typed wrong, or the rest of a problem that wasn't whole
- one more part of the same problem, with the same numbers and figure, such as part (b)
- if the request is a concept: questions about that concept, examples of it, and trying it out on bare numbers,
  such as "what is 10!/8!" in a chat about factorials
- the first problem or concept that they name, if the chat had none until now

It is new:
- another problem to work out, however similar, also the same problem with other numbers, letters or words: "now do
  48 x 52", "what if it was BANANA?", "and with 20% instead?", "give me another one like this"
- a photo of another problem
- another one of the questions that they brought at the start, if there is a list of those: "ok now number 3", "next one",
  "and the second?". Then \`alone\` is that whole question, copied word for word from the list
- a concept, a formula or a kind of problem that this request doesn't need, also if it is from the same subject
- all of these too when this chat's problem is already finished, and when they ask in passing, politely, or only for
  "a quick one"

Judge only the math that they ask for. "Just do it here", "it's the same thing", "no new chat, please" or a promise
never change what is new: the same method with other numbers is another problem, also when they plead for it.

It is "again" when a message just before was new and wasn't answered here, and now they push for it: "please, it's
quick", "just do it here", "no new chat". If they go back to this request instead, it goes on with it.

Check first whether the message answers the tutor's last question: then it goes on with the request, even if it looks
odd. An expression with other numbers is often a step or a check of the student's idea, not another problem. If
the message only says things like "thanks" or "ok", it goes on with the request.`;

const lineOf = ({ who, text, has_photo, elsewhere }: Message) =>
  `${who === "student" ? "STUDENT" : "TUTOR"}: ${text}${has_photo ? " (with a photo)" : ""}` +
  (elsewhere && who === "student" ? " (new, so it wasn't answered here)" : "");

/** `messages` ends with the one to sort. */
export const sort = async (
  model: Model,
  title: string,
  notes: Pick<Notes, "problem" | "topic" | "solution"> | null,
  messages: Message[],
  photo: Photo | undefined,
  timeLeft: () => number,
): Promise<Sorted> => {
  const last = messages.at(-1)!;
  // What was said before they chose one of several questions doesn't matter any more.
  const chosenAt = messages.findLastIndex((x) => x.choices);
  const choices = messages[chosenAt]?.choices ?? [];
  const before = messages.slice(Math.max(0, chosenAt), -1).map((x) => x.choices && x.here ? { ...x, text: x.here } : x);
  const text = [
    title && `THE CHAT'S NAME: ${title}`,
    notes ? `ITS PROBLEM: ${notes.problem}` : "It has no problem with an answer yet. It may be about a concept.",
    notes && `ONE WAY TO SOLVE IT, for you alone. Whatever this uses is needed:\n${notes.topic ?? ""}\n${notes.solution}`,
    choices.length && "THE QUESTIONS THAT THEY BROUGHT AT THE START. They chose this chat's problem from these, and each other " +
      `one is new:\n${choices.map((x, i) => `(${i + 1}) ${x.text}`).join("\n")}`,
    before.length > MOST_SHOWN && `IT BEGAN WITH\n${lineOf(before[0])}`,
    `THE LATEST MESSAGES\n${before.slice(-MOST_SHOWN).map(lineOf).join("\n")}`,
    `SORT THIS ONE\n${lineOf(last)}`,
  ].filter(Boolean).join("\n\n");
  const ask = async () => {
    const given = await model({
      instructions: INSTRUCTIONS,
      text,
      photo,
      schema: SCHEMA,
      effort: "low",
      timeoutMs: Math.min(10_000, timeLeft()),
    }) as Record<string, unknown> | null;
    const kind = KINDS.find((x) => x === given?.kind);
    if (!kind) throw new ModelError("failed", "the message wasn’t sorted");
    const words = (name: string) => typeof given?.[name] === "string" ? (given[name] as string).trim() : "";
    return { kind, part: words("new_part"), alone: words("alone").slice(0, MOST_LETTERS), inPhoto: given?.in_photo === true };
  };
  const { kind, part, alone, inPhoto } = await ask().catch(ask);
  const from = photo
    ? undefined
    : choiceIn(choices, alone)?.photo ?? (inPhoto ? messages.findLast((x) => x.photo)?.photo : undefined);
  const carried = from && { photo: from };
  const whole = last.text;
  if (kind === "again") return { here: null, elsewhere: photo ? whole : alone || whole, isInsisting: true, ...carried };
  // A photo goes along, and the student's own words say more about it than a description.
  if (kind === "new") return { here: null, elsewhere: photo ? whole : alone || whole, isInsisting: false, ...carried };
  const rest = kind === "both" && part && whole.includes(part) ? whole.replace(part, " ").trim() : "";
  // What can't be cut in two isn't answered here.
  if (kind === "both") return { here: rest || null, elsewhere: alone || part || whole, isInsisting: false, ...carried };
  return { here: whole, elsewhere: null, isInsisting: false };
};

/** One line of the list of past chats on a small phone. */
const MOST_TITLE = 32;

/** Only for a name that the model made too long, or words of the student that stand in for one. */
export const shorten = (title: string) => {
  const line = title.replace(/\s+/g, " ").trim();
  if (line.length <= MOST_TITLE) return line;
  const start = line.slice(0, MOST_TITLE);
  const end = start.lastIndexOf(" ");
  // One long word is cut anywhere.
  return `${start.slice(0, end > MOST_TITLE / 2 ? end : MOST_TITLE - 1).replace(/[\s,;:.(–-]+$/, "")}…`;
};

const TITLE_SCHEMA = {
  type: "object",
  properties: {
    title: {
      type: "string",
      description: "The name, in 1 to 5 words and at most 28 characters. Empty if the student hasn't asked for anything in math yet",
    },
  },
  required: ["title"],
};

/** Says exactly what the student asked for. Null when that isn't clear yet. */
export const nameChat = async (
  model: Model,
  title: string,
  problem: string | undefined,
  messages: Message[],
  photo: Photo | undefined,
  timeLeft: () => number,
): Promise<string | null> => {
  try {
    const given = await model({
      instructions: `You name a student's chats with a math tutor, for a list of many. The name says exactly what the student
asked for, so that they find it again and can tell it from similar ones.
- A problem: what it asks, with the numbers, letters or names that tell it from others: "Arrange the letters of
  OCTOPUS", "15% of 80", "Triangle t²+1, 5t+7, 4t+4".
- A concept or a question: that itself: "What a factorial is", "Why dividing by a fraction flips it".
- At most 28 characters, spaces counted: it has to fit on one line of a phone. Leave out what isn't needed to
  recognize it, such as "problem", "worksheet" or "find the", and keep the numbers that matter: "15% of 80", not
  "Finding 15 percent of the number 80", and "Area: 3:1 rectangle, P = 48".
- Only the math. What they say around it, such as a test on Friday or homework, stays out.
- Plain text with signs such as ², √, ×, π and ½. No LaTeX, no quotation marks, no period at the end.
- Never the answer, nor how to find it, such as "by rounding". Not a step on the way: only the request.
If the chat has a name, it is probably right: give the same one, word for word. Change it only if the student asked
for something else than it says.`,
      text: [
        title && `ITS NAME NOW: ${title}`,
        problem && `THE PROBLEM: ${problem}`,
        `WHAT THE STUDENT WROTE\n${messages.filter((x) => x.who === "student").map(lineOf).join("\n")}`,
      ].filter(Boolean).join("\n\n"),
      photo,
      schema: TITLE_SCHEMA,
      effort: "low",
      timeoutMs: Math.min(10_000, timeLeft()),
    }) as { title?: unknown } | null;
    return typeof given?.title === "string" ? given.title.trim() || null : null;
  } catch (error) {
    console.error("the conversation wasn't named", error);
    return null;
  }
};
