// The drawing that goes with a question. A trick describes it with the numbers of the problem, below
// its @read or @given, so the drawing always fits the question:
//
//   @drawing A right triangle with legs of {a} in and {b} in.
//   @draw outline (0, 0), (a, 0), (0, b)
//   @draw corner (a, 0), (0, 0), (0, b)
//   @draw side (0, 0), (a, 0), f"{a} in"
//
// - `@drawing` says in words what can be seen, for people who can't see it. It must be enough to
//   answer the question, but must not give the answer. It also tells two drawings apart.
// - `@draw` adds one thing. Points are (x, y), and y goes up. The numbers can have any size: the app
//   makes the whole drawing fit. ("from", p, 30, 5) is the point 5 away from p in the direction 30°,
//   and ("meet", p, 40, q, 120) is where the ways from p and q in these directions cross. Letters,
//   dots and marks always have the size of the text around the question, so only their places are
//   given. A text can have math between dollar signs.
//   `@draw each side [((0, 0), (a, 0), "x"), …]` draws one for each item of a list, also of none.
//
//   line p, q, …           through these points. Also `thin`, `thick` and `dashed`
//   ray p, q               thick, with an arrow at q. `arrows p, q` is thin, with an arrow at both ends
//   outline p, q, r, …     a closed shape
//   shaded p, q, r, …      its inside. More lists of points make holes in it: `shaded [p, …], [q, …]`.
//                          ("circle", p, radius) and ("pie", p, radius, from, to) work like a list too
//   circle p, radius
//   arc p, radius, from, to    counterclockwise, in degrees. 0 is to the right, 90 is up
//   dot p, …               `ring p, …` are empty dots
//   corner p, q, r         the mark of a right angle at q
//   angle p, q, r, "40°"   the arc of the angle at q, and what is written in it. A number after that is
//                          the radius of the arc in letters, so that arcs side by side look different
//   marks p, q, 2          small strokes on a line. Lines with the same number of them are equally long
//   side p, q, "x"         a label beside the middle of a line, on the right of the way from p to q
//   name p, "A", 90        a label close to a point, in that direction. Without it: away from the middle
//   text p, "x"            a label with its middle there
//   size 14, 8             how wide and high it can be, in letters. Without it 13 and 8
//   turn 90                turns everything around, counterclockwise, while the letters stay upright. So
//                          `@drawing` must not say what is at the bottom or on the left
//
// The app draws it: lib/figure in numblitz-app, on the screen and on paper. An app that is older than
// that must not get such a question. The numbers of a new kind of thing need a newer FIGURES.

import { compileExpression, compileTemplate, isList, iterate, type Scope, type Value } from "./language.ts";
import { Num } from "./number.ts";

/** What an app must know to draw everything here. It says so in its requests. */
export const FIGURES = 1;

type Point = [x: number, y: number];
/** An edge of something shaded. With angles, a circle becomes a piece of pie. */
type Loop = Point[] | { center: Point; radius: number; from?: number; to?: number };

export type Item =
  | { type: "line"; points: Point[]; look?: "thin" | "thick" | "dashed"; arrows?: "end" | "both" }
  | { type: "outline"; points: Point[] }
  | { type: "shaded"; loops: Loop[] }
  | { type: "circle"; center: Point; radius: number }
  | { type: "arc"; center: Point; radius: number; from: number; to: number }
  | { type: "dot"; at: Point; open?: true }
  | { type: "corner"; points: Point[] }
  | { type: "angle"; points: Point[]; text: string; radius?: number }
  | { type: "marks"; points: Point[]; count: number }
  | { type: "side"; points: Point[]; text: string }
  | { type: "name"; at: Point; text: string; toward?: number }
  | { type: "text"; at: Point; text: string };

export interface Figure {
  /** What can be seen, in words. */
  about: string;
  items: Item[];
  /** How wide and high it can be, as a multiple of the size of its text. */
  size?: Point;
}

/** A drawing while its lines are read. */
export interface Draft extends Figure {
  /** In degrees, for all of it. */
  turn?: number;
}

const MOST_ITEMS = 200;

const listOf = (value: Value) => {
  if (!isList(value)) throw new Error("a drawing needs a list here");
  return [...iterate(value)];
};
const round = (n: number) => Math.round(n * 1000) / 1000;
const number = (value: Value) => {
  if (!(value instanceof Num)) throw new Error("a drawing needs a number here");
  return round(Number(value.num) / Number(value.den));
};
const text = (value: Value) => {
  if (typeof value !== "string" || !value) throw new Error("a drawing needs text here");
  return value;
};
const point = (value: Value): Point => {
  const [x, y, more, last, turned] = listOf(value);
  if (x === "from") {
    const [left, up] = point(y);
    const [turn, away] = [number(more) * Math.PI / 180, number(last)];
    return [round(left + Math.cos(turn) * away), round(up + Math.sin(turn) * away)];
  }
  if (x === "meet") {
    const [[a, b], [c, d]] = [point(y), point(last)];
    const [one, two] = [more, turned].map((degrees) => number(degrees) * Math.PI / 180);
    const cross = Math.sin(two - one);
    if (Math.abs(cross) < 0.01) throw new Error("these ways never cross");
    const away = ((c - a) * Math.sin(two) - (d - b) * Math.cos(two)) / cross;
    return [round(a + Math.cos(one) * away), round(b + Math.sin(one) * away)];
  }
  if (y === undefined || more !== undefined) throw new Error("a point needs two numbers");
  return [number(x), number(y)];
};
const points = (values: Value[], least: number, most = Infinity) => {
  if (values.length < least || values.length > most) throw new Error("a drawing has too few or too many points");
  return values.map(point);
};
const loop = (value: Value): Loop => {
  const [first, ...rest] = listOf(value);
  if (first !== "circle" && first !== "pie") return points([first, ...rest], 3);
  const [center, radius, from, to] = rest;
  const circle = { center: point(center), radius: number(radius) };
  return first === "circle" ? circle : { ...circle, from: number(from), to: number(to) };
};
const line = (look?: "thin" | "thick" | "dashed", arrows?: "end" | "both") => (args: Value[]): Item[] => [
  { type: "line", points: points(args, 2), ...(look && { look }), ...(arrows && { arrows }) },
];

const KINDS: Record<string, (args: Value[]) => Item[]> = {
  line: line(),
  thin: line("thin"),
  thick: line("thick"),
  dashed: line("dashed"),
  ray: line("thick", "end"),
  arrows: line(undefined, "both"),
  outline: (args) => [{ type: "outline", points: points(args, 3) }],
  shaded: (args) => {
    // Points alone are one edge.
    const isEdge = args.length > 0 && !isList(listOf(args[0])[0]) && !["circle", "pie"].includes(listOf(args[0])[0] as string);
    return [{ type: "shaded", loops: isEdge ? [points(args, 3)] : args.map(loop) }];
  },
  circle: ([center, radius]) => [{ type: "circle", center: point(center), radius: number(radius) }],
  arc: ([center, radius, from, to]) => [
    { type: "arc", center: point(center), radius: number(radius), from: number(from), to: number(to) },
  ],
  dot: (args) => points(args, 1).map((at) => ({ type: "dot", at })),
  ring: (args) => points(args, 1).map((at) => ({ type: "dot", at, open: true })),
  corner: (args) => [{ type: "corner", points: points(args, 3, 3) }],
  angle: ([p, q, r, label, radius]) => [
    { type: "angle", points: points([p, q, r], 3), text: text(label), ...(radius !== undefined && { radius: number(radius) }) },
  ],
  marks: ([p, q, count]) => [{ type: "marks", points: points([p, q], 2), count: number(count) }],
  side: ([p, q, label]) => [{ type: "side", points: points([p, q], 2), text: text(label) }],
  name: ([at, label, toward]) => [
    { type: "name", at: point(at), text: text(label), ...(toward !== undefined && { toward: number(toward) }) },
  ],
  text: ([at, label]) => [{ type: "text", at: point(at), text: text(label) }],
};

/** One line of a drawing. It adds to the drawing so far. */
export const compileDraw = (source: string) => {
  const [, each, kind, rest] = /^(each )?(\w+)\s+(.+)$/.exec(source) ?? [];
  const isSize = kind === "size" && !each;
  const isTurn = kind === "turn" && !each;
  if (!kind || !isSize && !isTurn && !Object.hasOwn(KINDS, kind)) throw new Error(`cannot draw "${source}"`);
  const args = compileExpression(each ? rest : `[${rest}]`);
  return (scope: Scope, figure: Draft) => {
    const value = args(scope);
    if (isSize) {
      figure.size = point(value);
      return;
    }
    if (isTurn) {
      figure.turn = number(listOf(value)[0]);
      return;
    }
    const all = each ? [...iterate(value)].map(listOf) : [listOf(value)];
    figure.items.push(...all.flatMap(KINDS[kind]));
    if (figure.items.length > MOST_ITEMS) throw new Error("this is too much for one drawing");
  };
};

export const compileAbout = (source: string) => {
  const about = compileTemplate(source);
  return (scope: Scope, figure: Figure) => {
    figure.about = about(scope);
  };
};

const turnItem = (item: Item, turn: number): Item => {
  const [cos, sin] = [Math.cos(turn * Math.PI / 180), Math.sin(turn * Math.PI / 180)];
  const at = ([x, y]: Point): Point => [round(x * cos - y * sin), round(x * sin + y * cos)];
  const turnLoop = (loop: Loop): Loop =>
    Array.isArray(loop) ? loop.map(at) : {
      ...loop,
      center: at(loop.center),
      ...(loop.from !== undefined && loop.to !== undefined && { from: loop.from + turn, to: loop.to + turn }),
    };
  switch (item.type) {
    case "shaded":
      return { ...item, loops: item.loops.map(turnLoop) };
    case "circle":
      return { ...item, center: at(item.center) };
    case "arc":
      return { ...item, center: at(item.center), from: item.from + turn, to: item.to + turn };
    case "name":
      return { ...item, at: at(item.at), ...(item.toward !== undefined && { toward: item.toward + turn }) };
    case "dot":
    case "text":
      return { ...item, at: at(item.at) };
    default:
      return { ...item, points: item.points.map(at) };
  }
};

/** Null if nothing was drawn. */
export const finishFigure = ({ turn, ...figure }: Draft): Figure | null => {
  if (!figure.items.length && !figure.about) return null;
  if (!figure.items.length || !figure.about) throw new Error("a drawing needs both @draw and @drawing");
  return turn ? { ...figure, items: figure.items.map((item) => turnItem(item, turn)) } : figure;
};
