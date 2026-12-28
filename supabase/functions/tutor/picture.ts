// Asks the model for drawings, and has it correct those that can't be drawn.

import { draw, type Figure, HOW_TO_DRAW, overlapsIn, readSketch, type Sketch, SKETCH_SCHEMA } from "./drawing.ts";
import type { Model, Photo } from "./model.ts";
import type { See } from "./see.ts";

const MOST_TRIES = 3;
/** After so many looks a drawing that is still wrong isn't sent. */
const MOST_LOOKS = 2;

const INSTRUCTIONS = `You draw the picture that belongs to a math problem, for a student in grades 3 to 8.

- The last problem that the student brought is the one that counts, also if a photo shows others. If it has a figure for it, redraw
  all of it: every line, shading and label, in the same position, and in the same color if a line has one.
- Otherwise draw what the words say, true to scale, so that a student sees at once what is going on.
- Label only what the problem gives. Never label or shade what must be found out first, such as an extra
  line, a length or the answer. The student should discover that.
- Set has_picture to true for every shape, solid, graph, clock, map, path or arrangement, and for stories
  with parts of a whole or distances, where bars or a line help. Set it to false, without lines, for plain
  arithmetic, equations, number puzzles and everything else that a picture wouldn't make clearer.

${HOW_TO_DRAW}`;

const SCHEMA = {
  type: "object",
  properties: { has_picture: { type: "boolean" }, ...SKETCH_SCHEMA.properties },
  required: ["has_picture"],
};

/** The words for the next try, or null if it can be drawn. */
const failureOf = (sketch: Sketch) => {
  try {
    draw(sketch);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
};

const again = (sketch: Sketch, failure: string) =>
  `\n\nYour last drawing can't be shown. ${failure}\nThis was it:\n${sketch.lines.join("\n")}\n\nWrite all of its lines again, corrected.`;

/** The picture of a new problem. Null when it needs none, or none can be made. */
export const drawProblem = async (
  model: Model,
  text: string,
  photo: Photo | undefined,
  timeLeft: () => number,
  see: See | null = null,
): Promise<Sketch | null> => {
  let more = "";
  for (let i = 0; i < MOST_TRIES; i++) {
    const answer = await model({
      instructions: INSTRUCTIONS,
      text: text + more,
      photo,
      schema: SCHEMA,
      effort: "medium",
      timeoutMs: Math.min(45_000, timeLeft()),
    }) as { has_picture?: unknown } | null;
    const sketch = answer?.has_picture === true ? readSketch(answer) : null;
    if (!sketch) return null;
    const failure = failureOf(sketch);
    if (!failure) return see ? (await lookAt(model, see, sketch, text, photo, timeLeft)).sketch : sketch;
    more = again(sketch, failure);
  }
  return null;
};

/** The same drawing without its mistakes, or null. */
export const makeDrawable = async (
  model: Model,
  sketch: Sketch,
  timeLeft: () => number,
): Promise<{ sketch: Sketch; figure: Figure } | null> => {
  for (let i = 0; i < MOST_TRIES; i++) {
    const failure = failureOf(sketch);
    if (!failure) return { sketch, figure: draw(sketch) };
    if (i === MOST_TRIES - 1) break;
    const next = readSketch(
      await model({
        instructions: `You correct drawings for math problems. Change only what is wrong.\n\n${HOW_TO_DRAW}`,
        text: `It should show: ${sketch.about}${again(sketch, failure)}`,
        schema: SKETCH_SCHEMA,
        effort: "low",
        timeoutMs: Math.min(12_000, timeLeft()),
      }),
    );
    if (!next) break;
    sketch = next;
  }
  return null;
};

const LOOK = `You are the last one to look at a drawing before a student in grades 3 to 8 sees it. A tutor wrote it in lines,
without seeing the result. THE DRAWING is exactly what the student will see. Judge that picture, not what its lines
were meant to do.

It is wrong when a student would learn something false from it, or couldn't see what it is for:
- A part that must be there is missing, or too small to see or to write in. Three overlapping sets need an area in the
  middle that all three share, and one for each two.
- Something is in the wrong place: a dot in another area, on another corner, line or joint, a label at the wrong thing, a
  line that should touch, cross or be parallel and doesn't.
- Wrong counts, numbers, shading, or lengths and angles that contradict their labels.
- It contradicts the words that go with it, or the math of the problem.
- Words cover each other, or a line makes them unreadable.
- With a photo of the problem's figure: compare the two piece by piece. Count the rows, columns and parts. For each dot and
  corner, look at what is directly above, below, left and right of it in the photo, and then in the drawing. Rows that
  are shifted the other way, or a corner half a unit off, make it wrong. Colors, sizes, letters that the tutor
  added and parts it left out on purpose don't, nor do more rows or columns of the same pattern at the edges.

Matters of taste aren't wrong. A drawing may show only a part, or an example, and leave open what the student has to
find. Never add that. Most drawings are right.

${HOW_TO_DRAW}`;

const LOOK_SCHEMA = {
  type: "object",
  properties: {
    seen: {
      type: "string",
      description: "What the picture shows at the places that matter, in a few words each: which areas there are, what each dot and " +
        "corner sits on, and with a photo, the same for the photo",
    },
    is_right: { type: "boolean" },
    wrong: { type: "string", description: "What is wrong and what would be right, in one or two sentences. Empty if nothing is" },
    lines: {
      type: "array",
      items: { type: "string" },
      description: "Only if it is wrong: all lines of the whole drawing, corrected. Change nothing else, and add no new numbers or words",
    },
    about: { type: "string", description: "Only if it is wrong: what the corrected lines draw, in one sentence, for a blind student" },
  },
  required: ["seen", "is_right", "wrong", "lines", "about"],
};

export interface Looked {
  /** Null if it couldn't be made right. */
  sketch: Sketch | null;
  /** What was wrong at last. */
  wrong: string;
}

/**
 * Has the model look at the finished picture, as the student will see it, and correct what is wrong. Lines that
 * read well can still draw circles that miss each other, or dots on the wrong corners of a photo's figure.
 */
export const lookAt = async (
  model: Model,
  see: See,
  sketch: Sketch,
  /** The problem, and the words that go with the drawing. */
  context: string,
  photo: Photo | undefined,
  timeLeft: () => number,
): Promise<Looked> => {
  let wrong = "";
  for (let i = 0; i < MOST_LOOKS; i++) {
    let answer: Record<string, unknown> | null;
    try {
      const figure = draw(sketch);
      const measured = overlapsIn(figure);
      answer = await model({
        instructions: LOOK,
        text: `${context}\n\nThe drawing should show: ${sketch.about}\n\nITS LINES\n${sketch.lines.join("\n")}` +
          (measured ? `\n\nMEASURED, so this is surely true: ${measured}` : "") +
          (wrong && `\n\nThis was corrected just now, because of: ${wrong}\nLook whether it is right now.`),
        photo,
        drawing: await see(figure),
        schema: LOOK_SCHEMA,
        effort: "low",
        timeoutMs: Math.min(20_000, timeLeft()),
      }) as Record<string, unknown> | null;
    } catch (error) {
      // A first look that fails says nothing about the drawing. A known mistake isn't sent.
      console.error("a drawing wasn't looked at", error);
      return { sketch: wrong ? null : sketch, wrong };
    }
    if (answer?.is_right !== false) return { sketch, wrong: "" };
    wrong = typeof answer.wrong === "string" ? answer.wrong : "";
    console.log("a drawing was wrong");
    const next = readSketch(answer);
    const fixed = next && await makeDrawable(model, next, timeLeft).catch(() => null);
    if (!fixed) break;
    sketch = fixed.sketch;
  }
  return { sketch: null, wrong };
};
