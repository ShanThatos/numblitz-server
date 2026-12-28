// Asks the model for drawings, and has it correct those that can't be drawn.

import { draw, type Figure, HOW_TO_DRAW, readSketch, type Sketch, SKETCH_SCHEMA } from "./drawing.ts";
import type { Model, Photo } from "./model.ts";

const MOST_TRIES = 3;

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
    if (!failure) return sketch;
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
