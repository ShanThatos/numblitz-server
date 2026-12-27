// The tutor's sketches: a few plain shapes, which `Sketch.tsx` in numblitz-app draws.

export const KINDS = ["line", "polygon", "circle", "dot", "text"] as const;
export const LOOKS = ["plain", "dashed", "filled", "strong"] as const;

export interface Shape {
  kind: (typeof KINDS)[number];
  look: (typeof LOOKS)[number];
  /** x and y in turn. A circle, a dot and a text have one point. */
  points: number[];
  /** Of a circle. */
  radius?: number;
  text?: string;
}

export interface Drawing {
  width: number;
  height: number;
  /** What it shows, in words, for screen readers. */
  about: string;
  shapes: Shape[];
}

export const DRAWING_SCHEMA = {
  type: "object",
  description: "Only when a sketch helps more than words. x goes right, y goes down.",
  properties: {
    width: { type: "number", description: "At most 100" },
    height: { type: "number", description: "At most 100" },
    about: { type: "string", description: "What it shows, in one sentence, for a blind student" },
    shapes: {
      type: "array",
      maxItems: 60,
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: KINDS },
          look: { type: "string", enum: LOOKS },
          points: { type: "array", items: { type: "number" }, description: "x1, y1, x2, y2, ..." },
          radius: { type: "number" },
          text: { type: "string", description: "Plain text, centered on its point" },
        },
        required: ["kind", "look", "points"],
      },
    },
  },
  required: ["width", "height", "about", "shapes"],
};

const MOST = 100;
/** Labels may stand a little outside. */
const EDGE = 12;
const LEAST_POINTS = { line: 2, polygon: 3, circle: 1, dot: 1, text: 1 };

const isSize = (x: unknown): x is number => typeof x === "number" && x >= 1 && x <= MOST;

/** Null when any part of it can't be drawn, because half a sketch would mislead. */
export const readDrawing = (value: unknown): Drawing | null => {
  if (typeof value !== "object" || value === null) return null;
  const { width, height, about, shapes } = value as Record<string, unknown>;
  if (!isSize(width) || !isSize(height) || !Array.isArray(shapes)) return null;
  if (!shapes.length || shapes.length > 60) return null;
  const read: Shape[] = [];
  for (const shape of shapes) {
    const { kind, look, points, radius, text } = (shape ?? {}) as Record<string, unknown>;
    if (!KINDS.includes(kind as Shape["kind"]) || !Array.isArray(points)) return null;
    const isInside = points.every((x, i) =>
      typeof x === "number" && x >= -EDGE && x <= (i % 2 ? height : width) + EDGE);
    const count = points.length / 2;
    if (!isInside || !Number.isInteger(count) || count > 60) return null;
    if (count < LEAST_POINTS[kind as Shape["kind"]]) return null;
    if (kind === "circle" && !isSize(radius)) return null;
    if (kind === "text" && (typeof text !== "string" || !text || text.length > 40)) return null;
    read.push({
      kind: kind as Shape["kind"],
      look: LOOKS.includes(look as Shape["look"]) ? look as Shape["look"] : "plain",
      points,
      ...(kind === "circle" && { radius: radius as number }),
      ...(kind === "text" && { text: text as string }),
    });
  }
  return { width, height, about: typeof about === "string" ? about.slice(0, 300) : "", shapes: read };
};
