// The tutor: one conversation of one model, from the first message to the last (the owner's wish, December
// 28, 2026: "sometimes less is more"). It keeps all that was said, the student's photos, what it worked out
// and its own drawings as they look. For what it can't know it has three tools: our topic pages, our solution
// engine, and a pen. How it teaches is private: those instructions are in the database, never in this repo.
//
// The conversation only ever grows. Changing what was said before would make the model refuse it, because its
// own thoughts belong to exactly those words, and it would cost much more.

import type Anthropic from "npm:@anthropic-ai/sdk@1.25.0";
import { givesAway, withoutChoices, withoutStepNumbers } from "./answer.ts";
import { type Claude, imageOf, jsonIn } from "./anthropic.ts";
import { draw, type Figure, HOW_TO_DRAW, labelsIn, overlapsIn, readSketch, type Sketch, SKETCH_SCHEMA, wholePowers } from "./drawing.ts";
import { askEngine, type Library, listOf } from "./library.ts";
import { ModelError, type Photo } from "./model.ts";
import type { See } from "./see.ts";

export type Talk = Anthropic.MessageParam[];

/** What the app shows, and what is saved for it. */
export interface Message {
  who: "student" | "tutor";
  text: string;
  has_photo?: boolean;
  /** Its id. The oldest photos were not kept. */
  photo?: string;
  figure?: Figure;
  /** The name of a trick whose page is linked. */
  page?: string;
  /** For a new conversation: what to ask there. The app makes a button of it. */
  new_chat?: { text: string; has_photo?: boolean; photo?: string };
  /** When it was sent, on a last message that the tutor hasn't answered yet. */
  sent?: string;
  /** On a last message that got no answer, because something went wrong. */
  failed?: true;
}

/** Messages that the model doesn't know, in words. */
export const transcript = (messages: Message[]) =>
  messages.map(({ who, text, has_photo, figure, page }) =>
    [
      `${who === "student" ? "STUDENT" : "YOU"}: ${text}`,
      has_photo && "(with a photo)",
      figure && `(with your drawing: ${figure.about})`,
      page && `(with a link to the page ${page})`,
    ].filter(Boolean).join(" ")
  ).join("\n\n");

export interface Said {
  /** Empty when the tutor stays silent, as it does for everything but math. */
  text: string;
  figure?: Figure;
  /** The name of a page to link. */
  page?: string;
  /** What belongs in a conversation of its own, as the student would ask it there. */
  elsewhere?: { text: string; has_photo: boolean };
  /** What the student asked for, for the list of conversations. Empty if that isn't clear yet. */
  title: string;
  /** The tutor's new note about the student, if it changed. */
  note?: string;
}

interface Picture extends Sketch {
  figure: Figure;
}

/** Each is one request to the model. Usually it takes two or three. */
const MOST_STEPS = 10;
const MOST_LETTERS = 1500;
const MOST_EQUATIONS = 6;

const TOOLS: Anthropic.Tool[] = [
  {
    name: "worked_steps",
    description: "NumBlitz's own way to do a calculation, with these numbers, from its solution engine, and the page that teaches " +
      "it. Checked, so it also confirms your result. Ask it for every calculation or standard question that a student " +
      "wouldn't know by heart, whether it is the whole problem or a step in the middle: multiplying, squares, remainders, " +
      "percents, sums, bases, areas and so on. It answers that it knows none if we have no trick for it.",
    input_schema: {
      type: "object",
      properties: {
        problem: { type: "string", description: 'The way a child types it, such as "48 x 52", "15% of 80" or "sum of the first 20 odd numbers"' },
        answer: { type: "string", description: "Your own result, only the value" },
      },
      required: ["problem", "answer"],
      additionalProperties: false,
    },
  },
  {
    name: "read_page",
    description: "What a page of NumBlitz teaches, in its own words. Read one before you teach its topic, so that you teach it the same way.",
    input_schema: {
      type: "object",
      properties: { name: { type: "string", description: "Its name from the list" } },
      required: ["name"],
      additionalProperties: false,
    },
  },
  {
    name: "draw",
    description: "Draws, and shows you the picture exactly as the student would see it. Nothing is sent yet: the last picture goes " +
      "along with your reply if you set show_drawing. Look at it as a student would, and beside their photo if it copies one. " +
      "If something is wrong, misplaced or hard to read, draw it again.",
    input_schema: {
      type: "object",
      properties: {
        adds_to_last: { type: "boolean", description: "Whether your lines are added to your last drawing, with all its names. Otherwise to an empty page" },
        ...SKETCH_SCHEMA.properties,
      },
      required: ["adds_to_last", ...SKETCH_SCHEMA.required],
      additionalProperties: false,
    },
  },
];

const REPLY = {
  type: "object",
  properties: {
    answer: {
      type: "string",
      description: "Private, never shown: the final answer of this chat's problem as you worked it out, only the value. Empty if there is none",
    },
    show_drawing: { type: "boolean", description: "Whether your last drawing goes along. Decide it before you write: without it the student sees no new picture" },
    say: {
      type: "string",
      description: "What you say to the student, in whole sentences. It stands above the equations and the drawing. Speak of a picture, or of a color in it, only " +
        "if it goes along now or went along before. Math in LaTeX " +
        "between dollar signs, a price as \\$5, **bold** if needed. Empty to say nothing at all",
    },
    equations: {
      type: "array",
      items: { type: "string" },
      description: "Math to look at, large and under each other, one line each: LaTeX without dollar signs, \\mark{…} around the digits " +
        "that matter, \\underline{\\quad} for a blank that `say` asks for. Empty if there is none",
    },
    page: { type: "string", description: "The name of a NumBlitz page to link, or empty" },
    new_chat: {
      type: "string",
      description: "Only when they ask for something that isn't this chat's request: that, as they would write it in an empty chat, understandable " +
        "without this one, with no hint and no answer. The student gets a button for it. Otherwise empty",
    },
    new_chat_has_photo: { type: "boolean", description: "Whether that needs their last photo" },
    title: {
      type: "string",
      description: "The chat's name in a list of many: what the student asked for, with the numbers that tell it from others, such as " +
        "\"Arrange the letters of OCTOPUS\" or \"15% of 80\". At most 28 characters, plain text with signs such as ², √ and ×, never the " +
        "answer. The same each time, unless the request got clearer. \"Several questions\" until they chose one. Empty if it isn't about math yet",
    },
  },
  required: ["answer", "show_drawing", "say", "equations", "page", "new_chat", "new_chat_has_photo", "title"],
  additionalProperties: false,
};

/** Of the tutor's note about a student. The database allows this many too. */
const MOST_NOTE = 600;

/** Not when the note couldn't be read, or it would be replaced unseen. */
const REPLY_WITH_NOTE = {
  ...REPLY,
  properties: {
    ...REPLY.properties,
    note: {
      type: "string",
      description: "Private: your new note about this student for later chats, which replaces the old one. Empty to leave it as it is, as after most " +
        "messages. Write it when this chat showed something that would change how you teach another problem: which topics they know well, " +
        "which idea trips them up and how, and what helps them learn, such as drawings or more explanation. Only what they showed " +
        "themselves: one slip is no weakness, and what you showed them isn't known yet. Say how sure you are. Keep what still holds in the old " +
        "note, and correct or drop what doesn't. At most 80 words, short and plain, because the student may read it. Never this problem or its " +
        "answer, and nothing about the person: no name, age, school, family, health, feelings or character, also if they tell you",
    },
  },
  required: [...REPLY.required, "note"],
};

/** Begins the part of a message that has the note. */
const NOTE = "[YOUR NOTE ABOUT THIS STUDENT]";

/** A note that got too long ends after a whole sentence. */
export const fitNote = (note: string) => {
  if (note.length <= MOST_NOTE) return note;
  const start = note.slice(0, MOST_NOTE);
  return start.slice(0, start.search(/[.;][^.;]*$/) + 1) || start;
};

/** The app has a mark of its own for digits, and would show other colors and bold in a formula as code. */
export const withMarks = (math: string) =>
  math
    .replace(/\\(?:textcolor\s*\{[^{}]*\}|textbf|mathbf|boldsymbol)\s*\{((?:[^{}]|\{[^{}]*\})*\\mark(?:[^{}]|\{[^{}]*\})*)\}/g, "$1")
    .replace(/\\(?:textcolor\s*\{[^{}]*\}|textbf|mathbf|boldsymbol)\s*(?=\{(?:[^{}]|\{[^{}]*\})*\})/g, "\\mark")
    .replace(/\\color\s*\{[^{}]*\}\s*/g, "");

const textOf = ({ content }: Anthropic.MessageParam) =>
  typeof content === "string" ? content : content.map((x) => x.type === "text" && !x.text.startsWith(NOTE) ? x.text : "").join("\n");

/** One line of the list of past chats on a small phone. */
const MOST_TITLE = 32;

/** For a name that the model made too long, or words of the student that stand in for one. */
export const shorten = (title: string) => {
  const line = title.replace(/\s+/g, " ").trim();
  if (line.length <= MOST_TITLE) return line;
  const start = line.slice(0, MOST_TITLE);
  const end = start.lastIndexOf(" ");
  // One long word is cut anywhere.
  return `${start.slice(0, end > MOST_TITLE / 2 ? end : MOST_TITLE - 1).replace(/[\s,;:.(–-]+$/, "")}…`;
};

/** What the program writes into the conversation begins like this. */
const UNSENT = "[NOT SENT]";

/** The tutor's answer to the last message of `talk`, and the conversation with it. */
export const converse = async (
  { claude, instructions, library, see, timeLeft }: {
    claude: Claude;
    instructions: string;
    library: Library;
    see: See;
    timeLeft: () => number;
  },
  before: Talk,
  text: string,
  photo?: Photo,
  /** The note about the student, where this conversation doesn't know it yet. Undefined when it couldn't be read. */
  note?: { text: string; isKnown: boolean },
): Promise<{ talk: Talk; said: Said }> => {
  const talk: Talk = [
    ...before,
    {
      role: "user",
      content: [
        // In the conversation and not in the instructions, which are the same for everyone and stay in the cache.
        ...(note && !note.isKnown
          ? [{
            type: "text" as const,
            text: `${NOTE}\n${note.text || "(empty)"}\n\nIt comes from your other chats with them, and takes the place of any earlier one. It is only a hint: ` +
              "what they show in this chat counts more, and it is no reason to skip a step that they haven't shown you here. Don't mention it.",
          }]
          : []),
        ...(photo ? [imageOf(photo)] : []),
        { type: "text", text: text || "(only the photo)" },
      ],
    },
  ];
  let picture = lastPicture(before);
  let isNew = false;

  const run = async ({ name, input, id }: Anthropic.ToolUseBlock): Promise<Anthropic.ToolResultBlockParam> => {
    const given = input as Record<string, unknown>;
    const word = (x: string) => typeof given[x] === "string" ? given[x] as string : "";
    const result = (content: Anthropic.ToolResultBlockParam["content"], is_error = false) =>
      ({ type: "tool_result", tool_use_id: id, content, ...(is_error && { is_error }) }) as const;
    if (name === "worked_steps") {
      const found = await askEngine(library, word("problem"), word("answer"));
      return result(found
        ? `${found.title} (page ${found.page})\n${found.steps}`
        : "It knows no trick for this, or your result is wrong. Check it yourself.");
    }
    if (name === "read_page") {
      const isKnown = library.pages.some((x) => x.name === word("name"));
      const lesson = isKnown ? await library.lesson(word("name")).catch(() => null) : null;
      return result(lesson ?? "There is no such page.", !lesson);
    }
    const sketch = readSketch(given);
    if (!sketch) return result("The drawing has no lines.", true);
    const lines = [...new Set([...(given.adds_to_last ? picture?.lines ?? [] : []), ...sketch.lines])];
    try {
      const figure = draw({ about: sketch.about, lines });
      const image = imageOf(await see(figure));
      picture = { about: sketch.about, lines, figure };
      isNew = true;
      // Three circles that almost share a middle look to the model as if they did.
      const overlaps = overlapsIn(figure);
      return result([image, ...(overlaps ? [{ type: "text" as const, text: `Measured: ${overlaps}.` }] : [])]);
    } catch (error) {
      return result(`It can't be drawn. ${(error as Error).message}`, true);
    }
  };

  const once = () =>
    claude({
      system: [{
        type: "text",
        text: `${instructions}\n\n${HOW_TO_DRAW}\n\nPAGES ON NUMBLITZ\n${listOf(library.pages)}`,
        cache_control: { type: "ephemeral" },
      }],
      // It reads all that was said again each time, for a twentieth of the price.
      cache_control: { type: "ephemeral" },
      tools: TOOLS,
      messages: talk,
      output_config: { effort: "low", format: { type: "json_schema", schema: note ? REPLY_WITH_NOTE : REPLY } },
    }, Math.min(60_000, timeLeft()));
  const ask = () =>
    once().catch((error) => {
      if (error instanceof ModelError && error.reason === "refused" || timeLeft() < 10_000) throw error;
      console.warn("asking again", error);
      return once();
    });

  let isWarned = false;
  let isAskedToDraw = false;
  for (let i = 0; i < MOST_STEPS; i++) {
    const answer = await ask();
    talk.push({ role: "assistant", content: answer.content });
    const calls = answer.content.filter((x) => x.type === "tool_use");
    if (calls.length) {
      // One after the other, because a drawing can add to the one before.
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const call of calls) results.push(await run(call));
      talk.push({ role: "user", content: results });
      continue;
    }
    const given = jsonIn(answer);
    const word = (x: string) => typeof given[x] === "string" ? (given[x] as string).trim() : "";
    // Its words would point at a picture that isn't there, as in 3 of 87 replies of a test.
    if (given.show_drawing === true && !isNew && !isAskedToDraw) {
      isAskedToDraw = true;
      console.log("the draft has no drawing");
      talk.push({
        role: "user",
        content: `${UNSENT} You set show_drawing, but you have drawn nothing since your last message, so the student would see no picture. Draw it ` +
          "with draw and send your reply again. If it needs none, send it without show_drawing and without words about a picture.",
      });
      continue;
    }
    const equations = (Array.isArray(given.equations) ? given.equations as unknown[] : [])
      .filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, MOST_EQUATIONS);
    const shows = given.show_drawing === true && isNew ? picture as Picture | null : null;
    const said: Said = {
      // The app shows a line that is only a formula as an equation.
      text: [word("say"), ...equations.map((x) => `$${x.replace(/(?<!\\)\$/g, "").trim()}$`)].filter(Boolean).join("\n")
        .replace(/\$[^$]+\$/g, (math) => wholePowers(withMarks(math))).slice(0, MOST_LETTERS),
      ...(shows && { figure: shows.figure }),
      ...(library.pages.some((x) => x.name === given.page) && { page: word("page") }),
      ...(word("new_chat") && { elsewhere: { text: word("new_chat"), has_photo: given.new_chat_has_photo === true } }),
      title: word("title"),
      ...(note && word("note") && { note: fitNote(word("note")) }),
    };
    // The student says the answer first. The model looks once more, because the same number can stand for something else.
    const known = talk.filter((x) => x.role === "user").map(textOf).filter((x) => !x.startsWith(UNSENT)).map(withoutChoices).join("\n");
    const shown = [withoutStepNumbers(said.text), shows && labelsIn(shows)].filter(Boolean).join("\n");
    if (!isWarned && word("answer") && givesAway(shown, word("answer"), known)) {
      isWarned = true;
      console.log("the draft has the answer in it");
      talk.push({
        role: "user",
        content: `${UNSENT} Your reply has the final answer in it, ${word("answer")}, and the student hasn't said it. If it stands there for ` +
          "something else, send the same reply again. Otherwise ask for something smaller, without that number.",
      });
      continue;
    }
    return { talk, said };
  }
  throw new ModelError("failed", "the model never came to an answer");
};

/** Of an earlier message, so that the next one can add to it. */
const lastPicture = (talk: Talk): Picture | null => {
  const calls = talk.flatMap(({ role, content }) =>
    role === "assistant" && typeof content !== "string" ? content.filter((x) => x.type === "tool_use" && x.name === "draw") : []
  ) as Anthropic.ToolUseBlockParam[];
  let last: Picture | null = null;
  for (const { input } of calls) {
    const sketch = readSketch(input);
    if (!sketch) continue;
    const lines: string[] = [...new Set([...((input as { adds_to_last?: boolean }).adds_to_last ? last?.lines ?? [] : []), ...sketch.lines])];
    try {
      last = { about: sketch.about, lines, figure: draw({ about: sketch.about, lines }) };
    } catch {
      // It was never shown.
    }
  }
  return last;
};

// How a conversation is saved: beside the messages that the app shows, with the tutor's thoughts, tools and
// drawings. A student's photo isn't copied into it, because photos are deleted after 30 days.

export interface Kept {
  /** How many of the messages it knows. Those after them got no answer, or one from a version before this. */
  knows: number;
  talk: Talk;
  /** The note about the student as this conversation knows it. */
  note?: string;
}

/** Stands for a photo in a kept conversation. */
interface PhotoMark {
  type: "photo";
  /** Empty for one without a copy. */
  id: string;
}

export const keep = (talk: Talk, knows: number, photos: Map<string, string>, note?: string): Kept => ({
  knows,
  ...(note !== undefined && { note }),
  talk: talk.map((x) => ({
    ...x,
    content: typeof x.content === "string" ? x.content : x.content.map((part) => {
      const id = part.type === "image" && part.source.type === "base64" && photos.get(part.source.data);
      return typeof id === "string" ? { type: "photo", id } satisfies PhotoMark : part;
    }),
  })) as Talk,
});

/** The conversation as the model knew it. `find` gives a kept photo, or null once it is deleted. */
export const recall = async ({ talk }: Kept, find: (id: string) => Promise<Photo | null>) =>
  await Promise.all(talk.map(async (x) => ({
    ...x,
    content: typeof x.content === "string" ? x.content : await Promise.all(x.content.map(async (part) => {
      const mark = part as unknown as PhotoMark;
      if (mark.type !== "photo") return part;
      const photo = await find(mark.id);
      return photo ? imageOf(photo) : { type: "text" as const, text: "(This photo wasn't kept.)" };
    })),
  }))) as Talk;
