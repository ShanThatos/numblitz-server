import { compileExpression, compileTemplate, isList, iterate, type Scope, type Value } from "./language.ts";
import { Num } from "./number.ts";

export const FIGURES = 1;

type Point = [x: number, y: number];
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
  about: string;
  items: Item[];
  size?: Point;
}

export interface Draft extends Figure {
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
    const isEdge = args.length > 0 && !isList(listOf(args[0])[0]) &&
      !["circle", "pie"].includes(listOf(args[0])[0] as string);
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
    {
      type: "angle",
      points: points([p, q, r], 3),
      text: text(label),
      ...(radius !== undefined && { radius: number(radius) }),
    },
  ],
  marks: ([p, q, count]) => [{ type: "marks", points: points([p, q], 2), count: number(count) }],
  side: ([p, q, label]) => [{ type: "side", points: points([p, q], 2), text: text(label) }],
  name: ([at, label, toward]) => [
    { type: "name", at: point(at), text: text(label), ...(toward !== undefined && { toward: number(toward) }) },
  ],
  text: ([at, label]) => [{ type: "text", at: point(at), text: text(label) }],
};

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

export const finishFigure = ({ turn, ...figure }: Draft): Figure | null => {
  if (!figure.items.length && !figure.about) return null;
  if (!figure.items.length || !figure.about) throw new Error("a drawing needs both @draw and @drawing");
  return turn ? { ...figure, items: figure.items.map((item) => turnItem(item, turn)) } : figure;
};
