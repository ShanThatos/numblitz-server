// The tutor: one conversation of one model, from the first message to the last (the owner's wish, December
// 28, 2026: "sometimes less is more"). It keeps all that was said, the student's photos, what it worked out
// and its own drawings as they look. For what it can't know it has three tools: our topic pages, our solution
// engine, and a pen. How it teaches is private: those instructions are in the database, never in this repo.
//
// The conversation only ever grows. Changing what was said before would make the model refuse it, because its
// own thoughts belong to exactly those words, and it would cost much more.

import type Anthropic from "npm:@anthropic-ai/sdk@1.25.0";
import { givesAway, withoutChoices } from "./answer.ts";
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
  /** The id of its small copy. Older photos have none. */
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
    say: {
      type: "string",
      description: "What you say to the student, in 15 words or fewer. It stands above the equations and the drawing. Math in LaTeX " +
        "between dollar signs, a price as \\$5, **bold** if needed. Empty to say nothing at all",
    },
    equations: {
      type: "array",
      items: { type: "string" },
      description: "Math to look at, large and under each other, one line each: LaTeX without dollar signs, \\mark{…} around the digits " +
        "that matter, \\underline{\\quad} for a blank that `say` asks for. Empty if there is none",
    },
    show_drawing: { type: "boolean", description: "Whether your last drawing goes along" },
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
  required: ["answer", "say", "equations", "show_drawing", "page", "new_chat", "new_chat_has_photo", "title"],
  additionalProperties: false,
};

/** The app has a mark of its own for digits, and would show other colors and bold in a formula as code. */
export const withMarks = (math: string) =>
  math
    .replace(/\\(?:textcolor\s*\{[^{}]*\}|textbf|mathbf|boldsymbol)\s*\{((?:[^{}]|\{[^{}]*\})*\\mark(?:[^{}]|\{[^{}]*\})*)\}/g, "$1")
    .replace(/\\(?:textcolor\s*\{[^{}]*\}|textbf|mathbf|boldsymbol)\s*(?=\{(?:[^{}]|\{[^{}]*\})*\})/g, "\\mark")
    .replace(/\\color\s*\{[^{}]*\}\s*/g, "");

const textOf = ({ content }: Anthropic.MessageParam) =>
  typeof content === "string" ? content : content.map((x) => x.type === "text" ? x.text : "").join("\n");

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
): Promise<{ talk: Talk; said: Said }> => {
  const talk: Talk = [
    ...before,
    { role: "user", content: [...(photo ? [imageOf(photo)] : []), { type: "text", text: text || "(only the photo)" }] },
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
      output_config: { effort: "low", format: { type: "json_schema", schema: REPLY } },
    }, Math.min(60_000, timeLeft()));
  const ask = () =>
    once().catch((error) => {
      if (error instanceof ModelError && error.reason === "refused" || timeLeft() < 10_000) throw error;
      console.warn("asking again", error);
      return once();
    });

  let isWarned = false;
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
    };
    // The student says the answer first. The model looks once more, because the same number can stand for something else.
    const known = talk.filter((x) => x.role === "user").map(textOf).filter((x) => !x.startsWith(UNSENT)).map(withoutChoices).join("\n");
    const shown = [said.text, shows && labelsIn(shows)].filter(Boolean).join("\n");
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
}

/** Stands for a photo in a kept conversation. */
interface PhotoMark {
  type: "photo";
  /** Empty for one without a copy. */
  id: string;
}

export const keep = (talk: Talk, knows: number, photos: Map<string, string>): Kept => ({
  knows,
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
