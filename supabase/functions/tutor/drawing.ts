// The tutor's drawings. The model describes one in lines, and we work out where everything is, because
// models are bad at adding up coordinates. The lines are those of `@draw` (see problems/figure.ts),
// with names for points and lengths, a few functions from geometry, and colors:
//
//   hex = regular((0, 0), 1, 6, 0)
//   squares = [square(hex[i], hex[(i + 1) % 6]) for i in range(6)]
//   blue shaded overlap(squares)
//   outline hex
//   red outline squares[0]
//
// The app draws them with lib/figure, like the drawings of test questions.

import { compileDraw, type Figure as PlainFigure, type Item as PlainItem } from "../problems/figure.ts";
import { compileExpression, GLOBALS, isList, iterate, newVars, type Scope, Tuple, type Value } from "../problems/language.ts";
import { Num } from "../problems/number.ts";

export const COLORS = ["red", "blue", "green", "gold", "gray"] as const;
export type Color = (typeof COLORS)[number];
export type Item = PlainItem & { color?: Color };

export interface Figure extends PlainFigure {
  items: Item[];
}

/** What the model writes. */
export interface Sketch {
  about: string;
  lines: string[];
}

/** Says what is wrong in words that the model can use for its next try. */
export class DrawingError extends Error {}

const MOST_LINES = 80;
const MOST_LETTERS = 40;
/** In letters. The app makes it smaller where there is less room. */
const SIZE: [number, number] = [21, 17];

// ---------- Geometry ----------

type Point = [x: number, y: number];

const PRECISION = 1_000_000;
const toNum = (x: number) => {
  if (!Number.isFinite(x) || Math.abs(x) > 1e9) throw new Error("this length or place doesn't exist");
  return new Num(BigInt(Math.round(x * PRECISION)), PRECISION);
};
const fromNum = (value: Value) => {
  if (!(value instanceof Num)) throw new Error("expected a number");
  // Many digits would be too much for a plain number.
  const whole = value.num / value.den;
  return Number(whole) + Number(value.num - whole * value.den) / Number(value.den);
};
const isPoint = (value: Value) => {
  if (!isList(value) || !(Array.isArray(value) || value instanceof Tuple)) return false;
  const [first] = iterate(value);
  return first instanceof Num || first === "from" || first === "meet";
};
const isShape = (value: Value) =>
  (Array.isArray(value) || value instanceof Tuple) && [...iterate(value)].length > 0 &&
  [...iterate(value)].every(isPoint);
const isShapes = (value: Value) =>
  (Array.isArray(value) || value instanceof Tuple) && [...iterate(value)].length > 0 &&
  [...iterate(value)].every(isShape);

const toPoint = (value: Value): Point => {
  if (!isPoint(value)) throw new Error("expected a point such as (2, 3)");
  const [x, y] = iterate(value as Tuple);
  return [fromNum(x), fromNum(y)];
};
const toShape = (value: Value): Point[] => {
  if (!isShape(value)) throw new Error("expected a list of points");
  return [...iterate(value)].map(toPoint);
};
const at = ([x, y]: Point): Value => new Tuple([toNum(x), toNum(y)]);
const radians = (degrees: number) => degrees * Math.PI / 180;
const away = ([x, y]: Point, degrees: number, far: number): Point => [
  x + Math.cos(radians(degrees)) * far,
  y + Math.sin(radians(degrees)) * far,
];
const between = ([a, b]: Point, [c, d]: Point, part: number): Point => [a + (c - a) * part, b + (d - b) * part];
/** Twice the area of a triangle, below 0 when it goes clockwise. */
const turn = ([a, b]: Point, [c, d]: Point, [e, f]: Point) => (c - a) * (f - b) - (d - b) * (e - a);
const crossing = (a: Point, b: Point, c: Point, d: Point): Point => {
  const [one, two] = [turn(a, b, c), turn(a, b, d)];
  if (Math.abs(one - two) < 1e-9) throw new Error("these lines never cross");
  return between(c, d, one / (one - two));
};
const counterclockwise = (shape: Point[]) => {
  const area = shape.slice(2).reduce((sum, p, i) => sum + turn(shape[0], shape[i + 1], p), 0);
  return area < 0 ? [...shape].reverse() : shape;
};
/** What is inside of both. The second must have no dents. */
const inBoth = (one: Point[], two: Point[]) => {
  const edges = counterclockwise(two);
  return edges.reduce((shape, a, i) => {
    const b = edges[(i + 1) % edges.length];
    return shape.flatMap((p, j): Point[] => {
      const next = shape[(j + 1) % shape.length];
      const [here, there] = [turn(a, b, p), turn(a, b, next)];
      const cut: Point[] = here * there < -1e-12 ? [crossing(a, b, p, next)] : [];
      return here >= -1e-9 ? [p, ...cut] : cut;
    });
  }, one);
};

type Numbers = (...x: number[]) => number;
const ofNumbers = (f: Numbers) => (args: Value[]): Value => toNum(f(...args.map(fromNum)));

const FUNCTIONS: Record<string, (args: Value[]) => Value> = {
  sqrt: ofNumbers((x) => Math.sqrt(x)),
  sin: ofNumbers((x) => Math.sin(radians(x))),
  cos: ofNumbers((x) => Math.cos(radians(x))),
  tan: ofNumbers((x) => Math.tan(radians(x))),
  dist: ([a, b]) => {
    const [[x, y], [z, w]] = [toPoint(a), toPoint(b)];
    return toNum(Math.hypot(z - x, w - y));
  },
  polar: ([p, degrees, far]) => at(away(toPoint(p), fromNum(degrees), fromNum(far))),
  mid: ([a, b]) => at(between(toPoint(a), toPoint(b), 0.5)),
  along: ([a, b, part]) => at(between(toPoint(a), toPoint(b), fromNum(part))),
  cross: ([a, b, c, d]) => at(crossing(toPoint(a), toPoint(b), toPoint(c), toPoint(d))),
  foot: ([p, a, b]) => {
    const [[x, y], from, to] = [toPoint(p), toPoint(a), toPoint(b)];
    const way = [to[0] - from[0], to[1] - from[1]];
    const part = ((x - from[0]) * way[0] + (y - from[1]) * way[1]) / (way[0] ** 2 + way[1] ** 2);
    return at(between(from, to, part));
  },
  rotate: ([what, center, degrees]) => {
    const [cx, cy] = toPoint(center);
    const [c, s] = [Math.cos(radians(fromNum(degrees))), Math.sin(radians(fromNum(degrees)))];
    const one = ([x, y]: Point) => at([cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
    return isPoint(what) ? one(toPoint(what)) : toShape(what).map(one);
  },
  shift: ([what, right, up]) => {
    const one = ([x, y]: Point) => at([x + fromNum(right), y + fromNum(up)]);
    return isPoint(what) ? one(toPoint(what)) : toShape(what).map(one);
  },
  regular: ([center, radius, count, first]) => {
    const n = fromNum(count);
    if (!Number.isInteger(n) || n < 3 || n > 60) throw new Error("a regular shape has 3 to 60 corners");
    const start = first === undefined ? 0 : fromNum(first);
    return Array.from({ length: n }, (_, i) => at(away(toPoint(center), start + 360 * i / n, fromNum(radius))));
  },
  square: ([a, b]) => {
    const [[x, y], [z, w]] = [toPoint(a), toPoint(b)];
    const [dx, dy] = [z - x, w - y];
    return [at([x, y]), at([z, w]), at([z - dy, w + dx]), at([x - dy, y + dx])];
  },
  box: ([x, y, width, height]) => {
    const [a, b, w, h] = [x, y, width, height].map(fromNum);
    return [at([a, b]), at([a + w, b]), at([a + w, b + h]), at([a, b + h])];
  },
  cells: ([x, y, columns, rows, width, height]) => {
    const [a, b, across, up, w] = [x, y, columns, rows, width].map(fromNum);
    const h = height === undefined ? w : fromNum(height);
    if (across * up > 150) throw new Error("these are too many cells");
    return Array.from({ length: across * up }, (_, i) => {
      const [left, low] = [a + (i % across) * w, b + Math.floor(i / across) * h];
      return [at([left, low]), at([left + w, low]), at([left + w, low + h]), at([left, low + h])];
    });
  },
  overlap: (args) => {
    const [first, ...rest] = (args.length === 1 && isShapes(args[0]) ? [...iterate(args[0])] : args).map(toShape);
    const shared = rest.reduce(inBoth, first);
    if (shared.length < 3) throw new Error("these shapes don't overlap");
    return shared.map(at);
  },
};

// ---------- Lines ----------

/** Round steps, so that there are at most ten numbers on an axis. */
const stepFor = (length: number) =>
  [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000].find((x) => length / x <= 10) ?? length / 10;

/** A graph of 60 minutes and 400 miles would be a thin strip, so one square needn't be a square there. */
const stretchOf = (args: Value[]) => {
  const [left, right, bottom, top] = args.map(fromNum);
  const shape = (right - left) / (top - bottom);
  return shape > 0.75 && shape < 2.5 ? 1 : 1.2 / shape;
};
const stretched = (item: Item, by: number): Item => {
  const move = ([x, y]: Point): Point => [x * by, y];
  if ("points" in item) return { ...item, points: item.points.map(move) };
  if ("at" in item) return { ...item, at: move(item.at) };
  if (item.type === "shaded" && item.loops.every((x) => Array.isArray(x)))
    return { ...item, loops: item.loops.map((x) => (x as Point[]).map(move)) };
  throw new DrawingError("Circles don't fit on a plane with such different scales");
};

/** The grid, the axes and their numbers. */
const plane = (args: Value[]): Item[] => {
  const [left, right, bottom, top] = args.map(fromNum);
  if (!(left < right && bottom < top)) throw new Error("a plane needs left, right, bottom, top");
  const steps = (from: number, to: number) => {
    const step = stepFor(to - from);
    const first = Math.ceil(from / step - 1e-9);
    return Array.from(
      { length: Math.floor(to / step + 1e-9) - first + 1 },
      (_, i) => Math.round((first + i) * step * 1000) / 1000,
    );
  };
  const [xs, ys] = [steps(left, right), steps(bottom, top)];
  const x0 = Math.min(right, Math.max(left, 0));
  const y0 = Math.min(top, Math.max(bottom, 0));
  // Half a letter, in the units of the plane.
  const by = stretchOf(args);
  const half = 0.5 / Math.min(SIZE[0] / (right - left) / by, SIZE[1] / (top - bottom));
  const thin = (points: Point[]): Item => ({ type: "line", look: "thin", points });
  const text = (n: number) => String(n).replace("-", "\u2212");
  return [
    ...xs.map((x) => thin([[x, bottom], [x, top]])),
    ...ys.map((y) => thin([[left, y], [right, y]])),
    { type: "line", points: [[left, y0], [right + half / by, y0]], arrows: "end" },
    { type: "line", points: [[x0, bottom], [x0, top + half]], arrows: "end" },
    ...xs.filter((x) => x !== x0).map((x): Item => ({ type: "text", at: [x, y0 - half * 1.7], text: text(x) })),
    ...ys.filter((y) => y !== y0).map((y): Item => ({ type: "text", at: [x0 - half * (0.8 + text(y).length * 0.65) / by, y], text: text(y) })),
  ];
};

/** A line with its numbers under it, for a range of values. */
const numberline = ([left, right]: Value[]): Item[] => {
  const [from, to] = [left, right].map(fromNum);
  if (!(from < to)) throw new Error("a numberline needs its first and its last number");
  const letter = (to - from) / SIZE[0];
  const step = stepFor(to - from);
  const first = Math.ceil(from / step - 1e-9);
  const numbers = Array.from(
    { length: Math.floor(to / step + 1e-9) - first + 1 },
    (_, i) => Math.round((first + i) * step * 1000) / 1000,
  );
  return [
    { type: "line", points: [[from - letter, 0], [to + letter, 0]], arrows: "both" },
    ...numbers.flatMap((x): Item[] => [
      { type: "line", points: [[x, -0.3 * letter], [x, 0.3 * letter]] },
      { type: "text", at: [x, -1.2 * letter], text: String(x).replace("-", "\u2212") },
    ]),
  ];
};

/** These take any number of points, so a list of points can stand in for them. */
const OF_POINTS = ["line", "thin", "thick", "dashed", "ray", "arrows", "outline", "dot", "ring", "crossed"];

/** What each thing to draw gets, so that lists of points and lists of shapes work as people expect. */
const spread = (kind: string, args: Value[]): Value[][] => {
  if (args.length === 1 && isShapes(args[0])) return [...iterate(args[0])].map((x) => [...iterate(x)]);
  if (kind === "shaded") return [args.length === 1 && isShape(args[0]) ? [...iterate(args[0])] : args];
  if (!OF_POINTS.includes(kind)) return [args];
  args = args.flatMap((x) => isShapes(x) ? [...iterate(x)] : [x]);
  return args.every(isShape)
    ? args.map((x) => [...iterate(x)])
    : [args.flatMap((x) => isShape(x) ? [...iterate(x)] : [x])];
};

const LOOKS = ["thin", "thick", "dashed"];

/** A clock with all its numbers and both hands. */
const clock = ([center, size, hours, minutes]: Value[]): Item[] => {
  const middle = toPoint(center);
  const [radius, hour, minute] = [size, hours, minutes].map(fromNum);
  const to = (turned: number, part: number) => away(middle, 90 - turned, radius * part);
  return [
    { type: "circle", center: middle, radius },
    ...Array.from({ length: 60 }, (_, i): Item => ({
      type: "line",
      look: "thin",
      points: [to(i * 6, i % 5 ? 0.96 : 0.92), to(i * 6, 1)],
    })),
    ...Array.from({ length: 12 }, (_, i): Item => ({ type: "text", at: to(i * 30 + 30, 0.81), text: String(i + 1) })),
    { type: "line", look: "thick", points: [middle, to(hour * 30 + minute / 2, 0.45)] },
    { type: "line", points: [middle, to(minute * 6, 0.68)] },
    { type: "dot", at: middle },
  ];
};

/** Drawing the same thing again only changes its color, and writing in the same place replaces the words there,
 * because models repeat what is there already. */
const withoutTwins = (items: Item[]) => {
  const keyOf = ({ color: _, ...item }: Item) => JSON.stringify(item.type === "text" ? { at: item.at } : item);
  const last = new Map(items.map((item) => [keyOf(item), item]));
  return [...last.values()];
};

/** A part that gets a color of its own loses the one below it: gold on blue would look gray. */
const cutOutParts = (items: Item[]) => {
  const shaded = items.filter((x) => x.type === "shaded");
  shaded.forEach((below, i) => {
    const [whole] = below.loops;
    if (!Array.isArray(whole)) return;
    const edges = counterclockwise(whole);
    const isInside = (p: Point) => edges.every((a, j) => turn(a, edges[(j + 1) % edges.length], p) >= -1e-6);
    for (const { loops: [part], color } of shaded.slice(i + 1))
      if (color !== below.color && Array.isArray(part) && part.every(isInside)) below.loops.push(part);
  });
};

const isNear = (a: Point, b: Point, far: number) => Math.hypot(a[0] - b[0], a[1] - b[1]) < far;

/** A label beside an edge of the largest shape stands outside of it, whichever way the model went. */
const placeOutside = (items: Item[]) => {
  const shapes = items.flatMap((x) => x.type === "outline" ? [counterclockwise(x.points)] : []);
  const area = (shape: Point[]) => shape.slice(2).reduce((sum, p, i) => sum + turn(shape[0], shape[i + 1], p), 0);
  shapes.sort((a, b) => area(b) - area(a));
  for (const item of items) {
    if (item.type !== "side") continue;
    const [p, q] = item.points;
    const near = Math.hypot(p[0] - q[0], p[1] - q[1]) / 1000;
    for (const shape of shapes) {
      const next = (i: number) => shape[(i + 1) % shape.length];
      const isOn = (a: Point, b: Point) => shape.some((x, i) => isNear(x, a, near) && isNear(next(i), b, near));
      if (isOn(p, q)) break;
      if (isOn(q, p)) {
        item.points = [q, p];
        break;
      }
    }
  }
};

// ---------- Labels ----------

type Box = { middle: Point; half: Point };

/** How much room a label needs, in letters. The app knows it exactly, but only later. */
const halfOf = (text: string): Point => [
  text.replace(/\\[a-z]+/g, "x").replace(/[${}^_\\]/g, "").length * 0.31 + 0.1,
  0.55,
];
const areApart = (a: Box, b: Box) => [0, 1].some((i) => Math.abs(a.middle[i] - b.middle[i]) >= a.half[i] + b.half[i]);
const isCut = ({ middle, half }: Box, [a, b]: [Point, Point]) => {
  let [enter, leave] = [0, 1];
  for (const i of [0, 1]) {
    const way = b[i] - a[i];
    const [low, high] = [middle[i] - half[i] - a[i], middle[i] + half[i] - a[i]];
    if (Math.abs(way) < 1e-9) {
      if (low >= 0 || high <= 0) return false;
      continue;
    }
    enter = Math.max(enter, Math.min(low / way, high / way));
    leave = Math.min(leave, Math.max(low / way, high / way));
  }
  return enter < leave;
};

/** Moves labels that would stand on a line or on each other to the nearest free place. */
const makeRoom = (items: Item[]) => {
  const round = (center: Point, radius: number, from = 0, to = 360) =>
    Array.from({ length: 25 }, (_, i) => away(center, from + (to - from) * i / 24, radius));
  const paths = items.flatMap((x): Point[][] =>
    x.type === "line" && x.look !== "thin"
      ? [x.points]
      : x.type === "outline"
      ? [[...x.points, x.points[0]]]
      : x.type === "circle"
      ? [round(x.center, x.radius)]
      : x.type === "arc"
      ? [round(x.center, x.radius, x.from, x.to)]
      : []
  );
  const all = [...paths.flat(), ...items.flatMap((x) => "at" in x ? [x.at] : [])];
  const span = (i: 0 | 1) => {
    const values = all.map((p) => p[i]);
    return [Math.min(...values), Math.max(...values)];
  };
  const [[left, right], [bottom, top]] = [span(0), span(1)];
  // Letters for each unit.
  const scale = Math.min(SIZE[0] / (right - left || 1), SIZE[1] / (top - bottom || 1));
  const scaled = ([x, y]: Point): Point => [(x - left) * scale, (y - bottom) * scale];
  const lines = paths.flatMap((path) => path.slice(1).map((p, i): [Point, Point] => [scaled(path[i]), scaled(p)]));
  const center: Point = [(right - left) * scale / 2, (top - bottom) * scale / 2];
  const placed: Box[] = items.flatMap((x) => x.type === "dot" ? [{ middle: scaled(x.at), half: [0.25, 0.25] }] : []);
  const boxes = items.flatMap((x) =>
    x.type === "outline" && x.points.length === 4 ? [between(x.points[0], x.points[2], 0.5)] : []
  );
  // "7 both" beside "both: 7": the model wrote again what is there already.
  const sayingOf = (item: Item) => textOf(item).split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort().join(" ");
  const labels = items.flatMap((item) => (item.type === "name" || item.type === "text") && sayingOf(item).includes(" ") ? [item] : []);
  const again = labels.filter((one, i) =>
    labels.slice(i + 1).some((other) => sayingOf(one) === sayingOf(other) && isNear(scaled(one.at), scaled(other.at), 4))
  );
  for (const one of again) items.splice(items.indexOf(one), 1);

  const faults = (box: Box) =>
    lines.filter((line) => isCut(box, line)).length + 2 * placed.filter((x) => !areApart(box, x)).length;

  for (const item of items) {
    if (item.type === "side") {
      const [p, q] = item.points.map(scaled);
      const half = halfOf(item.text);
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const out: Point = [(q[1] - p[1]) / length, (p[0] - q[0]) / length];
      const far = 0.3 + Math.abs(out[0]) * half[0] + Math.abs(out[1]) * half[1];
      const [x, y] = between(p, q, 0.5);
      placed.push({ middle: [x + out[0] * far, y + out[1] * far], half });
    }
  }
  for (const item of items) {
    if (item.type !== "name" && item.type !== "text") continue;
    const [x, y] = scaled(item.at);
    const half = halfOf(item.text);
    // What is written in the middle of a box belongs there, also when it's tight.
    if (item.type === "text" && boxes.some((middle) => isNear(middle, item.at, 0.15 / scale))) {
      placed.push({ middle: [x, y], half });
      continue;
    }
    if (item.type === "name") {
      const wished = item.toward ?? Math.atan2(y - center[1], x - center[0]) * 180 / Math.PI;
      const isAtDot = items.some((other) => other.type === "dot" && isNear(other.at, item.at, 0.01 / scale));
      const places = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180].map((more) => {
        const [c, s] = [Math.cos(radians(wished + more)), Math.sin(radians(wished + more))];
        const far = (isAtDot ? 0.48 : 0.22) + Math.abs(c) * half[0] + Math.abs(s) * half[1];
        const box: Box = { middle: [x + c * far, y + s * far], half };
        return { more, box, bad: faults(box) };
      });
      const best = places.reduce((a, b) => b.bad < a.bad ? b : a);
      if (best.more) item.toward = Math.round(wished + best.more);
      placed.push(best.box);
    } else {
      const places = [0, 0.6, 1.2, 1.8, 2.4].flatMap((far) =>
        (far ? [90, -90, 0, 180, 45, 135, -45, -135] : [0]).map((degrees) => away([x, y], degrees, far))
      );
      // It stays on its side of every line, because it says what is there.
      const free = places.find((p) =>
        !faults({ middle: p, half }) && !lines.some((line) => isCut({ middle: between([x, y], p, 0.5), half: [0.01, 0.01] }, line))
      );
      if (free) item.at = [free[0] / scale + left, free[1] / scale + bottom];
      placed.push({ middle: free ?? [x, y], half });
    }
  }
};

/** A lone dollar sign is a price, not the start of a formula. */
const readable = (text: string) => {
  const signs = text.match(/(?<!\\)\$/g)?.length ?? 0;
  return signs % 2 ? text.replace(/(?<!\\)\$/g, "\\$") : text;
};

const textOf = (item: Item) => "text" in item ? item.text : "";

/** All that can be read in it. */
export const wordsIn = ({ about, items }: Figure) => [about, ...items.map(textOf)].filter(Boolean).join("\n");

/** 10^26 is ten to the 26th, not 10²6. */
export const wholePowers = (text: string) => text.replace(/\^(-?\d{2,}|-\d)/g, "^{$1}");

/** A formula in a label keeps its commands: the language would read \\t in \\theta as a tab. */
const withCommands = (line: string) =>
  line.replace(/"(?:[^"\\]|\\.)*"/g, (text) => {
    const label = wholePowers(text.replace(/\\+(?=[a-zA-Z])/g, "\\\\"));
    // "20^20" and "5t + 7 > 0" are formulas, also without their dollar signs.
    return /^"[\w ^{}+=.,()<>-]*(?:\w\^\{?\w|[<>])[\w ^{}+=.,()<>-]*"$/.test(label)
      ? `"$${label.slice(1, -1)}$"`
      : label.includes("$") ? label : label.replace(/\s*</g, " is less than").replace(/\s*>/g, " is more than");
  });

/** A bar whose parts are only shaded shows no whole, so its cells get their lines. */
const withCells = (lines: string[]) =>
  lines.flatMap((line) => {
    const [, name] = /^\s*(\w+)\s*=\s*cells\(/.exec(line) ?? [];
    if (!name) return [line];
    const isUsed = lines.some((x) => new RegExp(`\\b(?:shaded|outline)\\s.*\\b${name}\\b`).test(x));
    const isWhole = lines.some((x) => new RegExp(`\\boutline\\s(?:.*,\\s*)?${name}\\s*(?:,|$)`).test(x));
    return isUsed && !isWhole ? [line, `outline ${name}`] : [line];
  });

/** The mark of a right angle stands where the right angle is. Without one it would be a lie. */
const correctCorners = (items: Item[]) =>
  items.filter((item) => {
    if (item.type !== "corner") return true;
    const [a, b, c] = item.points;
    const isRight = (at: Point, p: Point, q: Point) => {
      const [u, v] = [[p[0] - at[0], p[1] - at[1]], [q[0] - at[0], q[1] - at[1]]];
      return Math.abs(u[0] * v[0] + u[1] * v[1]) < 0.03 * Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]);
    };
    const right = [[a, b, c], [b, a, c], [a, c, b]].find(([p, at, q]) => isRight(at, p, q));
    if (right) item.points = right;
    return !!right;
  });

/** Two short strokes through a point. */
const crossed = (args: Value[]): Item[] =>
  args.map(toPoint).flatMap(([x, y]): Item[] => [
    { type: "line", points: [[x - 0.3, y - 0.3], [x + 0.3, y + 0.3]] },
    { type: "line", points: [[x - 0.3, y + 0.3], [x + 0.3, y - 0.3]] },
  ]);

/** Throws a `DrawingError` when any part of it can't be drawn, because half a drawing would mislead. */
export const draw = ({ about, lines }: Sketch): Figure => {
  const vars = newVars(GLOBALS);
  let stretch = 1;
  Object.assign(vars, FUNCTIONS, { pi: toNum(Math.PI) });
  const scope: Scope = { vars, random: () => 0 };
  const figure: Figure = { about: about.trim().slice(0, 400), items: [], size: SIZE };
  if (lines.length > MOST_LINES) throw new DrawingError("The drawing has too many lines");

  for (const source of withCells(lines).map((x) => withCommands(x.trim())).filter((x) => x && !x.startsWith("#"))) {
    try {
      const [, names, value] = /^([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*=(?!=)\s*(.+)$/.exec(source) ?? [];
      if (names) {
        const all = names.split(",").map((x) => x.trim());
        const result = compileExpression(value)(scope);
        // A list can be used more than once, unlike a sequence.
        const kept = isList(result) && !(result instanceof Tuple) ? [...iterate(result)] : result;
        const values = all.length > 1 ? [...iterate(kept)] : [kept];
        if (values.length !== all.length) throw new Error("the numbers of names and values differ");
        all.forEach((name, i) => vars[name] = values[i]);
        continue;
      }
      const words = /^(?:(red|blue|green|gold|gray)\s+)?(each\s+)?(\w+)\s+(.+)$/.exec(source);
      if (!words) throw new Error("this is neither a name with a value nor something to draw");
      const [, color, each, look, after] = words;
      if (look === "size") continue;
      // "dashed line a, b" and "dashed outline a, b, c" are clear enough.
      const [, whole, others] = /^(line|outline)\s+(.+)$/.exec(LOOKS.includes(look) ? after : "") ?? [];
      const kind = look;
      const rest = others ?? after;
      const given = compileExpression(each ? rest : `[${rest}]`)(scope);
      const all = each
        ? [...iterate(given)].flatMap((x) => spread(kind, isPoint(x) ? [x] : [...iterate(x)]))
        : spread(kind, [...iterate(given)]);
      if (whole === "outline") for (const one of all) one.push(one[0]);
      const before = figure.items.length;
      if (kind === "plane") {
        figure.items.push(...all.flatMap(plane));
        stretch = stretchOf(all[0]);
      }
      else if (kind === "numberline") figure.items.push(...all.flatMap(numberline));
      else if (kind === "crossed") figure.items.push(...all.flatMap(crossed));
      else if (kind === "clock") figure.items.push(...all.flatMap(clock));
      else compileDraw(`each ${kind} all`)({ ...scope, vars: Object.assign(newVars(vars), { all }) }, figure);
      if (color) for (const item of figure.items.slice(before)) item.color = color as Color;
    } catch (error) {
      throw new DrawingError(`"${source}" can't be drawn: ${(error as Error).message}`);
    }
  }

  const long = figure.items.map(textOf).find((x) => x.length > MOST_LETTERS);
  if (long) throw new DrawingError(`The label "${long}" is too long`);
  if (!figure.items.some((x) => !textOf(x) || x.type === "angle"))
    throw new DrawingError("The drawing is empty");
  figure.items = correctCorners(withoutTwins(figure.items));
  cutOutParts(figure.items);
  if (stretch !== 1) figure.items = figure.items.map((x) => stretched(x, stretch));
  placeOutside(figure.items);
  makeRoom(figure.items);
  for (const item of figure.items) if ("text" in item) item.text = readable(item.text);
  // What is shaded lies under all lines, and no black line hides one with a color.
  const layer = (x: Item) => x.type === "shaded" ? 0 : x.color ? 2 : 1;
  figure.items.sort((a, b) => layer(a) - layer(b));
  return figure;
};

/** Like `wordsIn`, without the numbers on axes and clocks, which say nothing about the answer. */
export const labelsIn = ({ about, lines }: Sketch) => {
  try {
    return wordsIn(draw({ about, lines: lines.filter((x) => !/^\s*(?:\w+\s+)?(?:plane|numberline|clock)\s/.test(x)) }));
  } catch {
    // Nothing else is in it.
    return about;
  }
};

/**
 * How the circles in a drawing overlap, for the model that looks at it: three that almost share a middle look to it
 * as if they did. Null if no two of them cross.
 */
export const overlapsIn = ({ items }: Figure): string | null => {
  const circles = items.flatMap((x) => x.type === "circle" ? [x] : []).slice(0, 6);
  type Circle = (typeof circles)[number];
  const isIn = ([x, y]: Point, { center, radius }: Circle) => Math.hypot(x - center[0], y - center[1]) < radius;
  const nameOf = (x: Circle) => `the circle around (${x.center.map((n) => Math.round(n * 100) / 100).join(", ")})`;
  /** The width of what two share, as a part of the smaller one's width. Null if they don't cross. */
  const shareOf = (a: Circle, b: Circle) => {
    const far = Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1]);
    return far < a.radius + b.radius && far > Math.abs(a.radius - b.radius)
      ? (a.radius + b.radius - far) / (2 * Math.min(a.radius, b.radius))
      : null;
  };
  const pairs = circles.flatMap((a, i) => circles.slice(i + 1).map((b) => ({ a, b, share: shareOf(a, b) })));
  if (!pairs.some((x) => x.share !== null)) return null;
  const areCrossing = (a: Circle, b: Circle) => pairs.some((x) => x.a === a && x.b === b && x.share !== null);
  const threes = circles.flatMap((a, i) =>
    circles.slice(i + 1).flatMap((b, j) => circles.slice(i + j + 2).map((c) => [a, b, c]))
  ).filter(([a, b, c]) => areCrossing(a, b) && areCrossing(a, c) && areCrossing(b, c));
  /** Of 60 by 60 places over the first one, those that all three have. */
  const middleOf = ([a, ...others]: Circle[]) =>
    Array.from({ length: 3600 }, (_, i): Point => [
      a.center[0] + a.radius * ((i % 60) / 29.5 - 1),
      a.center[1] + a.radius * (Math.floor(i / 60) / 29.5 - 1),
    ]).filter((p) => [a, ...others].every((x) => isIn(p, x))).length / 3600 * 4 / Math.PI;
  return [
    ...pairs.map(({ a, b, share }) =>
      `${nameOf(a)} and ${nameOf(b)} ${
        share === null ? "don't cross" : `share an area ${Math.round(share * 100)}% as wide as a circle${share < 0.15 ? ", too thin to see or write in" : ""}`
      }`
    ),
    ...threes.map((x) => {
      const middle = middleOf(x);
      return middle < 0.02
        ? "NO area is inside all three circles. There is no middle"
        : `the middle, inside all three, is ${Math.round(middle * 100)}% of a circle`;
    }),
  ].join("; ");
};

/** For the model. */
export const HOW_TO_DRAW = `HOW TO WRITE A DRAWING
Each line gives something a name, or draws one thing. Names, + - * / **, lists, x[0] and "for" work as in
Python. A point is (x, y), and y goes UP. Use the true proportions, and let the functions work out the
places: never add up coordinates in your head. Angles are in degrees, 0 is right, 90 is up.

Functions
regular(center, radius, n, first)  the n corners of a regular shape, counterclockwise from the angle "first".
                    A hexagon's radius is its side. With first 0 a hexagon is flat on top and at the bottom
square(a, b)        the 4 corners of the square on the side a to b, on the LEFT of the way from a to b.
                    So on a side of a counterclockwise shape it lies inside
box(x, y, w, h)     the 4 corners of a rectangle from its lower left corner
cells(x, y, n, m, w, h)  n by m boxes of w by h, from the lower left corner, row by row, for bars, tiles
                    and grids. bar = cells(0, 0, 5, 1, 2, 1) is a bar of 5 parts, and bar[0:2] its first two.
                    Bars that are compared lie close together, and are cut into the same parts if they can be
overlap(s, t, ...)  the corners of what is inside all of these shapes. Also of one list of shapes
polar(p, deg, r)    the point r away from p in that direction
mid(a, b)  along(a, b, .25)  foot(p, a, b)  the middle, a part of the way, and the closest point to p on a line
cross(a, b, c, d)   where the line through a and b meets the line through c and d
rotate(s, center, deg)  shift(s, right, up)  a point or a list of points, moved
dist(a, b)  sqrt(x)  sin(deg)  cos(deg)  tan(deg)

Things to draw. A list of points can stand for its points, and a list of shapes draws them all
line a, b, ...      ONE line through all of these points. Each separate line needs its own "line".
                    Also thin (faint), thick, dashed, ray (an arrow at the end), arrows (at both ends)
outline a, b, c, ...     a closed shape
shaded a, b, c, ...      its inside. shaded [a, b, c], [d, e, f] leaves the second one out as a hole.
                    shaded ("circle", p, r) is a disk, shaded ("pie", p, r, from, to) a piece of it.
                    They can be holes too: the gap between three touching circles with the centers a, b, c is
                    shaded [a, b, c], ("pie", a, 1, 0, 60), ("pie", b, 1, 120, 180), ("pie", c, 1, 240, 300)
circle p, r         Two sets: circles of radius 2 around (-1.2, 0) and (1.2, 0). Three sets, with an area that all share:
                    around (0, 1.4), (-1.2, -0.7) and (1.2, -0.7)
arc p, r, from, to   counterclockwise
dot p, ...          ring p, ...   an empty dot
crossed p, ...      a cross over each point, for what is taken away
corner a, b, c      the mark of a right angle at b, the point in the middle
angle a, b, c, "40°"     the arc of an angle at b, and its label
marks a, b, 1       a small stroke on a side. Sides with as many strokes are equally long
side a, b, "$x$"    a label beside the middle of a line, on the right of the way from a to b
name p, "A"         a label beside a point. name p, "A", 90 puts it above
text p, "4"         a label with its middle at p
plane -2, 6, -1, 8  the grid, axes and numbers for x from -2 to 6 and y from -1 to 8. Use it for every graph.
                    A curve is a line through many points: red line [(x / 4, (x / 4) ** 2) for x in range(-8, 9)]
numberline -2, 11   a line at y = 0 with the numbers from -2 to 11, or any others, such as 3400, 3500, for ranges, inequalities and distances. On it,
                    ring (3, 0) is an end that doesn't count, dot (9, 0) one that does, and
                    red thick (3, 0), (9, 0) what lies between
clock p, r, 3, 40   a clock that shows 3:40. Its hands end at polar(p, 90 - 30 * 3 - 40 / 2, .45 * r) and
                    polar(p, 90 - 6 * 40, .68 * r)
A color in front changes it: red, blue, green, gold or gray, such as: red outline squares[0]

What is drawn is all that the student sees. Eight boxes in four pairs need gaps between the pairs. Bars
that make a whole together have the same length for each unit. A label stands beside its own thing.

Example, two overlapping squares of side 4 and 6
small = box(0, 0, 4, 4)
large = box(2, 1, 6, 6)
blue shaded overlap(small, large)
outline small, large
side small[0], small[1], "4"
side large[1], large[2], "6"

Example, sticks of 2 and 4 that can't close over a side of 9
line (0, 0), (9, 0)
side (0, 0), (9, 0), "9"
red line (0, 0), polar((0, 0), 20, 2)
blue line (9, 0), polar((9, 0), 160, 4)
side polar((0, 0), 20, 2), (0, 0), "2"
side (9, 0), polar((9, 0), 160, 4), "4"

Example, where (x - 1)(x - 4) is below 0
plane -1, 6, -3, 5
red line [(x / 4, (x / 4 - 1) * (x / 4 - 4)) for x in range(-1, 22)]
blue thick (1, 0), (4, 0)`;

export const SKETCH_SCHEMA = {
  type: "object",
  properties: {
    about: { type: "string", description: "What these lines draw, and nothing that they don't, in one sentence, for a blind student" },
    lines: { type: "array", items: { type: "string" }, description: "The lines of the drawing, in order" },
  },
  required: ["about", "lines"],
};

/** Null when there is none. */
export const readSketch = (value: unknown): Sketch | null => {
  const { about, lines } = (value ?? {}) as Record<string, unknown>;
  if (!Array.isArray(lines) || !lines.length || !lines.every((x) => typeof x === "string")) return null;
  return { about: typeof about === "string" ? about : "", lines: lines.flatMap((x: string) => x.split("\n")) };
};
