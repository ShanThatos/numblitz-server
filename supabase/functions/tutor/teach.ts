// The tutor's next words. How it teaches is private: those instructions are in the database, in
// private.tutor_setup, never in this repo.

import { arithmeticIn, givesAway, isSameAnswer, says, withBlanks, withoutChoices } from "./answer.ts";
import { check, hasClaim, tells, type Verdict, VERDICTS } from "./check.ts";
import { draw, type Figure, HOW_TO_DRAW, readSketch, type Sketch, labelsIn, SKETCH_SCHEMA, wholePowers } from "./drawing.ts";
import { aboutBlocks, type Page } from "./library.ts";
import { type Model, ModelError, type Photo } from "./model.ts";
import { lookAt, makeDrawable } from "./picture.ts";
import type { Choice } from "./pick.ts";
import type { See } from "./see.ts";
import type { Notes } from "./solve.ts";

export interface Message {
  who: "student" | "tutor";
  text: string;
  has_photo?: boolean;
  /** The id of its small copy. Older photos have none. */
  photo?: string;
  figure?: Figure;
  /** How the model wrote it, so that it can go on from there. Never sent to the app. */
  sketch?: Sketch;
  /** The name of a trick whose page is linked. */
  page?: string;
  /** What the student has understood and what is missing, in the tutor's eyes. Never sent to the app. */
  insight?: string;
  /** Part of asking for something new, which this conversation doesn't answer. The tutor never sees it. */
  elsewhere?: boolean;
  /** All that the tutor sees of it: the part that isn't new, or the question that they chose. */
  here?: string;
  /** The several questions that the student brought, of which this conversation does one. Never sent to the app. */
  choices?: Choice[];
  /** For a new conversation: what to ask there. The app makes a button of it. */
  new_chat?: { text: string; has_photo?: boolean; photo?: string };
  /** When it was sent, on a last message that the tutor hasn't answered yet. */
  sent?: string;
  /** On a last message that got no answer, because something went wrong. */
  failed?: true;
}

export interface Reply {
  /** Null when the tutor stays silent, as it does for everything but math. */
  message: Message | null;
  judged?: Verdict;
  /** What was wrong with a drawing that had to be left out. */
  lost?: string;
}

/** Children don't read long messages. */
const GOOD_WORDS = 15;
const MOST_WORDS = 24;

const SCHEMA = {
  type: "object",
  properties: {
    // Only summaries: Anthropic's models refuse to write down how they think.
    understood: {
      type: "string",
      description: "In a few words, the furthest point the student has reached, with all they skipped on the way. " +
        "You never ask about any of it again",
    },
    missing: {
      type: "string",
      description: "In a few words, the next thing between that point and the answer, on the student's own way or else on " +
        "your plan. It is an idea. Routine work before it isn't missing: you do that yourself, in the equations. You ask about this",
    },
    judged: {
      type: "string",
      enum: VERDICTS,
      description: "Whether the student's last message is true for this problem, also when it isn't the step you asked for",
    },
    is_math: {
      type: "boolean",
      description:
        "Whether the student's last message is about a math problem or a math idea, or goes on with one. " +
        "If not, nothing is sent and the rest can stay empty",
    },
    say: {
      type: "string",
      description: `What you say to the student, in ${GOOD_WORDS} words or fewer. It stands above the equations and the ` +
        "drawing. Math in LaTeX between dollar signs, a price as \\$5, **bold** if needed",
    },
    equations: {
      type: "array",
      items: { type: "string" },
      description: "Math to look at, large and under each other, one line each: LaTeX without dollar signs. " +
        "\\underline{\\quad} is a blank for the student. If a sign goes in it, `say` names the choices, such as $<$ or $>$. " +
        "The blank is what `say` asks for, and there is none when it asks why, which or how. Never the answer to your own " +
        "question, and never the idea that is `missing`: if you ask how two things are related, that equation isn't here. " +
        "Empty if there is none",
    },
    drawing: {
      type: "object",
      description: "What you talk about now, to look at: the shape with the part in color, the sticks that don't close, the " +
        "graph, the range on a number line, the bars, the boxes to fill. Most messages have one, and it is new or has " +
        "something new in it. Left out only when the equations show it all",
      properties: {
        starts_from: {
          type: "string",
          enum: ["nothing", "problem", "last"],
          description: "What your lines are added to, with all its names: an empty page, the problem's picture, " +
            "or your last drawing. To take something away, start from nothing",
        },
        ...SKETCH_SCHEMA.properties,
      },
      required: ["starts_from", ...SKETCH_SCHEMA.required],
    },
    page: {
      type: "string",
      description: "Left out, unless a NumBlitz page from the list practices exactly the idea you are teaching. Then its name",
    },
  },
  required: ["understood", "missing", "judged", "is_math", "say"],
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

/** An equation such as 1 + 4 □ 7. Nobody can tell from it that <, > or = goes there. */
export const isComparison = (line: string) =>
  /^\$.*[\w)}]\s*\\underline\s*\{\\q?quad\}\s*[\w(\\].*\$$/.test(line) &&
  !/[=<>]|\\(?:[lg]e?q?|neq?|approx)(?![a-z])|\\underline\s*\{\\q?quad\}\s*\\(?:times|cdot|div|pm|right)/.test(line) &&
  !/\\(?:times|cdot|div|pm)\s*\\underline/.test(line);
const NAMES_SIGNS = /[<>]|\\(?:[lg]t|[lg]eq?)(?![a-z])|\b(?:sign|less|greater)\b/;

/** Say nothing about the problem, for when two tries both gave the answer away and can't be mended. */
export const SAFE_WORDS = {
  right: ["Yes, that’s right. What does it tell you about the question?", "Yes. What is still left to do?"],
  wrong: ["Not quite. Can you check your last step?", "Something doesn’t fit yet. How did you get that?"],
  neither: ["What do you know so far, and what is the question asking for?", "Which part would you like to see again?"],
};
const COLORS = ["red", "blue", "green", "gold", "gray"] as const;
/** From here on, students train for competitions, and arithmetic is no question for them. */
const STRONG = 3;
const MOST_LETTERS = 1500;
const MOST_EQUATIONS = 6;
const WANTS_TO_SEE = /\b(?:show me|draw|drawing|picture|pic|diagram|what does (?:it|that) look like)\b/i;
const countWords = (text: string) => text.replace(/\$[^$]*\$/g, "x").split(/\s+/).filter(Boolean).length;
/** "I won't hand over the answer" only starts an argument. "I can't tell how you got it" is fine. */
const REFUSES = /\bI (?:won[’']t|will not) |\bI (?:can[’']t|cannot) (?:just )?(?:hand|give|share)/i;

/**
 * The app draws neither colors nor bold in a formula, and would show the whole line as code. It has a mark of
 * its own, which the topic pages use for the digits that a step is about.
 */
export const withMarks = (math: string) =>
  math
    .replace(/\\(?:textcolor\s*\{[^{}]*\}|textbf|mathbf|boldsymbol)\s*(?=\{(?:[^{}]|\{[^{}]*\})*\})/g, "\\mark")
    .replace(/\\color\s*\{[^{}]*\}\s*/g, "");

/** Whether a topic was named: "triangle inequality" is enough for the Triangle Inequality Theorem. */
export const namesTopic = (text: string, topic: string) => {
  const words = (x: string): string[] => x.toLowerCase().replace(/[’']s\b/g, "").match(/[a-z]+/g) ?? [];
  const wanted = words(topic.replace(/\(.*?\)/g, "")).filter((x) => !FILLERS.includes(x));
  const heard = words(text);
  return wanted.length > 0 && wanted.every((x) => heard.includes(x));
};
const FILLERS = ["the", "a", "an", "of", "for", "and", "in", "to", "with", "theorem", "formula", "property", "rule", "principle", "method"];

const aboutProblem = (notes: Notes | null) =>
  notes
    ? [
      "YOUR PRIVATE NOTES. The student can't see them.",
      `Problem: ${notes.problem}`,
      `Answer: ${notes.answer}`,
      notes.topic && `It rests on: ${notes.topic}. ${notes.meaning ?? ""}`,
      (notes.level ?? 0) >= STRONG && "This student trains for competitions. Whatever one line of arithmetic or algebra " +
        "gives, you write with its result. You never ask for it, nor for a formula they know, nor for what can be read off.",
      notes.challenge && `What makes it hard, and is worth asking about: ${notes.challenge}`,
      notes.routine && `Routine for a student who brings this, so write it down for them, until they slip on it: ${notes.routine}`,
      notes.plan?.length && `Your plan, unless the student has another way:\n${notes.plan.map((x, i) => `${i + 1}. ${x}`).join("\n")}`,
      // The solver's own solution may go another way, so it is only for checking.
      `${notes.blocks?.length ? "A solution, to check with" : "One way to solve it"}: ${notes.solution}`,
      notes.blocks?.length &&
        `WHAT IT IS BUILT FROM. NumBlitz teaches these, so teach each its way when you get there:\n${aboutBlocks(notes.blocks)}`,
      notes.isSure
        ? "This answer was checked."
        : `You are NOT sure of this answer. ${notes.doubt} Tell the student so when it matters, and never bluff.`,
      notes.tricks.length ? `Pages that surely fit: ${notes.tricks.join(", ")}` : "",
    ].filter(Boolean).join("\n")
    : "The student hasn't brought a problem that you can read yet.";

/** So many messages, of which one in five or so has a drawing, are what the next words can hang on. */
const MOST_SHOWN = 16;

/** Of a long conversation only the start and the end, so that its cost doesn't grow with it. */
export const transcript = (messages: Message[]): string => {
  if (messages.length > MOST_SHOWN + 4) {
    const latest = messages.slice(-MOST_SHOWN);
    const between = messages.slice(1, -MOST_SHOWN);
    const reached = between.findLast((x) => x.insight)?.insight;
    return [
      transcript(messages.slice(0, 1)),
      `(${between.length} messages are left out.${reached ? ` By then the student understood, and still missed: ${reached}` : ""})`,
      transcript(latest),
    ].join("\n\n");
  }
  return messages
    .map(({ who, text, has_photo, figure, page }) =>
      [
        `${who === "student" ? "STUDENT" : "YOU"}: ${text}`,
        has_photo ? "(with a photo)" : "",
        figure ? `(with your drawing: ${figure.about})` : "",
        page ? `(with a link to the page ${page})` : "",
      ].filter(Boolean).join(" ")
    )
    .join("\n\n");
};

export const teach = async (
  model: Model,
  /** Writes the words. A stronger model than the one that solves and checks. */
  teacher: Model,
  instructions: string,
  notes: Notes | null,
  messages: Message[],
  pages: Page[],
  /** Also when it came with an earlier message. */
  photo: Photo | undefined,
  timeLeft: () => number,
  see: See | null = null,
): Promise<Reply> => {
  const list = pages.map(({ name, title }) => `${name}: ${title}`).join("\n");
  const said = messages.filter(({ who }) => who === "student").map((x) => withoutChoices(x.text));
  const asked = withoutChoices(notes?.problem ?? "");
  const known = [asked, ...said].join("\n");
  // Models miss it when the answer comes early, and ask on as if it was wrong.
  const isAnswered = !!notes && !says(asked, notes.answer) &&
    says(said.at(-1) ?? "", notes.answer) && !said.slice(0, -1).some((x) => says(x, notes.answer));
  const isNamed = !!notes?.topic && namesTopic(messages.map((x) => x.text).join("\n"), notes.topic);
  const told = messages.filter(({ who }) => who === "tutor");
  // It can also be the answer to a smaller question, so this is only a hint.
  const isRepeated = !!notes && !isAnswered && !!told.length && isSameAnswer(said.at(-1) ?? "", notes.answer);
  const last = messages.findLast((x) => x.sketch)?.sketch;
  const picture = notes?.picture;
  const text = [
    aboutProblem(notes),
    picture && `THE PROBLEM'S PICTURE, which you can start a drawing from\n${picture.lines.join("\n")}`,
    last && last !== picture && `YOUR LAST DRAWING\n${last.lines.join("\n")}`,
    `THE CONVERSATION SO FAR\n\n${transcript(messages)}`,
    photo && "The photo is the student's, also if it came earlier. If they say that a drawing of yours is wrong, compare the two " +
      "yourself, say so in a few words, and draw it right. Don't ask them where things are.",
    isAnswered && "The student's last message has the final answer from your notes in it, for the first time. " +
      "Begin by saying that it is right, also when it doesn't fit your last question, because they may have worked ahead.",
    isRepeated && "The student's last message is the same as the final answer in your notes. Unless it only answers your " +
      "last question, it is their final answer: say that it is right.",
    notes?.opening && !told.length && `A good first question, unless the student has shown more already: ${notes.opening}`,
    told.length > 0 && !isAnswered && "Before you call the last message wrong, compare it with your earlier questions and with " +
      "every step of your plan. It may answer another one. Then it is right.",
    notes?.topic && !isNamed && told.length > 0 &&
      `Nobody has named the ${notes.topic} yet. Name it now if the student has just seen or said the idea.`,
    told.length > 1 && told.slice(-2).every((x) => !x.figure) &&
      "Your last two messages had no drawing. Draw something now, unless nothing here can be seen.",
  ].filter(Boolean).join("\n\n");
  // Before that, a page's title could say how to do it.
  const mayLink = !notes || isNamed || said.some((x) => says(x, notes.answer));

  /** What the model drew, ready for the app. The problem's picture stands in for one that can't be drawn. */
  const drawingOf = async (value: unknown): Promise<Pick<Message, "figure" | "sketch">> => {
    const added = readSketch(value);
    // The first message shows the problem, so that both look at the same thing.
    const isFirst = !!picture && !messages.some((x) => x.figure);
    if (!added && !isFirst) return {};
    const { starts_from } = (value ?? {}) as Record<string, unknown>;
    const base = starts_from === "problem" ? picture : starts_from === "last" ? last ?? picture : null;
    const wanted = added && { about: added.about, lines: [...new Set([...base?.lines ?? [], ...added.lines])] };
    const made = wanted && await makeDrawable(model, wanted, timeLeft).catch(() => null);
    if (made) return made;
    return picture ? { sketch: picture, figure: draw(picture) } : {};
  };

  /** The tutor sees its drawing before the student does. The problem's picture was looked at when it was made. */
  const looked = async (reply: Reply): Promise<Reply> => {
    const { figure: _, sketch, ...message } = reply.message ?? {} as Message;
    if (!see || !sketch || sketch === picture) return reply;
    const context = [
      notes && `The problem: ${notes.problem}`,
      `The student said: ${said.at(-1) ?? ""}`,
      `The tutor's words above the drawing: ${message.text}`,
    ].filter(Boolean).join("\n");
    // What was compared with the photo before needn't be again. That takes three times as long.
    const isSameFigure = [picture, last].some((x) => x?.lines.every((line) => sketch.lines.includes(line)));
    const { sketch: right, wrong } = await lookAt(teacher, see, sketch, context, isSameFigure ? undefined : photo, timeLeft);
    if (right === sketch) return reply;
    return right
      ? { ...reply, message: { ...message, sketch: right, figure: draw(right) } }
      : { ...reply, message, lost: wrong || "It didn't show what it should." };
  };

  const attempt = async (more = ""): Promise<Reply> => {
    const order = {
      instructions: `${instructions}\n\n${HOW_TO_DRAW}\n\nPAGES ON NUMBLITZ\n${list}`,
      text: text + more,
      photo,
      schema: SCHEMA,
      effort: "low",
      timeoutMs: Math.min(25_000, timeLeft()),
    } as const;
    // One in some hundred calls hangs. The next one usually takes 5 seconds.
    const answer = await teacher(order).catch((error) => {
      if (!(error instanceof ModelError) || error.reason === "refused" || timeLeft() < 10_000) throw error;
      console.warn("asking again", error);
      return teacher({ ...order, timeoutMs: Math.min(30_000, timeLeft()) });
    }) as Record<string, unknown> | null;
    const words = typeof answer?.say === "string" ? answer.say.trim() : "";
    const equations = Array.isArray(answer?.equations)
      ? answer.equations.filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, MOST_EQUATIONS)
      : [];
    // The app shows a line that is only a formula as an equation.
    const say = [words, ...equations.map((x) => `$${x.replace(/(?<!\\)\$/g, "").trim()}$`)].join("\n")
      .replace(/\$[^$]+\$/g, (math) => wholePowers(withMarks(math))).slice(0, MOST_LETTERS);
    const page = mayLink && !messages.some((x) => x.page === answer?.page) &&
      pages.find(({ name }) => name === answer?.page)?.name;
    if (answer?.is_math === false) return { message: null };
    const insight = [answer?.understood, answer?.missing].filter((x) => typeof x === "string" && x).join(" / ");
    return {
      judged: VERDICTS.find((x) => x === answer?.judged),
      message: {
        who: "tutor",
        text: words ? say : "",
        ...await drawingOf(answer?.drawing),
        ...(page && { page }),
        ...(insight && { insight }),
      },
    };
  };
  const isStrong = (notes?.level ?? 0) >= STRONG;
  const wordsOf = ({ text, sketch }: Message) => [text, sketch && labelsIn(sketch)].filter(Boolean).join("\n");
  /** Asked only where a number in the draft is the same as the answer. */
  const isGiven = async ({ message }: Reply) =>
    !!message && !!notes && givesAway(wordsOf(message), notes.answer, known) &&
    await tells(model, notes.problem, notes.answer, transcript(messages), wordsOf(message), Math.min(10_000, timeLeft()));

  const problemWith = async (reply: Reply) => {
    const { message } = reply;
    if (!message) return null;
    const { text } = message;
    if (!text) return "Your last draft was empty.";
    if (text.split("\n").some(isComparison) && !NAMES_SIGNS.test(text))
      return `Your last draft has a blank where a sign goes, and doesn't say so: "${text}" Name the choices, such as $<$ or $>$.`;
    return await isGiven(reply)
      ? `Your last draft had the answer in it, which the student hasn't said yet: "${text}" Ask for something smaller, without that number.`
      : null;
  };
  /** What could be better, but isn't worth a third try. */
  const flawOf = ({ message, judged }: Reply) => {
    const { text = "", figure } = message ?? {};
    const color = COLORS.find((x) => new RegExp(`\\b${x}\\b`, "i").test(text.split("\n")[0]) && !asked.toLowerCase().includes(x));
    if (color && figure && !figure.items.some((x) => x.color === color))
      return `Your last draft speaks of something ${color}, and nothing in its drawing is: "${text}" Draw it in ${color}, or name it otherwise.`;
    const task = isStrong && judged !== "wrong" ? text.split("\n").map(arithmeticIn).find(Boolean) : null;
    // The last step stays theirs.
    if (task && !/\b(?:last|finish|final|answer)\b/i.test(text))
      return `Your last draft asks this student for plain arithmetic, ${task}: "${text}" Write its result, unless that is the ` +
        "final answer, and ask for the next idea.";
    return null;
  };

  const withRightLink = async (reply: Reply): Promise<Reply> => {
    const page = pages.find(({ name }) => name === reply.message?.page);
    if (!reply.message || !page || notes?.tricks.includes(page.name)) return reply;
    const topic = notes?.problem ?? transcript(messages);
    if (await fits(model, page, topic, Math.min(10_000, timeLeft()))) return reply;
    const { page: _, ...message } = reply.message;
    return { ...reply, message };
  };

  // At the same time, so that nobody waits for it.
  const isChecked = !!notes && told.length > 0 && !isAnswered && hasClaim(said.at(-1) ?? "");
  const [first, other] = await Promise.all([
    attempt().then(looked),
    isChecked ? check(model, aboutProblem(notes), transcript(messages), said.at(-1)!, Math.min(20_000, timeLeft())) : null,
  ]);
  if (!first.message) return first;
  const misjudged = other && other.verdict !== "neither" && first.judged !== other.verdict;
  const flaw = await problemWith(first) ??
    (misjudged
      ? `Someone who checked the student's last message says that it is ${other.verdict}: ${other.why} Your last ` +
        `draft took it for ${first.judged ?? "something else"}: "${first.message.text}" Look again. If they are right, go on from ` +
        "what the student said" + (other.verdict === "right" ? ", on their way." : ", and let them find the mistake.")
      : null) ??
    (first.lost
      ? `Your last draft had a drawing that came out wrong, so it was left out: ${first.lost} The words were: ` +
        `"${first.message.text}" Write it so that it needs no drawing, or draw something simpler.`
      : null) ??
    (REFUSES.test(first.message?.text ?? "")
      ? `Don't say what you won't do. Only ask your question. Your last draft was: "${first.message?.text}"`
      : countWords(first.message?.text ?? "") > MOST_WORDS
      ? `Your last draft was far too long for a child: "${first.message?.text}" Keep one idea and one question, in ` +
        `${GOOD_WORDS} words or fewer. Let equations or the drawing say the rest.`
      : first.message && !first.message.figure && WANTS_TO_SEE.test(said.at(-1) ?? "")
      ? `The student asked to see it, and your last draft had no drawing: "${first.message.text}" Draw what you talk about.`
      : null) ??
    flawOf(first);
  if (!flaw) return withRightLink(first);
  const second = await looked(await attempt(`\n\nWRITE IT AGAIN. ${flaw}`));
  if (!await problemWith(second)) return withRightLink(second);
  // The words are often fine, and only an equation or the drawing says too much.
  for (const { message } of [second, first]) {
    const text = message?.text && notes && withBlanks(message.text, notes.answer);
    if (text) return { message: { who: "tutor", text, ...(message?.insight && { insight: message.insight }) } };
  }
  const safe = SAFE_WORDS[other?.verdict ?? first.judged ?? "neither"];
  return { message: { who: "tutor", text: safe.find((x) => told.at(-1)?.text !== x)! } };
};
