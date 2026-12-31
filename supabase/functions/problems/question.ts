// Reads a problem the way a kid types it, such as "32 x 25", "15% of 80" or "gcd of 12 and 18".
// The result says what is asked, so that search rules can match it.

import { Num } from "./number.ts";
import { readStrategy } from "./strategies.ts";

/** What is asked: `times(32, 25)` is `{ kind: "times", parts: [32, 25] }`. */
export interface Question {
  kind: string;
  parts: Part[];
}
export type Part = Num | Question;

export interface Reading {
  question: Question;
  /** Another way to see the same problem, for tricks that work on many kinds. */
  also?: Question;
  /** The problem as the app draws it: `{3/5}` is a fraction, `x^2` a power, `14_5` a base. */
  shown: string;
}

const MAX_LENGTH = 300;

const ask = (kind: string, ...parts: Part[]): Question => ({ kind, parts });
const whole = (text: string | number) => new Num(BigInt(text));

// ---------- Tidying up ----------

const FRACTIONS: Record<string, string> = {
  "½": "1/2", "⅓": "1/3", "⅔": "2/3", "¼": "1/4", "¾": "3/4", "⅕": "1/5", "⅖": "2/5",
  "⅗": "3/5", "⅘": "4/5", "⅙": "1/6", "⅚": "5/6", "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8",
};

const WORDS: [RegExp, string][] = [
  // LaTeX, which is how the problems themselves are written
  [/\\d?frac\s*\{(\d+)\}\s*\{(\d+)\}/g, " $1/$2 "],
  [/\\frac\s*\{(\d+|[a-z])\}\s*\{(\d+|[a-z](?:\^\d)?)\}/g, " $1/$2 "],
  [/\\frac\s*\{(\d*)\s*(?:\\pi|π)\}\s*\{(\d+)\}/g, " $1π/$2 "],
  [/\\pi\b|\bpi\b/g, "π"],
  [/\\d?frac\s*\{(\d+)\}\s*\{\s*\\sqrt\s*\{(\d+)\}\s*\}/g, " $1/√$2 "],
  [/\\sqrt\s*\{(\d+)\}/g, "√$1"],
  [/\\leq?(?![a-z])|<=/g, "≤"],
  [/\\geq?(?![a-z])|>=/g, "≥"],
  [/\^\s*\{\s*-\s*1\s*\}|⁻¹/g, "^-1"],
  [/\\[dt]?binom\s*\{(\d+)\}\s*\{(\d+)\}/g, " $1 choose $2 "],
  [/\\overline\s*\{(\d+)\}/g, "~$1"],
  [/\\pmod\s*\{?(\d+)\}?/g, " mod $1"],
  [/\\text\s*\{([^}]*)\}/g, "$1"],
  [/\\(times|cdot)/g, "*"],
  [/\\div/g, "÷"],
  [/\\[lc]?dots/g, "…"],
  [/\\%/g, "%"],
  [/\\d?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, " ($1)/($2) "],
  // 3^{x+2}
  [/\^\s*\{\s*([a-z])\s*([-+])\s*(\d+)\s*\}/g, "^($1$2$3)"],
  [/[$\\{}]/g, ""],
  // Symbols
  [/[×✕✖·•∙]/g, "*"],
  [/[−–—]/g, "-"],
  [/⁄/g, "/"],
  [/²/g, "^2"],
  [/³/g, "^3"],
  [/\*\*/g, "^"],
  [/\.{3,}|\. \. \./g, "…"],
  [/[’'"]/g, ""],
  // Words
  [/\b(multiplied by|times)\b/g, "*"],
  [/\bdivided by\b/g, "÷"],
  [/\bplus\b/g, "+"],
  [/\bminus\b/g, "-"],
  [/\bsquared\b/g, "^2"],
  [/\bcubed\b/g, "^3"],
  [/\bto the power( of)?\b/g, "^"],
  [/\bto the (\d+)(st|nd|rd|th)( power)?\b/g, "^$1"],
  [/\bper ?cent\b/g, "%"],
  [/([\d!])\s*x\s*(?=[\d(.])/g, "$1*"],
  [/([)|])\s*x\s*(?=[\d(.])/g, "$1*"],
  [/([\d)|])\s+x\s+(?=\|)/g, "$1*"],
];

const tidy = (text: string) => {
  let out = text.toLowerCase().replace(/[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g, (c) => ` ${FRACTIONS[c]} `);
  for (const [from, to] of WORDS) out = out.replace(from, to);
  return out
    .replace(/^(\s*(what|whats|is|are|find|solve|calculate|compute|evaluate|how do (you|i) do|the)\b)+(?!\s*\d+\s*(prime|divisible))/, "")
    .replace(/\s+/g, " ")
    // "5!" is a factorial, and "help!" is not.
    .replace(/(?:[\s=?.]|(?<![\d) ])!)+$/, "")
    .trim();
};

// ---------- Numbers ----------

const DECIMAL = "\\d+\\.\\d*(?:~\\d+)?|\\.\\d*(?:~\\d+)?|\\d+";
const NUMBER = `(?:\\d+ \\d+/\\d+|\\d+/\\d+|${DECIMAL})`;

interface Written {
  value: Num;
  shown: string;
}

const readNumber = (text: string): Written | null => {
  const mixed = /^(?:(\d+) )?(\d+)\/(\d+)$/.exec(text);
  if (mixed) {
    const [, front = "", top, bottom] = mixed;
    if (/^0+$/.test(bottom)) return null;
    return {
      value: whole(front || 0).add(new Num(BigInt(top), BigInt(bottom))),
      shown: `${front}{${top}/${bottom}}`,
    };
  }
  const decimal = /^(\d*)(?:\.(\d*)(?:~(\d+))?)?$/.exec(text);
  if (!decimal || !/\d/.test(text)) return null;
  const [, front, digits = "", repeating] = decimal;
  let value = new Num(BigInt((front || "0") + digits), 10n ** BigInt(digits.length));
  if (repeating)
    value = value.add(
      new Num(BigInt(repeating), 10n ** BigInt(digits.length) * (10n ** BigInt(repeating.length) - 1n)),
    );
  return {
    value,
    shown: repeating ? `${front}{.${digits}~${repeating}}` : digits ? `${front}.${digits}` : front,
  };
};

const readSigned = (text: string) => {
  const value = readNumber(text.replace("-", ""))?.value;
  return !value ? null : text.startsWith("-") ? whole(0).sub(value) : value;
};

/** `.333…` and `0.1666...` are how people type repeating decimals. */
const findRepeating = (text: string) =>
  text.replace(/(\d*\.\d*?)(\d+?)\2+…/g, "$1~$2");

const listOf = (text: string) => (text.match(/\d+/g) ?? []).map(whole);
const isList = (text: string) => /^[\s(]*\d+(?:(?:\s*,\s*(?:and )?|\s*&\s*|\s+and\s+|\s+)\d+)+[\s)]*$/.test(text);

// ---------- Roman numerals ----------

const ROMAN: [number, string][] = [
  [1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"],
  [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"],
];
const readRoman = (text: string): number | null => {
  let rest = text;
  let total = 0;
  for (const [value, letters] of ROMAN)
    while (rest.startsWith(letters)) {
      total += value;
      rest = rest.slice(letters.length);
    }
  if (rest || !total || total > 3999) return null;
  let left = total;
  let proper = "";
  for (const [value, letters] of ROMAN)
    while (left >= value) {
      proper += letters;
      left -= value;
    }
  return proper === text ? total : null;
};

// ---------- Questions in words ----------

const SIDES: Record<string, number> = {
  triangular: 3, triangle: 3, square: 4, pentagonal: 5, hexagonal: 6, heptagonal: 7,
  octagonal: 8, nonagonal: 9, decagonal: 10,
};

const inBase = (digits: string, base: number) =>
  base >= 2 && base <= 10 && [...digits].every((digit) => Number(digit) < base);

// ---------- Units ----------

const PREFIXES: [string, string, number][] = [
  ["milli", "m", 1], ["centi", "c", 10], ["deci", "d", 100], ["", "", 1000],
  ["deka", "da", 10000], ["hecto", "h", 100000], ["kilo", "k", 1000000],
];
const metric = (unit: string, letter: string): [string, number][] =>
  PREFIXES.map(([prefix, short, size]) => [`${prefix}${unit}|${prefix}${unit}s|${short}${letter}`, size]);

/** Names for a unit, and how many of the smallest one in its list it holds. */
const MEASURES: [string, number][][] = [
  [["inch|inches|in", 1], ["foot|feet|ft", 12], ["yard|yards|yd|yds", 36], ["mile|miles|mi", 63360]],
  [["ounce|ounces|oz", 1], ["pound|pounds|lb|lbs", 16], ["ton|tons", 32000]],
  [
    ["fluid ounce|fluid ounces|fl oz", 1], ["cup|cups", 8], ["pint|pints|pt", 16],
    ["quart|quarts|qt", 32], ["gallon|gallons|gal", 128],
  ],
  [
    ["second|seconds|sec|secs", 1], ["minute|minutes|min|mins", 60], ["hour|hours|hr|hrs", 3600],
    ["day|days", 86400], ["week|weeks", 604800],
  ],
  metric("meter", "m"),
  metric("gram", "g"),
  metric("liter", "l"),
  // Not in the list with days, because a month has no fixed number of them.
  [["month|months", 1], ["year|years|yr|yrs", 12]],
];
const POWERS: Record<string, number> = { square: 2, sq: 2, cubic: 3, cu: 3, "^2": 2, "^3": 3 };
/** Only lengths can be squared or cubed. */
const LENGTHS = [MEASURES[0], MEASURES[4]];

const names = (lists: [string, number][][]) =>
  lists.flat().flatMap(([all]) => all.split("|")).sort((a, b) => b.length - a.length).join("|");
const UNIT = `(?:(?:square|sq|cubic|cu)\\.? (?:${names(LENGTHS)})\\b|(?:${names(LENGTHS)})\\^[23]|(?:${names(MEASURES)})\\b)`;

interface Unit {
  /** Units with the same kind can be changed into each other. */
  kind: string;
  size: Num;
}
const readUnit = (text: string): Unit | null => {
  const m = /^(?:(square|sq|cubic|cu)\.? )?([a-z ]+)(\^[23])?$/.exec(text);
  if (!m) return null;
  const power = POWERS[m[1] ?? m[3]] ?? 1;
  for (const [i, list] of MEASURES.entries())
    for (const [all, size] of list)
      if (all.split("|").includes(m[2]))
        return { kind: `${i}^${power}`, size: whole(size).pow(whole(power)) };
  return null;
};

const MPH = "(?:mph|miles (?:per|an|a) hour)";
const FPS = "(?:fps|ft/s|ft/sec|feet (?:per|a) second)";

/** `to_smaller(5, 12)` is 5 feet in inches, and `to_bigger(60, 12)` is 60 inches in feet. */
const changeUnit = (
  amount: string, from: string, to: string, more?: string, moreUnit?: string,
): Reading | null => {
  const number = readNumber(amount);
  const [a, b] = [readUnit(from), readUnit(to)];
  if (!number || !a || !b || a.kind !== b.kind || a.size.cmp(b.size) === 0) return null;
  const times = a.size.div(b.size);
  const shown = `${number.shown} ${from}${more ? ` ${more} ${moreUnit}` : ""} in ${to}`;
  if (more && moreUnit) {
    const c = readUnit(moreUnit);
    if (c?.kind !== a.kind || c.size.cmp(b.size) !== 0 || !times.isInteger) return null;
    return { question: ask("two_units", number.value, times, whole(more)), shown };
  }
  if (times.isInteger) return { question: ask("to_smaller", number.value, times), shown };
  const parts = b.size.div(a.size);
  return { question: ask(parts.isInteger ? "to_bigger" : "change_unit", number.value, parts), shown };
};

const DOZENS: Record<string, number> = { dozen: 12, dozens: 12, gross: 144 };
/** Also `to_smaller` and `to_bigger`: 5 dozen are `to_smaller(5, 12)`. */
const changeDozens = (amount: string, from: string, to: string): Reading | null => {
  const [a, b] = [from, to].map((name) => DOZENS[name] ?? 1);
  if (a === b) return null;
  return {
    question: ask(a > b ? "to_smaller" : "to_bigger", whole(amount), whole(a > b ? a / b : b / a)),
    shown: `${amount} ${from} in ${to}`,
  };
};

// ---------- Shapes ----------

const SHAPES: Record<string, string> = {
  square: "square", rectangle: "rectangle", triangle: "triangle", trapezoid: "trapezoid",
  rhombus: "rhombus", circle: "circle", cube: "cube", box: "box", "rectangular prism": "box",
  "rectangular box": "box", cylinder: "cylinder", cone: "cone", sphere: "sphere",
};
const MEASURED: Record<string, string> = {
  "surface area": "surface", "lateral area": "lateral", "lateral surface area": "lateral", area: "area", perimeter: "perimeter", circumference: "circumference",
  volume: "volume", radius: "radius", diameter: "diameter", base: "base", height: "height",
  diagonal: "diagonal", side: "side", edge: "side", length: "side", width: "side",
};
const MEASURED_NAMES = Object.keys(MEASURED).join("|");
const GIVEN = new RegExp(`\\b(${MEASURED_NAMES})s?\\b|(${NUMBER})`, "g");

/** The kind names what is given: `triangle_area_base_height(8, 5)`, `rectangle_perimeter_area_side(96, 12)`. */
const readShape = (wanted: string, shape: string, rest: string): Reading | null => {
  const given: { name: string; number: Written }[] = [];
  let name = "side";
  // "... is kπ sq ft. What is k?" gives nothing more about the shape.
  for (const m of rest.replace(/\b(?:is|=) ?[a-z] ?π.*$/, "").matchAll(GIVEN)) {
    if (m[1]) name = MEASURED[m[1]];
    else {
      const number = readNumber(m[2]);
      if (!number) return null;
      given.push({ name, number });
    }
  }
  if (!given.length || given.length > 3) return null;
  const order = Object.values(MEASURED);
  given.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  const kind = [SHAPES[shape], MEASURED[wanted], ...given.map((x) => x.name)].join("_");
  const words = given.map((x) => `${x.name === "surface" ? "surface area" : x.name} ${x.number.shown}`);
  return {
    question: ask(kind, ...given.map((x) => x.number.value)),
    shown: `${wanted} of a ${shape} with ${words.join(", ")}`,
  };
};

/** What the name of a solid says: `solid_prism(8)` has a base with 8 sides, `solid_regular(20)` has 20 faces, and a cube is `solid_cube(4)`. */
const BASES: Record<string, number> = { ...SIDES, rectangular: 4, dodecagonal: 12 };
const REGULAR: Record<string, number> = { tetrahedron: 4, octahedron: 8, dodecahedron: 12, icosahedron: 20 };
const readSolid = (wanted: string, name: string): Reading | null => {
  const shown = `${wanted} of a ${name}`;
  if (name === "cube") return { question: ask("solid_cube", whole(4)), shown };
  const [, regular] = /^(?:regular )?(\w+hedron)$/.exec(name) ?? [];
  if (regular) return REGULAR[regular] ? { question: ask("solid_regular", whole(REGULAR[regular])), shown } : null;
  const [, base, kind] = /^(\w+) (prism|pyramid)$/.exec(name) ?? [];
  return BASES[base] ? { question: ask(`solid_${kind}`, whole(BASES[base])), shown } : null;
};

// ---------- Angles ----------

const POLYGONS: Record<string, number> = {
  triangle: 3, quadrilateral: 4, pentagon: 5, hexagon: 6, heptagon: 7, octagon: 8, nonagon: 9,
  decagon: 10, dodecagon: 12,
};
/** Finds "octagon", "15-sided polygon" or "polygon with 15 sides". */
const readSides = (text: string): number | null => {
  const sides = /\b(\d+)(?: |-)?(?:sides|sided)\b/.exec(text);
  if (sides) return +sides[1] > 2 ? +sides[1] : null;
  const name = Object.keys(POLYGONS).find((x) => new RegExp(`\\b${x}s?\\b`).test(text));
  return name ? POLYGONS[name] : null;
};

const readPolygon = (text: string): Reading | null => {
  const outside = /\bexterior angles?\b/.test(text);
  const angle = /\b(\d+) ?(?:°|degrees?)/.exec(text);
  if (angle && /how many sides|number of sides/.test(text)) {
    const kind = outside ? "polygon_sides" : "polygon_sides_inside";
    return +angle[1] > 0 && +angle[1] < 180
      ? { question: ask(kind, whole(angle[1])), shown: `regular polygon with ${outside ? "exterior" : "interior"} angles of ${angle[1]}°` }
      : null;
  }
  const n = readSides(text);
  if (!n || angle) return null;
  const [kind, wanted] = /\bdiagonals?\b/.test(text)
    ? ["polygon_diagonals", "diagonals"]
    : outside
      ? ["polygon_outside", "each exterior angle"]
      : /\b(?:each|one|regular)\b/.test(text) && !/\b(?:sum|total|add)\b/.test(text)
        ? ["polygon_inside", "each interior angle"]
        : ["polygon_total", "sum of the interior angles"];
  return { question: ask(kind, whole(n)), shown: `${wanted} of a polygon with ${n} sides` };
};

const readAngles = (text: string): Reading | null => {
  const numbers = (text.match(/\d+/g) ?? []).map(whole);
  const [a, b] = numbers;
  if (!a) return null;
  const names = numbers.map((x) => `${x.format()}°`);
  if (/\btriangle\b/.test(text)) {
    if (/\bratio\b/.test(text))
      return numbers.length === 3 && numbers.every((x) => x.num)
        ? {
            question: ask("angle_ratio", ...numbers),
            shown: `triangle with angles in the ratio ${numbers.map((x) => x.format()).join(":")}`,
          }
        : null;
    return numbers.length === 2 && a.add(b).cmp(whole(180)) < 0
      ? { question: ask("third_angle", a, b), shown: `third angle of a triangle with ${names.join(" and ")}` }
      : null;
  }
  if (numbers.length !== 1) return null;
  const both = /supplement.*complement/.test(text);
  const complement = !both && /complement/.test(text);
  if (a.cmp(whole(both || complement ? 90 : 180)) >= 0) return null;
  const kind = both ? "supplement_complement" : complement ? "complement" : "supplement";
  return {
    question: ask(kind, a),
    shown: `${both ? "supplement of the complement" : kind} of ${names[0]}`,
  };
};

// ---------- Counting and chance ----------

const chooses = (n: string, k: string): Reading | null =>
  +k > 0 && +k <= +n
    ? { question: ask("choose", whole(n), whole(k)), shown: `ways to choose ${k} of ${n}` }
    : null;
const arranges = (n: string, k: number): Reading | null =>
  k > 0 && k <= +n
    ? { question: ask("arrange", whole(n), whole(k)), shown: `ways to put ${k} of ${n} in order` }
    : null;

/** Cards of each kind in a deck of 52. */
const CARDS: [RegExp, number][] = [
  [/\bace of (?:spades|hearts|diamonds|clubs)\b/, 1],
  [/\b(?:red|black) (?:ace|king|queen|jack|\d+)\b/, 2],
  [/\b(?:jack, queen,? or king|face card)\b/, 12],
  [/\b(?:ace|king|queen|jack)\b/, 4],
  [/\b(?:red|black)\b/, 26],
  [/\b(?:hearts?|spades?|diamonds?|clubs?)\b/, 13],
];

/** `chance(5, 36)` is 5 of 36, and `odds(3, 5)` is 3 to 5. */
const readChance = (text: string): Reading | null => {
  const dice = /\bdice\b.*\b(?:add(?:s|ing)? (?:up )?to|sum (?:of|is)|total (?:of|is)) ?(\d+)|\bsum of (\d+)\b.*\bdice\b/.exec(text);
  if (dice) {
    const sum = dice[1] ?? dice[2];
    return +sum >= 2 && +sum <= 12 && !/\b(?:3|three|4|four) dice\b/.test(text)
      ? { question: ask("dice", whole(sum)), shown: `chance that two dice add to ${sum}` }
      : null;
  }
  const coins = /\b(\d) coins?\b.*?\b(?:exactly )?(\d) (?:heads?|tails?)\b/.exec(text);
  if (coins)
    return +coins[2] <= +coins[1]
      ? {
          question: ask("coins", whole(coins[1]), whole(coins[2])),
          shown: `chance of exactly ${coins[2]} heads with ${coins[1]} coins`,
        }
      : null;
  const bag = /\b(\d+) ([a-z]+) (?:marbles? )?and (\d+) ([a-z]+) (?:marbles?|balls?)\b.*\b(\2|\4)\b/.exec(text);
  if (bag) {
    const [, a, color, b, other, wanted] = bag;
    const parts = wanted === color ? [a, b] : [b, a];
    return color === other || parts.every((x) => +x === 0)
      ? null
      : { question: ask("bag", ...parts.map(whole)), shown: `chance of ${wanted} from ${a} ${color} and ${b} ${other}` };
  }
  if (/\bcards?\b|\bdeck\b/.test(text)) {
    // "one card" is how many are drawn, not which.
    const found = CARDS.find(([pattern]) => pattern.test(text));
    return found && !/\b(?:two|2|three|3) cards\b/.test(text)
      ? { question: ask("card", whole(found[1])), shown: `chance of drawing: ${found[0].exec(text)?.[0] ?? ""}` }
      : null;
  }
  return null;
};

// ---------- Averages ----------

const readMean = (text: string): Reading | null => {
  const special = /\b(geometric|harmonic) (?:mean|average) (?:of |for )?(\d+)(?: and | ?, ?| )(\d+)$/.exec(text);
  if (special) {
    const [, kind, a, b] = special;
    return +a && +b
      ? { question: ask(`${kind}_mean`, whole(a), whole(b)), shown: `${kind} mean of ${a} and ${b}` }
      : null;
  }
  const missing = /\b(?:mean|average) of ([\d, ]+?),? (?:and )?([a-z]) (?:is|=) (\d+)\b/.exec(text);
  if (missing) {
    const known = listOf(missing[1]);
    return {
      question: ask("mean_missing", whole(missing[3]), whole(known.length), known.reduce((x, y) => x.add(y), whole(0))),
      shown: `the mean of ${[...known.map((x) => x.format()), missing[2]].join(", ")} is ${missing[3]}`,
    };
  }
  const [, list] = /^(?:arithmetic )?(?:mean|average) (?:of |for )?(.+)$/.exec(text) ?? [];
  if (!list || !isList(list)) return null;
  const numbers = listOf(list);
  return {
    question: ask("mean", whole(numbers.length), numbers.reduce((x, y) => x.add(y), whole(0))),
    shown: `mean of ${numbers.map((x) => x.format()).join(", ")}`,
  };
};

// ---------- Long sums ----------

/** `telescope(1, 2, 7)` is 1/(1×3) + 1/(3×5) + 1/(5×7). */
const readTelescope = (text: string): Reading | null => {
  const [start, end] = text.split("…");
  const bottoms = [...start.matchAll(/\/(\d+)/g)].map((m) => +m[1]);
  const last = end ? +(/\/(\d+)/.exec(end)?.[1] ?? 0) : bottoms[bottoms.length - 1];
  if (Math.max(...bottoms, last) > 1e6) return null;
  for (let a = 1; a * a < bottoms[0]; a++) {
    const step = bottoms[0] / a - a;
    if (!Number.isInteger(step)) continue;
    const at = (i: number) => a + i * step;
    if (bottoms.some((bottom, i) => bottom !== at(i) * at(i + 1))) continue;
    let i = bottoms.length - 1;
    while (at(i) * at(i + 1) < last) i++;
    if (at(i) * at(i + 1) !== last) return null;
    const terms = bottoms.map((bottom) => `{1/${bottom}}`);
    if (end) terms.push("…", `{1/${last}}`);
    return { question: ask("telescope", ...[a, step, at(i + 1)].map(whole)), shown: terms.join(" + ") };
  }
  return null;
};

/** `endless(8, 1/2)` is 8 + 4 + 2 + … without an end. */
const readEndless = (text: string): Reading | null => {
  const terms = [...text.matchAll(new RegExp(`([-+]?) *(${NUMBER})`, "g"))].map((m) => {
    const number = readNumber(m[2]);
    return number && { value: m[1] === "-" ? number.value.neg() : number.value, shown: number.shown };
  });
  const [first, second] = terms;
  if (!first?.value.num || !second) return null;
  const ratio = second.value.div(first.value);
  if (!ratio.num || ratio.abs().cmp(whole(1)) >= 0) return null;
  if (terms.some((x, i) => i > 0 && x?.value.cmp((terms[i - 1]?.value ?? ZERO).mul(ratio)) !== 0)) return null;
  const sign = (i: number) => (ratio.num < 0n && i % 2 ? "−" : "+");
  return {
    question: ask("endless", first.value, ratio),
    shown: `${terms.map((x, i) => (i ? `${sign(i)} ` : "") + (x?.shown ?? "")).join(" ")} ${sign(terms.length)} …`,
  };
};

/** `fibonacci_series(3, 4, 47, 76)` is 3 + 4 + 7 + 11 + … + 47 + 76, where each number is the sum of the two before it. */
const readFibonacci = (text: string): Reading | null => {
  const [start, end] = text.split("…").map((x) => (x.match(/\d+/g) ?? []).map(BigInt));
  const last = end[end.length - 1];
  const terms = [...start];
  // Three numbers can also be the start of another list.
  if (terms.length < 4 || !terms[1] || terms.some((x, i) => i > 1 && x !== terms[i - 1] + terms[i - 2])) return null;
  while (terms[terms.length - 1] < last) terms.push(terms[terms.length - 1] + terms[terms.length - 2]);
  const [y, z] = terms.slice(-2);
  if (z !== last || terms.length <= start.length || (end.length > 1 && end[0] !== y)) return null;
  return {
    question: ask("fibonacci_series", ...[start[0], start[1], y, z].map((x) => new Num(x))),
    shown: `${start.join(" + ")} + … + ${end.join(" + ")}`,
  };
};

// ---------- Distances ----------

/** `absolute(2, -14, 8)` is |2x − 14| = 8, and `absolute_integers(2, -14, 8, 1)` is |2x − 14| ≤ 8, without the 1 for <. */
const readAbsolute = (inside: string, sign: string, size: string): Reading | null => {
  const curve = readCurve(inside);
  if (!curve?.[1].num || curve[2].num) return null;
  const parts = [curve[1], curve[0], whole(size)];
  return {
    question: sign === "=" ? ask("absolute", ...parts) : ask("absolute_integers", ...parts, whole(sign === "≤" ? 1 : 0)),
    shown: `|${showCurve(inside)}| ${sign} ${size}`,
  };
};

/** `alternating(1, 2, 25)` is 1 − 2 + 3 − 4 + … + 25. */
const readAlternating = (text: string): Reading | null => {
  const [start, end] = text.split("…");
  const terms = (start.match(/[-+]? ?\d+/g) ?? []).map((x) => +x.replace(/[+ ]/g, ""));
  const last = +end.replace(/[+ ]/g, "");
  const step = -terms[1] - terms[0];
  const at = (i: number) => (terms[0] + i * step) * (i % 2 ? -1 : 1);
  if (step <= 0 || terms.some((x, i) => x !== at(i))) return null;
  const count = (Math.abs(last) - terms[0]) / step;
  if (!Number.isInteger(count) || count < terms.length || at(count) !== last) return null;
  const shown = [terms[0], ...terms.slice(1).map((x) => `${x < 0 ? "−" : "+"} ${Math.abs(x)}`)];
  return {
    question: ask("alternating", ...[terms[0], terms[0] + step, Math.abs(last)].map(whole)),
    shown: `${shown.join(" ")} ${terms.length % 2 ? "−" : "+"} … ${last < 0 ? "−" : "+"} ${Math.abs(last)}`,
  };
};

type Reader = [RegExp, (m: RegExpExecArray, typed: string) => Reading | null];

// ---------- Right triangles ----------

/** `equilateral_perimeter(24)` asks for the area. */
const readEquilateral = (text: string): Reading | null => {
  const given = [...text.matchAll(/\b(side|perimeter|height)s?\b[^\d]*?(\d+)/g)];
  if (given.length !== 1 || !/\barea\b/.test(text)) return null;
  const [, name, size] = given[0];
  return {
    question: ask(`equilateral_${name}`, whole(size)),
    shown: `area of an equilateral triangle with ${name} ${size}`,
  };
};

/** The kind says what is given: `right_triangle_leg_hypotenuse(10, 26)`. */
const readRightTriangle = (text: string): Reading | null => {
  const special = /\b(45|30)[- :,°]+(45|60)[- :,°]+90\b/.exec(text);
  if (special) {
    const [, small, middle] = special;
    if ((small === "45") !== (middle === "45")) return null;
    return { question: ask("special_triangle", whole(small)), shown: `a ${small}-${middle}-90 triangle` };
  }
  const apart = /\b(?:leg|side)s? (?:of |is |= ?)?(\d+)\b.*(?:\b1 apart|\bone apart|consecutive|in a row)/.exec(text);
  if (apart)
    return {
      question: ask("right_triangle_apart", whole(apart[1])),
      shown: `right triangle with a leg of ${apart[1]}, and the other two sides 1 apart`,
    };
  const given: { name: string; number: Written }[] = [];
  let name = "leg";
  for (const m of text.matchAll(new RegExp(`\\b(hypotenuse|legs?|sides?)\\b|(${NUMBER})`, "g"))) {
    if (m[1]) name = m[1] === "hypotenuse" ? "hypotenuse" : "leg";
    else if (/\d/.test(m[2])) {
      const number = readNumber(m[2]);
      if (!number) return null;
      given.push({ name, number });
    }
  }
  if (given.length !== 2) return null;
  // "leg" comes after "hypotenuse", whichever was typed first.
  given.sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0));
  return {
    question: ask(["right_triangle", ...given.map((x) => x.name)].join("_"), ...given.map((x) => x.number.value)),
    shown: `right triangle with ${given.map((x) => `${x.name} ${x.number.shown}`).join(", ")}`,
  };
};

// ---------- Points and lines ----------

const POINT = "\\(\\s*(-?\\d+)\\s*,\\s*(-?\\d+)\\s*\\)";
const POINTS = new RegExp(`${POINT}.*?${POINT}`);
const minus = (text: string) => text.replace(/-/g, "−");

const readPoints = (text: string): Reading | null => {
  const m = POINTS.exec(text);
  if (!m) return null;
  const [, a, b, c, d] = m;
  // "The midpoint of (1, 2) and (h, k) is (3, 4)."
  const isEnd = /midpoint/.test(text) && /\(h ?, ?k\) is/.test(text);
  const [, word] = /\b(slope|midpoint|distance|far)\b/.exec(text) ?? [];
  const kind = isEnd ? "midpoint_end" : word === "far" ? "distance" : word ?? "points";
  const [from, to] = [`(${minus(a)}, ${minus(b)})`, `(${minus(c)}, ${minus(d)})`];
  return {
    question: ask(kind, ...[a, b, c, d].map(whole)),
    shown: isEnd
      ? `one end ${from}, midpoint ${to}`
      : kind === "points"
        ? `${from} and ${to}`
        : kind === "midpoint"
          ? `midpoint of ${from} and ${to}`
          : `${kind} from ${from} to ${to}`,
  };
};

/** `line(3, -4, 24)` is the line 3x − 4y = 24. */
const readLine = (text: string): Reading | null => {
  const m = /(?:^| )(-? ?\d*) ?x ?([+-]) ?(\d*) ?y ?= ?(-?\d+)$/.exec(text);
  if (!m) return null;
  const count = (digits: string) => whole(digits.replace(/ /g, "").replace(/^(-?)$/, "$11"));
  const [a, b] = [count(m[1]), count(m[2] === "-" ? `-${m[3]}` : m[3])];
  return {
    question: ask("line", a, b, whole(m[4])),
    shown: minus(`${m[1]}x ${m[2]} ${m[3]}y = ${m[4]}`),
  };
};

// ---------- Equations ----------

/** The numbers in c + bx + ax², in that order. */
type Curve = [Num, Num, Num];
const ZERO = whole(0);
const plusCurve = (a: Curve, b: Curve) => a.map((x, i) => x.add(b[i])) as Curve;
const timesCurve = (a: Curve, b: Curve): Curve | null => {
  const out = Array.from({ length: 5 }, () => ZERO);
  a.forEach((x, i) => b.forEach((y, j) => (out[i + j] = out[i + j].add(x.mul(y)))));
  return out[3].num || out[4].num ? null : [out[0], out[1], out[2]];
};
const constant = (n: Num): Curve => [n, ZERO, ZERO];

/** Reads "3(x - 4)", "x/4 + 3" or "x^2 + 6x + 9". */
const readCurve = (text: string, letter = "x"): Curve | null => {
  const tokens = text.replace(/ /g, "").match(/\d+|./g) ?? [];
  let at = 0;
  const atom = (): Curve | null => {
    const token = tokens[at++] ?? "";
    if (/^\d/.test(token)) return constant(whole(token));
    if (token === letter) return [ZERO, whole(1), ZERO];
    if (token !== "(") return null;
    const inside = sum();
    return tokens[at++] === ")" ? inside : null;
  };
  const power = (): Curve | null => {
    const base = atom();
    if (!base || tokens[at] !== "^") return base;
    at++;
    return tokens[at++] === "2" ? timesCurve(base, base) : null;
  };
  const product = (): Curve | null => {
    let left = power();
    while (left && at < tokens.length && !/^[-+)]$/.test(tokens[at])) {
      const sign = /^[*/÷]$/.test(tokens[at]) ? tokens[at++] : "*";
      let right = power();
      if (right && sign !== "*") {
        if (right[1].num || right[2].num || !right[0].num) return null;
        right = constant(whole(1).div(right[0]));
      }
      left = right && timesCurve(left, right);
    }
    return left;
  };
  const sum = (): Curve | null => {
    let left: Curve | null = constant(ZERO);
    let sign = tokens[at] === "-" ? (at++, -1) : 1;
    for (;;) {
      const right: Curve | null = product();
      left = left && right && plusCurve(left, sign < 0 ? (right.map((x) => x.neg()) as Curve) : right);
      if (!left || !/^[-+]$/.test(tokens[at] ?? "")) return left;
      sign = tokens[at++] === "-" ? -1 : 1;
    }
  };
  const result = sum();
  return at === tokens.length ? result : null;
};

const showCurve = (text: string) =>
  minus(text.trim().replace(/\s*([-+<>≤≥=])\s*/g, (_, sign, i) => (i ? ` ${sign} ` : sign)))
    .replace(/\( − /g, "(−")
    .replace(/(\d+|[a-z])\/(\d+|[a-z])/g, "{$1/$2}");

const readQuadratic = (text: string): Reading | null => {
  const m = /((?:[-(\dx][-+\dx^() ]*)?x ?\^ ?2[-+\dxk ]*)/.exec(text);
  if (!m || !/= ?0|root|discriminant|zero|solution/.test(text)) return null;
  const source = m[1].trim();
  const free = /^(.*x.*?)\+ ?k$/.exec(source);
  const curve = readCurve(free ? free[1] : source);
  if (!curve?.[2].num) return null;
  const [c, b, a] = curve;
  const shown = `${showCurve(source)}${/= ?0/.test(text) ? " = 0" : ""}`;
  return free
    ? { question: ask("quadratic_k", a, b), shown }
    : { question: ask("quadratic", a, b, c), shown };
};

const readFunction = (text: string): Reading | null => {
  const m = /^(?:if )?f\(x\) ?= ?([^=]+?)(?:,? (?:and )?g\(x\) ?= ?([^=]+?))?,? ?(?:then |what is |find )*(?:f(\^-1)?\((-?\d+)\)|f\(g\((-?\d+)\)\))$/.exec(text);
  if (!m) return null;
  const [, f, g, inverse, at, inner] = m;
  const curve = readCurve(f);
  if (!curve) return null;
  const [c, b, a] = curve;
  const start = `f(x) = ${showCurve(f)}`;
  if (inner !== undefined) {
    const second = g ? readCurve(g) : null;
    if (!second) return null;
    const x = whole(inner);
    return {
      question: ask("function_in_function", x, second[0].add(second[1].mul(x)).add(second[2].mul(x).mul(x))),
      shown: `${start}, g(x) = ${showCurve(g)}, f(g(${minus(inner)}))`,
    };
  }
  if (inverse)
    return a.num || !b.num
      ? null
      : { question: ask("inverse", b, c, whole(at)), shown: `inverse of ${start}, at ${minus(at)}` };
  return { question: ask("function", a, b, c, whole(at)), shown: `${start}, f(${minus(at)})` };
};

/** `vertex(2, -12, 5)` is the vertex of y = 2x² − 12x + 5. */
const readVertex = (text: string): Reading | null => {
  const [, source] = /(?:y|f\(x\)) ?= ?([-+\dx^() ]*x[-+\dx^() ]*?)(?: (?:is|at)\b.*)?$/.exec(text) ?? [];
  const curve = source ? readCurve(source) : null;
  if (!curve?.[2].num) return null;
  return { question: ask("vertex", curve[2], curve[1], curve[0]), shown: `vertex of y = ${showCurve(source)}` };
};

/** `between(-33, 4, -9, 55, 0, 1)` is −33 < 4x − 9 ≤ 55. The last two are 1 where equal is allowed. */
const readBetween = (text: string): Reading | null => {
  const m = /(-?\d+) ?([<≤]) ?([-+\dx ]*x[-+\dx ]*?) ?([<≤]) ?(-?\d+)/.exec(text);
  const curve = m && readCurve(m[3]);
  if (!m || !curve?.[1].num || curve[2].num) return null;
  const same = [m[2], m[4]].map((sign) => whole(sign === "≤" ? 1 : 0));
  return {
    question: ask("between", whole(m[1]), curve[1], curve[0], whole(m[5]), ...same),
    shown: `${minus(m[1])} ${m[2]} ${showCurve(m[3])} ${m[4]} ${minus(m[5])}`,
  };
};

// ---------- Letters with powers ----------

const MONOMIAL = "(\\d*) ?([a-z])(?:\\^(\\d+))? ?([a-z])(?:\\^(\\d+))?";
/** The number in front and the two powers: 3a²b is 3, 2 and 1. */
const monomial = (m: RegExpExecArray, at: number) => [m[at], m[at + 2], m[at + 4]].map((x) => whole(x || 1));
/** With a space, because "a^2b" would draw 2b as the power. */
const showLetters = ([n, a, p, b, q]: string[]) => `${n}${a}${p ? `^${p} ` : ""}${b}${q ? `^${q}` : ""}`;
const LETTER_POWER = new RegExp(`^\\(${MONOMIAL}\\) ?\\^ ?(\\d+)$`);
const LETTER_PRODUCT = new RegExp(`^\\(?${MONOMIAL}\\)? ?([*÷/])? ?\\(?${MONOMIAL}\\)?$`);

/** `letters_power(3, 2, 1, 3)` is (3a²b)³, and `letters_times(3, 2, 1, 4, 1, 3)` is 3a²b × 4ab³. */
const readLetters = (typed: string): Reading | null => {
  const text = typed.replace(/^(?:which is |equal to |simplify )+/, "");
  const power = LETTER_POWER.exec(text);
  if (power && power[2] !== power[4])
    return {
      question: ask("letters_power", ...monomial(power, 1), whole(power[6])),
      shown: `(${showLetters(power.slice(1, 6))})^${power[6]}`,
    };
  const m = LETTER_PRODUCT.exec(text);
  if (!m || m[2] === m[4] || m[2] !== m[8] || m[4] !== m[10]) return null;
  const divide = m[6] === "÷" || m[6] === "/";
  const [left, right] = [m.slice(1, 6), m.slice(7, 12)].map(showLetters);
  return {
    question: ask(divide ? "letters_divide" : "letters_times", ...monomial(m, 1), ...monomial(m, 7)),
    shown: `(${left}) ${divide ? "÷" : "×"} (${right})`,
  };
};

// ---------- Coins ----------

const COINS: [string, number][] = [["quarter", 25], ["dime", 10], ["nickel", 5], ["penn", 1]];
/** `coins(13, 33, 17, 55)` is quarters, dimes, nickels and pennies. */
const readCoins = (text: string): Reading | null => {
  const make = /how many (quarter|dime|nickel|penn)\w* (?:make|are in|are there in) (\d*\.?\d+)(?: dollars)?$/.exec(text);
  if (make) {
    const amount = readNumber(make[2]);
    const [name, cents] = COINS.find(([x]) => x === make[1]) ?? COINS[0];
    return amount && {
      question: ask("coins_in", amount.value, whole(cents)),
      shown: `how many ${name === "penn" ? "pennies" : `${name}s`} make ${make[2]} dollars`,
    };
  }
  const counts = COINS.map(([name]) => new RegExp(`(\\d+) ${name}`).exec(text)?.[1] ?? "0");
  if (counts.every((x) => !+x) || text.match(/\d+/g)?.length !== counts.filter((x) => +x).length) return null;
  const words = COINS.flatMap(([name], i) =>
    +counts[i] ? `${counts[i]} ${name === "penn" ? "pennies" : `${name}s`}` : []);
  return { question: ask("coins", ...counts.map(whole)), shown: words.join(", ") };
};

const FLIPPED: Record<string, string> = { "=": "=", "<": ">", ">": "<", "≤": "≥", "≥": "≤" };

/** `proportion(q, r, p)` has the answer q × r ÷ p, and `equation(a, b, c, d)` is ax + b = cx + d. */
const readEquation = (text: string): Reading | null => {
  const words = /^(?:if |solve )?(?:(?:the )?(?:largest|biggest|greatest|smallest|least) (?:whole number|number|integer) ([a-z]) (?:with|where|so that|such that|if) )?(.+?)(?:,? (?:then |what is |whats |find |solve for |for )+([a-z]))?$/.exec(text);
  if (!words) return null;
  const m = /^([^=<>≤≥]+)([=<>≤≥])([^=<>≤≥]+)$/.exec(words[2]);
  if (!m) return null;
  const sides = [m[1].trim(), m[3].trim()];
  const letters = new Set(sides.join(" ").match(/[a-z]+/g));
  const [letter] = letters;
  if (letters.size !== 1 || letter.length > 1) return null;
  if ([words[1], words[3]].some((x) => x && x !== letter)) return null;
  const shown = `${showCurve(sides[0])} ${m[2]} ${showCurve(sides[1])}`;
  const parts = sides.map((side) => /^(\d+|[a-z]) ?[/:] ?(\d+|[a-z])$/.exec(side)?.slice(1));
  if (m[2] === "=" && parts[0] && parts[1]) {
    // Cross multiply: the number across from the letter divides the other two.
    const [a, b, c, d] = parts.flat() as string[];
    const at = [a, b, c, d].indexOf(letter);
    const across = [d, c, b, a][at];
    const others = at === 0 || at === 3 ? [b, c] : [a, d];
    if ([across, ...others].some((x) => !/^\d+$/.test(x) || /^0+$/.test(x))) return null;
    return { question: ask("proportion", ...[...others, across].map(whole)), shown };
  }
  const [left, right] = sides.map((side) => readCurve(side, letter));
  if (!left || !right || left[2].num || right[2].num) return null;
  if (left[1].cmp(right[1]) === 0) return null;
  // "x = 5" is solved already.
  if (sides.includes(letter) && sides.some((side) => /^-?\d+$/.test(side))) return null;
  if (m[2] === "=")
    return { question: ask("equation", left[1], left[0], right[1], right[0]), shown };
  const [a, b, sign] = left[1].num ? [left, right, m[2]] : [right, left, FLIPPED[m[2]]];
  if (b[1].num) return null;
  return {
    question: ask(/[<≤]/.test(sign) ? "less" : "greater", a[1], a[0], b[0]),
    shown,
  };
};

// ---------- Prices and interest ----------

/** `sale(80, 25)` is 80 at 25% off, and `before_sale(60, 25)` is what cost 60 after that. */
const readPrice = (text: string): Reading | null => {
  const off = new RegExp(`(${NUMBER}) ?% (?:off|discount)`).exec(text);
  const tax = new RegExp(`(${NUMBER}) ?% (?:sales )?(tax|tip)`).exec(text);
  const rest = [off, tax].reduce((left, m) => (m ? left.replace(m[0], " ") : left), text);
  const prices = (rest.match(new RegExp(NUMBER, "g")) ?? []).filter((x) => /\d/.test(x));
  const price = readNumber(prices[0] ?? "");
  const [less, more] = [off && readNumber(off[1]), tax && readNumber(tax[1])];
  if (prices.length !== 1 || !price || (!less && !more)) return null;
  const extra = more ? ` plus ${more.shown}% ${tax?.[2]}` : "";
  if (!less) return more && { question: ask("taxed", price.value, more.value), shown: `${price.shown}${extra}` };
  if (/\b(?:before|original|regular|old)\b/.test(text))
    return more ? null : { question: ask("before_sale", price.value, less.value), shown: `${price.shown} after ${less.shown}% off` };
  const parts = [price, less, ...(more ? [more] : [])].map((x) => x.value);
  return { question: ask(more ? "sale_and_tax" : "sale", ...parts), shown: `${price.shown} at ${less.shown}% off${extra}` };
};

/** `interest(600, 4, 18)` is simple interest on 600 at 4% for 18 months. */
const readInterest = (text: string): Reading | null => {
  const time = /\b(\d+) (months?|years?|yrs?)\b/.exec(text);
  const rate = new RegExp(`(${NUMBER}) ?%`).exec(text);
  if (!time || /\bcompound/.test(text)) return null;
  const rest = [time, rate].reduce((left, m) => (m ? left.replace(m[0], " ") : left), text);
  const amounts = rest.match(/\d+/g) ?? [];
  const inMonths = time[2].startsWith("m");
  const span = `${time[1]} ${inMonths ? "months" : "years"}`;
  const percent = rate && readNumber(rate[1]);
  if (percent && amounts.length === 1)
    return {
      question: ask("interest", whole(amounts[0]), percent.value, whole(+time[1] * (inMonths ? 1 : 12))),
      shown: `simple interest on ${amounts[0]} at ${percent.shown}% for ${span}`,
    };
  if (rate || inMonths || amounts.length !== 2 || amounts.concat(time[1]).some((x) => !+x)) return null;
  return {
    question: ask("interest_rate", ...[...amounts, time[1]].map(whole)),
    shown: `${amounts[1]} of simple interest on ${amounts[0]} in ${span}`,
  };
};

const whatPercent = (part: string, of: string): Reading | null => {
  const [x, n] = [readNumber(part), readNumber(of)];
  return x && n?.value.num
    ? { question: ask("what_percent", x.value, n.value), shown: `what percent of ${n.shown} is ${x.shown}?` }
    : null;
};
const change = (from: string, to: string): Reading | null => {
  const [a, b] = [readNumber(from), readNumber(to)];
  return a?.value.num && b && a.value.cmp(b.value) !== 0
    ? { question: ask("change", a.value, b.value), shown: `percent change from ${a.shown} to ${b.shown}` }
    : null;
};

// ---------- Ratios and rates ----------

/** `share(40, 5, 3)` is the part of whoever gets 5 of every 8, and `share_gap(16, 5, 3)` when one gets 16 more. */
const readRatio = (text: string): Reading | null => {
  const chain = /ratio of (\w+) to (\w+)\b[^.:]*? is (\d+) ?(?::|to) ?(\d+)\b.*?ratio of (\w+) to (\w+)\b[^.:]*? is (\d+) ?(?::|to) ?(\d+)/.exec(text);
  if (chain) {
    const [, a, b, p, q, c, d, r, s] = chain;
    return b === c && [q, s].every((x) => +x)
      ? { question: ask("ratio_chain", ...[p, q, r, s].map(whole)), shown: `${a} to ${b} is ${p}:${q}, ${c} to ${d} is ${r}:${s}` }
      : null;
  }
  const people = /^(\w+) and (\w+) (?:share|split|divide) .*? ratio (?:of )?(\d+) ?(?::|to) ?(\d+)\b(?:.*?\b(\w+) gets (\d+) more\b)?.* does (\w+) get$/.exec(text);
  const total = /\b(?:share|split|divide) \D*?(\d+)\b.*? ratio (?:of )?(\d+) ?(?::|to) ?(\d+)\b/.exec(text);
  const [p, q] = people ? [people[3], people[4]] : [total?.[2], total?.[3]];
  if (!p || !q || !+p || !+q) return null;
  const second = people?.[7] === people?.[2] && !!people;
  const parts = (second ? [q, p] : [p, q]).map(whole);
  if (people?.[6])
    return p === q ? null : {
      question: ask("share_gap", whole(people[6]), ...parts),
      shown: `shared ${p}:${q}, and one gets ${people[6]} more`,
    };
  return total && { question: ask("share", whole(total[1]), ...parts), shown: `${total[1]} shared in the ratio ${p}:${q}` };
};

const SPEEDS = "(\\d+) (?:mph |miles per hour )?and (\\d+)";
/** `closing(170, 40, 45)`, `apart(210, 60, 45)` and `pulling_away(60, 70, 50)` are a distance and two speeds. */
const readRates = (text: string): Reading | null => {
  const toward = new RegExp(`(\\d+) miles apart.* toward each other at ${SPEEDS}`).exec(text);
  const away = new RegExp(`(opposite|same) directions? at ${SPEEDS}.*?(\\d+) miles apart`).exec(text);
  const [far, a, b] = toward ? toward.slice(1) : away ? [away[4], away[2], away[3]] : [];
  if (!far || !(+a + +b) || (away?.[1] === "same" && a === b)) return null;
  const same = away?.[1] === "same";
  const how = toward ? "toward each other" : same ? "in the same direction" : "in opposite directions";
  return {
    question: ask(toward ? "closing" : same ? "pulling_away" : "apart", ...[far, a, b].map(whole)),
    shown: `${far} miles, ${how} at ${a} and ${b} mph`,
  };
};

// ---------- Two equations ----------

const TWO_LETTERS = "(-?\\d*)x ?([-+]) ?(\\d*)y ?= ?(-?\\d+)";
/** `system(3, 2, 25, 2, 3, 20, 3)` is 3x + 2y = 25 and 2x + 3y = 20. The last is 1 for x, 2 for y and 3 for x + y. */
const readSystem = (text: string): Reading | null => {
  const m = new RegExp(`${TWO_LETTERS}(?: ?[,;]| and| ,? ?and)+ ?${TWO_LETTERS}(.*)$`).exec(text);
  if (!m) return null;
  const times = (x: string) => whole(x === "" ? 1 : x === "-" ? -1 : x);
  const line = (at: number) => [times(m[at]), m[at + 1] === "-" ? times(m[at + 2]).neg() : times(m[at + 2]), whole(m[at + 3])];
  const [first, second] = [line(1), line(5)];
  if (first[0].mul(second[1]).cmp(first[1].mul(second[0])) === 0) return null;
  const want = /x ?\+ ?y/.test(m[9]) ? 3 : /\by\b/.test(m[9]) ? 2 : 1;
  const show = (at: number) => minus(`${m[at]}x ${m[at + 1]} ${m[at + 2]}y = ${m[at + 3]}`);
  return { question: ask("system", ...first, ...second, whole(want)), shown: `${show(1)}, ${show(5)}` };
};

/** `two_kinds(20, 10, 25, 275)` is 20 things for 275. The ones asked for are 10 each, and the others 25. */
const readTwoKinds = (text: string): Reading | null => {
  const jar = /\b(\d+) coins\b.*?\b(quarter|dime|nickel|penn)\w* and (quarter|dime|nickel|penn).*?\b(\d+) cents.* how many (quarter|dime|nickel|penn)/.exec(text);
  const seats = /\badult tickets cost (\d+)\b.*?\bchild tickets cost (\d+)\b.*?\b(\d+) tickets cost (\d+)\b.* how many (adult|child)/.exec(text);
  const cents = (name: string) => COINS.find(([x]) => x === name)?.[1] ?? 0;
  const [count, a, b, worth, first] = jar
    ? [jar[1], cents(jar[2]), cents(jar[3]), jar[4], jar[5] === jar[2]]
    : seats
      ? [seats[3], +seats[1], +seats[2], seats[4], seats[5] === "adult"]
      : [];
  if (!count || !worth || !a || !b || a === b || (jar && !first && jar[5] !== jar[3])) return null;
  return {
    question: ask("two_kinds", ...[count, ...(first ? [a, b] : [b, a]), worth].map(whole)),
    shown: `${count} ${jar ? "coins" : "tickets"} of ${a} and ${b}, ${worth} in all`,
  };
};

// ---------- Polynomials ----------

/** The numbers in front of x³, x², x and nothing: "2x^2 - x + 5" is 0, 2, -1 and 5. */
const readPolynomial = (text: string): Num[] | null => {
  const out = [ZERO, ZERO, ZERO, ZERO];
  const rest = text.replace(/([-+]?) ?(?:(\d*)x(?: ?\^ ?([123]))?|(\d+)) ?/g, (_, sign, front, power, alone) => {
    const at = alone ? 3 : 3 - +(power ?? 1);
    const n = whole(alone ?? (front || 1));
    out[at] = out[at].add(sign === "-" ? n.neg() : n);
    return "";
  });
  return rest.trim() ? null : out;
};

const FACTORS = /\((\d*)x ?([-+]) ?(\d+)\) ?(?:\* ?)?\((\d*)x ?([-+]) ?(\d+)\)$/;
const SQUARED = /\((\d*)x ?([-+]) ?(\d+)\) ?\^ ?2$/;
const signed = (sign: string, n: string) => (sign === "-" ? whole(n).neg() : whole(n));

/** `expand(2, 3, 1, -5)` is (2x + 3)(x − 5), and `expand_square(3, -5)` is (3x − 5)². */
const readExpand = (text: string): Reading | null => {
  const product = text.replace(/[ .,]*(?:what is )?\b[a-z]$/, "");
  const [m, square] = [FACTORS.exec(product), SQUARED.exec(product)];
  if (m)
    return {
      question: ask("expand", whole(m[1] || 1), signed(m[2], m[3]), whole(m[4] || 1), signed(m[5], m[6])),
      shown: showCurve(`(${m[1]}x ${m[2]} ${m[3]})(${m[4]}x ${m[5]} ${m[6]})`),
    };
  return square && {
    question: ask("expand_square", whole(square[1] || 1), signed(square[2], square[3])),
    shown: showCurve(`(${square[1]}x ${square[2]} ${square[3]})^2`),
  };
};

// ---------- Square roots ----------

/** `roots_sum(3, 8, -1, 50)` is 3√8 − √50. */
const readRoots = (text: string): Reading | null => {
  const m = /^(?:which is |equal to |simplify )*(\d*) ?√ ?(\d+)(?: ?([-+*x]|(?=√)) ?(\d*) ?√ ?(\d+))?(?: ?=.*)?$/.exec(text);
  if (!m || !+m[2] || (m[5] && !+m[5])) return null;
  const [, p, a, sign, q, b] = m;
  if (!b) return p ? null : { question: ask("root", whole(a)), shown: `√${a}` };
  if (sign === "+" || sign === "-")
    return {
      question: ask("roots_sum", whole(p || 1), whole(a), signed(sign, q || "1"), whole(b)),
      shown: minus(`${p}√${a} ${sign} ${q}√${b}`),
    };
  return p || q ? null : { question: ask("roots_product", whole(a), whole(b)), shown: `√${a} × √${b}` };
};

// ---------- Lists of numbers ----------

const SPREADS: Record<string, string> = {
  median: "median", range: "range", "lower quartile": "lower_quartile", "first quartile": "lower_quartile",
  "upper quartile": "upper_quartile", "third quartile": "upper_quartile", "interquartile range": "quartile_range",
  iqr: "quartile_range", "mean absolute deviation": "deviation",
};
/** `median(6, 13, 16)` is of 6 numbers with 13 and 16 in the middle. The others have the smallest and the largest. */
const readSpread = (text: string): Reading | null => {
  const m = new RegExp(`^(${Object.keys(SPREADS).join("|")}) (?:of |for )?(.+)$`).exec(text);
  if (!m || !isList(m[2])) return null;
  const numbers = listOf(m[2]);
  const up = [...numbers].sort((a, b) => a.cmp(b));
  const n = up.length;
  if (n < (m[1].includes("quartile") || m[1] === "iqr" ? 4 : 3)) return null;
  const ends = m[1] === "median" ? [up[(n - 1) >> 1], up[n >> 1]] : [up[0], up[n - 1]];
  return {
    question: ask(SPREADS[m[1]], whole(n), ...ends),
    shown: `${m[1]} of ${numbers.map((x) => x.format()).join(", ")}`,
  };
};

/** x³ + y³ or x³ − y³, from x + y or x − y and the product xy. */
const readCubes = (x: string, sign: string, y: string, known: string, product: string): Reading => ({
  question: ask(sign === "+" ? "cubes_from_sum" : "cubes_from_difference", whole(known), whole(product)),
  shown: minus(`${x} ${sign} ${y} = ${known}, ${x}${y} = ${product}, so ${x}^3 ${sign} ${y}^3 = ?`),
});

const READERS: Reader[] = [
  // Distances
  [/^(?:sum of the solutions|(?:larger|smaller) solution|solutions?)? ?(?:of|to)? ?\|([^|]*x[^|]*)\| ?(=) ?(\d+)$/, (m) => readAbsolute(m[1], m[2], m[3])],
  [/^(?:how many|(?:sum of|add) (?:all )?(?:the )?) ?integers x (?:that )?(?:make|with) \|([^|]*x[^|]*)\| ?([<≤]) ?(\d+)(?: true)?$/, (m) =>
    readAbsolute(m[1], m[2], m[3])],
  [/^solutions of \|x ?- ?([a-wyz])\| ?= ?([a-wyz]) are (-?\d+) and (-?\d+)\b/, (m) => ({
    question: ask("absolute_ends", whole(m[3]), whole(m[4])),
    shown: minus(`|x - ${m[1]}| = ${m[2]}, solved by ${m[3]} and ${m[4]}`),
  })],
  // Factorials
  [/^(?:if )?([a-z]) ?! ?= ?(\d+)(?:,? ?(?:then |what is |whats |find )*\1)?$/, (m) => ({
    question: ask("which_factorial", whole(m[2])),
    shown: `${m[1]}! = ${m[2]}`,
  })],
  [/^(\d+) factorial$/, (m) => ({ question: ask("factorial", whole(m[1])), shown: `${m[1]}!` })],
  // Primes
  [/^(?:if )?(\d+) ?= ?2 ?\^ ?([a-z]) ?\* ?(\d+) ?\^ ?([a-z])\b/, (m) => ({
    question: ask("prime_powers", whole(m[1])),
    shown: `${m[1]} = 2^${m[2]} × ${m[3]}^${m[4]}`,
  })],
  [/^prime factorization of (\d+)$/, (m) => ({
    question: ask("prime_powers", whole(m[1])),
    shown: `prime factorization of ${m[1]}`,
  })],
  [/^(largest|biggest|greatest|sum of(?: the| all)?(?: different| distinct)?) prime (?:factors?|divisors?) of (\d+)$/, (m) => ({
    question: ask(m[1].startsWith("sum") ? "prime_sum" : "largest_prime", whole(m[2])),
    shown: `${m[1].startsWith("sum") ? "sum of the different prime factors" : "largest prime factor"} of ${m[2]}`,
  })],
  [/\bzeros?\b.* (?:end|ending) .*?(\d+) ?!$|^trailing zeros (?:of|in) (\d+) ?!$/, (m) => ({
    question: ask("end_zeros", whole(m[1] ?? m[2])),
    shown: `zeros at the end of ${m[1] ?? m[2]}!`,
  })],
  // Ratios and rates
  [/\bratio\b.*\d ?(?::|to) ?\d/, (m) => (/\bangles?\b/.test(m.input) ? null : readRatio(m.input))],
  [/\bmiles apart\b/, (m) => readRates(m.input)],
  [/^(\d+) ([a-z]+) (?!apart).*? in (\d+) (days|hours)\b.* how (?:many \4|long) (?:do|will|would) (\d+) \2\b/, (m) =>
    +m[5] ? {
      question: ask("crew", ...[m[1], m[3], m[5]].map(whole)),
      shown: `${m[1]} ${m[2]} need ${m[3]} ${m[4]}, so ${m[5]} ${m[2]} need ?`,
    } : null],
  [/\b(\d+) (hours|minutes|days)\b.*?\b(\d+) \2\b.*\btogether\b/, (m) =>
    +m[1] && +m[3] ? {
      question: ask("together", whole(m[1]), whole(m[3])),
      shown: `${m[1]} and ${m[3]} ${m[2]} alone, so together ?`,
    } : null],
  // Two equations
  [/y ?= ?-?\d+.*y ?= ?-?\d/, (m) => readSystem(m.input)],
  [/\bcoins\b|\badult tickets\b/, (m) => readTwoKinds(m.input)],
  [/^(\d+) ([a-z]+) and (\d+) ([a-z]+) cost (\d+) dollars\. (\d+) \2 and (\d+) \4 cost (\d+) dollars\..* one of each\b/, (m) => ({
    question: ask("price_of_both", ...[m[1], m[3], m[5], m[6], m[7], m[8]].map(whole)),
    shown: `${m[1]} ${m[2]} + ${m[3]} ${m[4]} = ${m[5]}, ${m[6]} ${m[2]} + ${m[7]} ${m[4]} = ${m[8]}`,
  })],
  [/^two numbers (?:add up to|add to|have a sum of) (\d+)\b.*?\b(\d+) more than the other\b(?:.*\b(smaller|smallest|less)\b)?/, (m) => ({
    question: ask("sum_and_difference", whole(m[1]), whole(m[2]), whole(m[3] ? -1 : 1)),
    shown: `two numbers add up to ${m[1]}, and one is ${m[2]} more`,
  })],
  [/([a-z]) ?([-+]) ?([a-z]) ?= ?(\d+)(?:,| and)+ \1\3 ?= ?(\d+)\b.*?\1 ?\^ ?2 ?\+ ?\3 ?\^ ?2/, (m) => ({
    question: ask(m[2] === "+" ? "squares_from_sum" : "squares_from_difference", whole(m[4]), whole(m[5])),
    shown: minus(`${m[1]} ${m[2]} ${m[3]} = ${m[4]}, ${m[1]}${m[3]} = ${m[5]}, so ${m[1]}^2 + ${m[3]}^2 = ?`),
  })],
  [/([a-z]) ?([-+]) ?([a-z]) ?= ?(\d+)(?:,| and)+ \1\3 ?= ?(\d+)\b.*?\1 ?\^ ?3 ?\2 ?\3 ?\^ ?3/, (m) => readCubes(m[1], m[2], m[3], m[4], m[5])],
  [/([a-z])([a-z]) ?= ?(\d+)(?:,| and)+ \1 ?([-+]) ?\2 ?= ?(\d+)\b.*?\1 ?\^ ?3 ?\4 ?\2 ?\^ ?3/, (m) => readCubes(m[1], m[4], m[2], m[5], m[3])],
  [/([a-z]) ?\^ ?2 ?- ?([a-z]) ?\^ ?2 ?= ?(\d+)(?:,| and)+ \1 ?([-+]) ?\2 ?= ?(\d+)/, (m) =>
    +m[5] ? {
      question: ask("other_factor", whole(m[3]), whole(m[5])),
      shown: minus(`${m[1]}^2 - ${m[2]}^2 = ${m[3]}, ${m[1]} ${m[4]} ${m[2]} = ${m[5]}`),
    } : null],
  // Polynomials
  [/^remainder (?:when |of |if |for )?(.*x.*?) (?:is )?(?:÷|\/|by) ?\(?x ?([-+]) ?(\d+)\)?$/, (m) => {
    const p = readPolynomial(m[1]);
    return p && {
      question: ask("polynomial_remainder", ...p, signed(m[2] === "-" ? "+" : "-", m[3])),
      shown: `remainder of (${showCurve(m[1])}) ÷ (${showCurve(`x ${m[2]} ${m[3]}`)})`,
    };
  }],
  [/\(\d*x ?[-+] ?\d+\) ?(?:\* ?)?(?:\(|\^ ?2)/, (m) => (/\b(?:vertex|roots?|f\(x\))|y ?=|= ?0/.test(m.input) ? null : readExpand(m.input))],
  [/^(\d*)x ?\^ ?2 ?([-+]) ?(\d+)x ?\+ ?[a-z] (?:is |to be |makes )?a? ?perfect square\b/, (m) => ({
    question: ask("complete_square", whole(m[1] || 1), signed(m[2], m[3])),
    shown: minus(`${m[1]}x^2 ${m[2]} ${m[3]}x + ?`),
  })],
  [/^(?:which is )?(?:a )?factors? (?:of )?(.*x ?\^ ?2.*)$/, (m) => {
    const p = readPolynomial(m[1]);
    return p && !p[0].num ? { question: ask("factor", ...p.slice(1)), shown: `factor ${showCurve(m[1])}` } : null;
  }],
  // Square roots and lists
  [/\bequilateral triangle\b/, (m) => readEquilateral(m.input)],
  [/^square root (?:of |for )?(\d+)$/, (m) => ({ question: ask("root", whole(m[1])), shown: `√${m[1]}` })],
  [/^cube root (?:of |for )?(\d+)$/, (m) => ({ question: ask("cube_root", whole(m[1])), shown: `the cube root of ${m[1]}` })],
  [/√/, (m) => readRoots(m.input)],
  [/^(?:which is |equal to |simplify )*(\d+) ?[/÷] ?√ ?(\d+)$/, (m) =>
    +m[2] ? { question: ask("over_root", whole(m[1]), whole(m[2])), shown: `${m[1]} ÷ √${m[2]}` } : null],
  [/^(?:median|range|(?:lower|upper|first|third) quartile|interquartile range|iqr|mean absolute deviation)\b/, (m) => readSpread(m.input)],
  // Solids and their parts
  [/^(?:how many |number of )?(faces|edges|vertices|corners) (?:does |are (?:there )?(?:on|in) |of |on |in )?(?:an? |the )?([a-z ]+?)(?: have| has)?$/, (m) =>
    readSolid(m[1], m[2])],
  [/\bsolid\b.*? (\d+) (faces|edges|vertices) and (\d+) (faces|edges|vertices)\b.*\bhow many (faces|edges|vertices)\b/, (m) => {
    const [, a, first, b, second, wanted] = m;
    if (new Set([first, second, wanted]).size !== 3) return null;
    // The number of edges comes last.
    const parts = first === "edges" ? [b, a] : [a, b];
    return {
      question: ask(wanted === "edges" ? "euler_edges" : "euler_other", ...parts.map(whole)),
      shown: `${wanted} of a solid with ${a} ${first} and ${b} ${second}`,
    };
  }],
  [/\bfaces of a solid\b.*? are (\d+) (\w+?)s and (\d+) (\w+?)s\b.*\bhow many (edges|vertices)\b/, (m) => {
    const [s, t] = [m[2], m[4]].map((name) => (name === "square" ? 4 : POLYGONS[name]));
    return s && t ? {
      question: ask("solid_faces", ...[m[1], s, m[3], t].map(whole)),
      shown: `${m[5]} of a solid with ${m[1]} ${m[2]}s and ${m[3]} ${m[4]}s as faces`,
    } : null;
  }],
  [/\bfaces of a box\b.*?\bareas? of (\d+)\D+?(\d+)\D+?(\d+)\D*\bvolume\b/, (m) => ({
    question: ask("box_from_faces", ...m.slice(1, 4).map(whole)),
    shown: `volume of a box with faces of ${m[1]}, ${m[2]} and ${m[3]}`,
  })],
  [/\bbox\b.*? (\d+)(?: [a-z]+)? (?:by|\*) (\d+)(?: [a-z]+)? (?:by|\*) (\d+)\b.*\bdiagonal\b/, (m) => ({
    question: ask("box_diagonal_side_side_side", ...m.slice(1, 4).map(whole)),
    shown: `diagonal of a box of ${m[1]} by ${m[2]} by ${m[3]}`,
  })],
  [/\bbases of a trapezoid\b\D*(\d+)\D+(\d+)\D*\bmedian\b|\bmedian of a trapezoid\b\D*\bbases\b\D*(\d+)\D+(\d+)\D*$/, (m) => {
    const [a, b] = [m[1] ?? m[3], m[2] ?? m[4]];
    return { question: ask("trapezoid_median", whole(a), whole(b)), shown: `median of a trapezoid with bases ${a} and ${b}` };
  }],
  // Angles
  [/\bisosceles triangle\b.*?\b(base|vertex) angles? (?:of |is |are |= ?)?(\d+)\b.*\b(base|vertex) angle\b/, (m) =>
    m[1] !== m[3] && +m[2] > 0 && +m[2] < (m[1] === "base" ? 90 : 180) ? {
      question: ask(`isosceles_${m[1]}`, whole(m[2])),
      shown: `isosceles triangle with a ${m[1]} angle of ${m[2]}°`,
    } : null],
  [/^(?:how many degrees (?:is|are|in) )?(\d*) ?π(?:\/(\d+))? (?:radians?|rad)(?: (?:to|in|into) degrees)?$/, (m) =>
    +(m[2] ?? 1) === 0
      ? null
      : {
          question: ask("radians", whole(m[1] || 1).div(whole(m[2] ?? 1))),
          shown: m[2] ? `{${m[1]}π/${m[2]}} radians in degrees` : `${m[1]}π radians in degrees`,
        }],
  [/^(\d+) ?(?:°|degrees) (?:is|to|in|into|as)\b.*\bradians\b/, (m) => ({
    question: ask("to_radians", whole(m[1])),
    shown: `${m[1]}° in radians`,
  })],
  [/\bclock\b.*?\b(\d{1,2})(?::(\d\d)| ?o ?clock)|\b(\d{1,2}):(\d\d)\b.*\bclock\b/, (m) => {
    const [h, min] = [+(m[1] ?? m[3]), +(m[2] ?? m[4] ?? 0)];
    return h >= 1 && h <= 12 && min < 60
      ? {
          question: ask("clock", whole(h), whole(min)),
          shown: `clock hands at ${h}:${min.toString().padStart(2, "0")}`,
        }
      : null;
  }],
  [/\bcomplement|\bsupplement|\bangles? of (?:a|the) triangle\b/, (m) => readAngles(m.input)],
  [/\b(?:diagonals?|interior|exterior)\b/, (m) => readPolygon(m.input)],
  // Counting and chance
  [/^(?:how many |number of )?(proper )?subsets (?:does |do |are in |of |in )?(?:a |the )?set (?:with |of |has )?(\d+)(?: elements?| members?| things?)?(?: have| has)?$/, (m) => ({
    question: ask(m[1] ? "proper_subsets" : "subsets", whole(m[2])),
    shown: `${m[1] ?? ""}subsets of a set with ${m[2]} elements`,
  })],
  [/^(?:if )?(?:a |the )?set has (\d+) subsets\b/, (m) => ({
    question: ask("set_with_subsets", whole(m[1])),
    shown: `a set with ${m[1]} subsets`,
  })],
  [/^(?:how many ways (?:can (?:you |i |we )?|to |are there to )|ways to )?(?:choose|pick|select) (\d+) (?:[a-z]+ )?(?:of|from|out of) (?:a group of )?(\d+)(?: [a-z]+)?$/, (m) =>
    chooses(m[2], m[1])],
  [/^(\d+) ?(c|p|choose|permute) ?(\d+)$/, (m) => (m[2][0] === "c" ? chooses(m[1], m[3]) : arranges(m[1], +m[3]))],
  [/^(?:if )?(\d+) people\b.*\bshake hands\b/, (m) => chooses(m[1], "2")],
  [/^(\d+) (?:runners|people|racers|students) race\b.*\bfirst(,)?(?: and)? second( and third|, third)?\b/, (m) =>
    arranges(m[1], m[3] ? 3 : 2)],
  [/^(?:how many ways can )?(\d+) (?:people|students|friends|books|kids) (?:can )?(?:stand|line up|sit|be put|go) ?(?:in (?:a |one )?(?:line|row)|on a shelf)?$/, (m) =>
    arranges(m[1], +m[1])],
  [/\b(\d+) shirts?,? (?:and )?(\d+) (?:pants|pairs? of pants)(?:,? (?:and )?(\d+) (?:hats|shoes|pairs? of shoes))?\b/, (m) => ({
    question: ask("one_of_each", ...[m[1], m[2], m[3] ?? 1].map(whole)),
    shown: `one of each from ${[m[1], m[2], m[3]].filter(Boolean).join(", ")}`,
  })],
  [/^(?:if )?(?:the )?odds (?:of|in|for|are)\b.*?(\d+) (?:to|:) (\d+)\b/, (m) =>
    +m[1] + +m[2] === 0
      ? null
      : { question: ask("odds", whole(m[1]), whole(m[2])), shown: `odds of ${m[1]} to ${m[2]}, as a probability` }],
  [/\b(?:probability|chance|likely|dice)\b/, (m) => readChance(m.input)],
  // Averages
  [/\b(?:mean|average)\b/, (m) => readMean(m.input)],
  // Long sums
  [/^(?:.*? sum of the two before it\. (?:what is )?)?(\d+(?: ?\+ ?\d+){3,} ?\+ ?… ?\+ ?\d+(?: ?\+ ?\d+)?)$/, (m) => readFibonacci(m[1])],
  [/^1\/\d+(?: *\+ *1\/\d+){2,}(?: *\+? *… *\+? *1\/\d+)?(?= *(?:\(fraction\))?$)/, (m) => readTelescope(m[0])],
  [new RegExp(`^${NUMBER}(?: *[-+] *${NUMBER}){2,} *[-+]? *…$`), (m) => readEndless(m[0])],
  [/^\d+ ?- ?\d+(?: ?[-+] ?\d+)* ?[-+]? ?… ?[-+] ?\d+$/, (m) => readAlternating(m.input)],
  // Triangles, lines and equations
  [/right triangle|hypotenuse|\b(45[- :,°]+45|30[- :,°]+60)[- :,°]+90\b/, (m) => readRightTriangle(m.input)],
  [POINTS, (m) => readPoints(m.input)],
  [/x ?[-+] ?\d* ?y ?=/, (m) => readLine(m.input)],
  [/\b(?:vertex|axis of symmetry)\b/, (m) => readVertex(m.input)],
  [/[<≤].*x.*[<≤]/, (m) => readBetween(m.input)],
  [/^(?:which is |equal to |simplify )*\(?\d* ?([a-z])(?:\^\d+)? ?(?!\1)[a-z](?:\^\d+)?\)? ?(?:\^|\(|[*÷/]|\d)/, (m) => readLetters(m.input)],
  [/x ?\^ ?2/, (m) => (/f\(x\)/.test(m.input) ? null : readQuadratic(m.input))],
  [/f\(x\) ?=/, (m) => readFunction(m.input)],
  [/^(?:if )?(\d+) ([a-z]+) costs? (\d+) dollars,? (?:then )?(?:how many dollars do|what do|how much (?:do|are|is)) (\d+)(?: \2)?(?: costs?)?$/, (m) => ({
    question: ask("proportion", ...[m[4], m[3], m[1]].map(whole)),
    shown: `${m[1]} ${m[2]} cost ${m[3]} dollars, so ${m[4]} ${m[2]} cost ?`,
  })],
  [/^on (?:a|the) map,? (\d+) ([a-z]+) (?:is|are|stands?(?: for)?|=) (\d+) ([a-z]+)\. how many ([a-z]+)\b.*? (\d+) [a-z]+/, (m) => {
    const back = m[5].slice(0, 2) === m[2].slice(0, 2);
    const [from, to] = back ? [m[3], m[1]] : [m[1], m[3]];
    return +from ? {
      question: ask("proportion", ...[m[6], to, from].map(whole)),
      shown: `map: ${m[1]} ${m[2]} for ${m[3]} ${m[4]}, so ${m[6]} ${back ? m[4] : m[2]} for ?`,
    } : null;
  }],
  // Divisors
  [/^(?:how many|number of) (?:positive )?(?:whole )?(?:numbers|integers) (?:that are )?(?:less than|below|under) (\d+) (?:that )?(?:are )?(?:relatively prime|coprime) to (?:\1|it)$/, (m) =>
    relativelyPrime(m[1])],
  [/^(?:numbers )?(?:relatively prime|coprime) to (\d+)$/, (m) => relativelyPrime(m[1])],
  [/^how many (?:positive )?(?:divisors|factors) (?:does |do |are (?:there )?(?:in|of) |of |in )?(\d+)(?: have| has)?$/, (m) => divisors(m[1])],
  [/^(?:number of )?(?:positive )?(?:divisors|factors) of (\d+)$/, (m) => divisors(m[1])],
  [/^(?:sum of|add)(?: all)?(?: the)? (?:positive )?(?:divisors|factors) of (\d+)$/, (m) => ({
    question: ask("divisor_sum", whole(m[1])),
    shown: `sum of the divisors of ${m[1]}`,
  })],
  // Powers
  [/^(?:units?|ones|last) digit (?:of|in|for) (\d+) ?\^ ?(\d+)$/, (m) => ({
    question: ask("last_digit", whole(m[1]), whole(m[2])),
    shown: `last digit of ${m[1]}^${m[2]}`,
  })],
  [/^(?:if )?(\d+)\^([a-z]) ?= ?(\d+),? ?(?:then |what is |find |and )*(\d+)\^(?:\2|\(\2 ?([-+]) ?(\d+)\))$/, (m) => {
    const [, base, letter, value, asked, sign, by] = m;
    const shown = `${base}^${letter} = ${value}, so ${asked}^${letter}`;
    if (!sign) return { question: ask("letter_power", ...[base, value, asked].map(whole)), shown };
    if (base !== asked) return null;
    return {
      question: ask(sign === "+" ? "letter_plus" : "letter_minus", ...[base, value, by].map(whole)),
      shown: `${base}^${letter} = ${value}, with ${by} ${sign === "+" ? "more" : "less"} in the power`,
    };
  }],
  [/^(?:if )?([^a-z=]+?) ?= ?(\d+) ?\^ ?([a-z])(?:[ ,?].*)?$/, (m) => {
    const left = readArithmetic(m[1]);
    return left && !(left.part instanceof Num)
      ? { question: ask("as_power", left.part, whole(m[2])), shown: `${left.shown} = ${m[2]}^${m[3]}` }
      : null;
  }],
  [/[=<>≤≥]/, (m) => readEquation(m.input)],
  // Units
  [/\b(?:quarter|dime|nickel|penn(?:y|ies))/, (m) => readCoins(m.input)],
  [/^(\d+) ?° ?(c|f)(?: (?:to|in|into|as))? ?(?:°|degrees)? ?(c|f)?$/, (m) => temperature(m[1], m[2], m[3])],
  [/^(\d+) (?:degrees )?(c|f)(?:elsius|ahrenheit)? (?:to|in|into|as) (?:degrees )?(c|f)(?:elsius|ahrenheit)?$/, (m) =>
    temperature(m[1], m[2], m[3])],
  [new RegExp(`^(${NUMBER}) ?${MPH} (?:to|in|into|as|=|is how many) ${FPS}$`), (m) => speed(m[1], true)],
  [new RegExp(`^(${NUMBER}) ?${FPS} (?:to|in|into|as|=|is how many) ${MPH}$`), (m) => speed(m[1], false)],
  [new RegExp(`^how many ${FPS} (?:is|are in|in) (${NUMBER}) ?${MPH}$`), (m) => speed(m[1], true)],
  [new RegExp(`^how many ${MPH} (?:is|are in|in) (${NUMBER}) ?${FPS}$`), (m) => speed(m[1], false)],
  [new RegExp(`^how many (${UNIT}) (?:are |is )?(?:there )?(?:in|=) (${NUMBER}) ?(${UNIT})(?:,? (?:and )?(\\d+) ?(${UNIT}))?$`), (m) =>
    changeUnit(m[2], m[3], m[1], m[4], m[5])],
  [new RegExp(`^(?:convert |change )?(${NUMBER}) ?(${UNIT})(?:,? (?:and )?(\\d+) ?(${UNIT}))? ?(?:to|in|into|as|=|is|equals)(?: how many)?(?: \\?)? (${UNIT})$`), (m) =>
    changeUnit(m[1], m[2], m[5], m[3], m[4])],
  // A dozen and a gross. Words for things, such as "eggs", count as one each.
  [/^how many ([a-z]+) (?:are |is )?(?:there )?in (\d+) ([a-z]+)$/, (m) => changeDozens(m[2], m[3], m[1])],
  [/^(\d+) ([a-z]+) (?:to|in|into|=) ([a-z]+)$/, (m) => changeDozens(m[1], m[2], m[3])],
  // Shapes
  [new RegExp(`^(${MEASURED_NAMES}) (?:of|for) (?:a |an |the )?(${Object.keys(SHAPES).join("|")})\\b(.*)$`), (m) =>
    readShape(m[1], m[2], m[3])],
  [/\bprimes?\b/, (_, typed) => {
    const numbers = listOf(typed);
    if (!numbers.length && !/\b(which|how many)\b/i.test(typed)) return null;
    const largest = numbers.reduce((a, b) => (a.cmp(b) > 0 ? a : b), whole(0));
    return { question: ask("prime", largest), shown: "prime numbers" };
  }],
  [/^(?:gcd|gcf|hcf|g\.c\.d\.?|(?:greatest|highest|largest) common (?:divisor|factor))(?: (?:of|for))?(.*)$/, (m) =>
    isList(m[1])
      ? { question: ask("gcd", ...listOf(m[1])), shown: `GCD of ${listOf(m[1]).map((x) => x.format()).join(", ")}` }
      : null],
  [/^(?:lcm|(?:least|lowest|smallest) common multiple)(?: (?:of|for))?(.*)$/, (m) =>
    isList(m[1])
      ? { question: ask("lcm", ...listOf(m[1])), shown: `LCM of ${listOf(m[1]).map((x) => x.format()).join(", ")}` }
      : null],
  [/^(\d+)(?: \^ ?)?\^?(?:st|nd|rd|th) term (?:of|in|for)(?: the sequence)? ([\d,\s…]+)$/, (m) => {
    const terms = listOf(m[2]);
    if (terms.length < 2) return null;
    const step = terms[1].sub(terms[0]);
    if (terms.some((x, i) => i > 0 && x.sub(terms[i - 1]).cmp(step) !== 0)) return null;
    return {
      question: ask("term", whole(m[1]), terms[0], terms[1]),
      shown: `term ${m[1]} of ${terms.map((x) => x.format()).join(", ")}, …`,
    };
  }],
  [/^(\d+)\^?(?:st|nd|rd|th) (\w+) number$/, (m) =>
    SIDES[m[2]]
      ? { question: ask("polygon", whole(m[1]), whole(SIDES[m[2]])), shown: `${m[2]} number ${m[1]}` }
      : null],
  [/^(?:is )?(\d+) (?:is )?(?:perfectly |evenly )?divisible by (\d+)$/, (m) => divides(m[1], m[2])],
  [/^(?:does |can )?(\d+) (?:divides?|go into|goes into) (\d+)(?: evenly)?$/, (m) => divides(m[2], m[1])],
  [/^remainder (?:of|when|if|for) (\d+) ?(?:is )?(?:[÷/]|by) ?(\d+)$/, (m) => remainder(m[1], m[2])],
  // A power or a calculation in place of a number
  [/^remainder (?:of|when|if|for) (.+?) ?(?:is )?(?:[÷/]|by) ?(\d+)$/, (m) => remainderOf(m[1], m[2])],
  [/^(.+?) ?\(? ?mod ?(\d+)\)?$/, (m) => remainderOf(m[1], m[2])],
  [/^(\d+) ?[÷/] ?(\d+),? remainder$/, (m) => remainder(m[1], m[2])],
  [/^(\d+) ?\(? ?mod ?(\d+)\)?$/, (m) => remainder(m[1], m[2])],
  [/^(\d+) (?:as|in|to|into) (?:a |an )?roman(?: numerals?)?$/, (m) => toRoman(m[1])],
  [/^(?:write )?(?:the )?roman numerals? (?:for|of) (\d+)$/, (m) => toRoman(m[1])],
  [/^([ivxlcdm]+)( ?[-+*] ?| x )([ivxlcdm]+)(?:(?: (?:as|in|to|into))? (?:a |an )?(?:arabic |regular |normal )?(?:numerals?|numbers?)?)?$/, (m) => {
    const [a, b] = [readRoman(m[1]), readRoman(m[3])];
    if (a === null || b === null || m[1].length + m[3].length < 3) return null;
    const [kind, sign] = { "+": ["roman_plus", "+"], "-": ["roman_minus", "−"] }[m[2].trim()] ?? ["roman_times", "×"];
    return { question: ask(kind, whole(a), whole(b)), shown: `${m[1].toUpperCase()} ${sign} ${m[3].toUpperCase()}` };
  }],
  [/^([ivxlcdm]+)( (?:as|in|to|into) (?:a |an )?(?:arabic |regular |normal )?(?:numerals?|numbers?)| roman numerals?)?$/, (m, typed) => {
    // "mix" is 1009, but more likely the start of "mixed numbers".
    if (!m[2] && m[1].length < 4 && !/^[\sIVXLCDM?=]+$/.test(typed)) return null;
    if (!m[2] && m[1].length < 2) return null;
    const value = readRoman(m[1]);
    return value === null
      ? null
      : { question: ask("from_roman", whole(value)), shown: `${m[1].toUpperCase()} as a number` };
  }],
  // Percents
  [/\binterest\b/, (m) => readInterest(m.input)],
  [/% (?:off|discount|(?:sales )?tax|tip)\b/, (m) => readPrice(m.input)],
  [new RegExp(`^(${NUMBER}) (?:is|=) (?:what|which|how many) ?% of (${NUMBER})$`), (m) => whatPercent(m[1], m[2])],
  [new RegExp(`^% of (${NUMBER}) (?:is|=) (${NUMBER})$`), (m) => whatPercent(m[2], m[1])],
  [new RegExp(`^(?=.*%).*\\bfrom (${NUMBER})(?: dollars)? to (${NUMBER})(?: dollars)?\\b(?:$|[^\\d/.]|\\.(?!\\d))`), (m) => change(m[1], m[2])],
  [new RegExp(`^(${NUMBER}) ?% of (?:what|which)(?: number)?(?: is| =)? (${NUMBER})$`), (m) => percentOfWhat(m[1], m[2])],
  [new RegExp(`^(${NUMBER}) (?:is|=) (${NUMBER}) ?% of (?:what|which)(?: number)?$`), (m) => percentOfWhat(m[2], m[1])],
  [new RegExp(`^(${NUMBER}) ?% (?:of|\\*) (${NUMBER})(?: is(?: what)?(?: number)?)?$`), (m) => {
    const percent = readNumber(m[1]);
    const of = readNumber(m[2]);
    return percent && of
      ? { question: ask("percent", percent.value, of.value), shown: `${percent.shown}% of ${of.shown}` }
      : null;
  }],
  // Bases
  [/^(\d+)(?: ?_ ?| \(?base )(\d+)\)? ?([-+*÷]) ?(\d+)(?: ?_ ?| \(?base )(\d+)\)?(?:,? ?=? ?\??,? ?\(?(?:to |in |into )?base (\d+)\)?)?$/, (m) => {
    const [, a, from, sign, b, second, to = from] = m;
    if (!inBase(a, +from) || !inBase(b, +second) || +to < 2 || +to > 10) return null;
    const [kind, drawn] = { "+": ["base_plus", "+"], "-": ["base_minus", "−"], "*": ["base_times", "×"], "÷": ["base_divide", "÷"] }[sign]!;
    return {
      question: ask(kind, ...[a, from, b, second, to].map(whole)),
      shown: `${a}_${from} ${drawn} ${b}_${second} in base ${to}`,
    };
  }],
  [/^(?:convert |change )?(\d+)(?: ?_ ?| ?\(?(?:in |from )?base )(\d+)\)?(?:,? ?=? ?\??,? ?\(?(?:to |in |into |as )?base (\d+)\)?)?$/, (m) => {
    // "72 base 9" has one base, so 72 is in base 10 when it cannot be in base 9.
    const [, digits, from, to = "10"] = m;
    if (!inBase(digits, +from) || +to < 2 || +to > 10 || from === to) return null;
    return convert(digits, from, to);
  }],
  [/^(?:convert |change )?(\d+),? ?=? ?\??,? ?(?:to |in |into |\()base (\d+)\)?$/, (m) =>
    +m[2] >= 2 && +m[2] < 10 ? convert(m[1], "10", m[2]) : null],
  // Sums of many numbers
  [/^(\d+)(\^[23])? ?\+ ?(\d+)(\^[23])? ?(?:\+ ?(\d+)(\^[23])? ?)?(?:\+ ?(\d+)(\^[23])? ?)?\+? ?… ?\+? ?(\d+)(\^[23])?$/, (m) => {
    const powers = [m[2], m[4], m[10]];
    const middle = [[m[5], m[6]], [m[7], m[8]]].filter(([x]) => x);
    const [first, second, last] = [m[1], m[3], m[9]].map(whole);
    const step = second.sub(first);
    if (step.num <= 0n || last.sub(first).mod(step).num !== 0n) return null;
    if ([...powers, ...middle.map(([, power]) => power)].some((power) => power !== powers[0])) return null;
    if (middle.some(([x], i) => whole(x).cmp(second.add(step.mul(whole(i + 1)))) !== 0)) return null;
    const power = powers[0] ?? "";
    return series(first, second, last, power);
  }],
  [/^(?:sum (?:of|from) |add )(?:all )?(?:the )?(?:numbers |integers )?(?:from )?1 (?:to|through|-) (\d+)$/, (m) =>
    series(whole(1), whole(2), whole(m[1]), "")],
  // Which is bigger?
  [new RegExp(`^(?:(?:which|which one|which fraction) is )?(?:larger|bigger|greater|smaller|less|compare)[,:]? (${NUMBER}) ?(?:,|or|and|vs\\.?|to|with) ?(${NUMBER})$`), (m) => compared(m[1], m[2])],
  [new RegExp(`^(${NUMBER}) ?(?:or|vs\\.?|[<>]) ?(${NUMBER})(?:,? (?:which|which one) is (?:larger|bigger|greater|smaller|less))?$`), (m) => compared(m[1], m[2])],
  // A fraction, decimal or percent alone
  [new RegExp(`^(${NUMBER}) ?(%)?(?: ?\\(?(?:as|to|in|into|is)?(?: a| an)? ?(?:fraction|decimal|%|percentage)?\\)?)?$`), (m, typed) => {
    const number = readNumber(m[1]);
    if (!number || (/^\d+$/.test(m[1]) && !m[2])) return null;
    if (/^\d+ \d+$/.test(typed.trim())) return null;
    if (m[1].includes("~") && !m[2])
      return { question: ask("repeating", number.value), shown: number.shown };
    return {
      question: ask("value", m[2] ? number.value.div(whole(100)) : number.value),
      shown: number.shown + (m[2] ?? ""),
    };
  }],
];

const divisors = (n: string): Reading => ({
  question: ask("divisor_count", whole(n)),
  shown: `how many divisors ${n} has`,
});
const relativelyPrime = (n: string): Reading => ({
  question: ask("relatively_prime", whole(n)),
  shown: `numbers less than ${n} that are relatively prime to it`,
});
const temperature = (degrees: string, from: string, to?: string): Reading | null =>
  from === to
    ? null
    : {
        question: ask(from === "c" ? "from_celsius" : "from_fahrenheit", whole(degrees)),
        shown: `${degrees}°${from.toUpperCase()} in °${from === "c" ? "F" : "C"}`,
      };
const speed = (amount: string, fromMiles: boolean): Reading | null => {
  const number = readNumber(amount);
  const [a, b] = fromMiles ? ["mph", "feet per second"] : ["feet per second", "mph"];
  return number && {
    question: ask(fromMiles ? "from_mph" : "to_mph", number.value),
    shown: `${number.shown} ${a} in ${b}`,
  };
};
const divides = (n: string, by: string): Reading => ({
  question: ask("divides", whole(n), whole(by)),
  shown: `is ${n} divisible by ${by}?`,
});
const remainder = (n: string, by: string): Reading => ({
  question: ask("remainder", whole(n), whole(by)),
  shown: `the remainder of ${n} ÷ ${by}`,
});
const remainderOf = (expression: string, by: string): Reading | null => {
  const inside = readArithmetic(expression);
  return inside && !(inside.part instanceof Num) ? {
    question: ask("remainder", inside.part, whole(by)),
    shown: `the remainder of ${inside.level < 3 ? `(${inside.shown})` : inside.shown} ÷ ${by}`,
  } : null;
};
const toRoman = (n: string): Reading => ({
  question: ask("to_roman", whole(n)),
  shown: `${n} as a Roman numeral`,
});
const convert = (digits: string, from: string, to: string): Reading => ({
  question: ask("convert", whole(digits), whole(from), whole(to)),
  shown: `${digits}${from === "10" ? "" : `_${from}`} in base ${to}`,
});
const series = (first: Num, second: Num, last: Num, power: string): Reading => ({
  question: ask("series", first, second, last, whole(power.slice(1) || 1)),
  shown: `${[first, second].map((x) => x.format() + power).join(" + ")} + … + ${last.format()}${power}`,
});
const percentOfWhat = (percent: string, part: string): Reading | null => {
  const [p, x] = [readNumber(percent), readNumber(part)];
  return p && x
    ? { question: ask("percent_of_what", p.value, x.value), shown: `${x.shown} is ${p.shown}% of what?` }
    : null;
};
const compared = (a: string, b: string): Reading | null => {
  const [x, y] = [readNumber(a), readNumber(b)];
  return x && y
    ? { question: ask("compare", x.value, y.value), shown: `${x.shown} or ${y.shown}` }
    : null;
};

// ---------- Arithmetic ----------

interface Shown {
  part: Part;
  shown: string;
  /** How tightly it holds together: 1 for sums, 2 for products, 3 for the rest. */
  level: number;
  /** What to do first, when the operations differ. */
  first?: Question;
}

const TOKEN = new RegExp(` ?(?:(${NUMBER})(?![\\d/])|([-+*÷/^()!|]))`, "y");

/** `null` when it is not arithmetic from start to end. */
const readArithmetic = (text: string): Shown | null => {
  const tokens: (Written | string)[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const m = TOKEN.exec(text);
    if (!m) return null;
    const number = m[1] ? readNumber(m[1]) : null;
    if (m[1] && !number) return null;
    tokens.push(number ?? m[2]);
  }
  let at = 0;
  let first: Question | null = null;
  const take = (...signs: string[]) => {
    const token = tokens[at];
    if (typeof token !== "string" || !signs.includes(token)) return null;
    at++;
    return token;
  };
  const join = (kind: string, sign: string, a: Shown, b: Shown, level: number): Shown => {
    const wrap = (x: Shown, tight: boolean) =>
      x.level < level || (tight && x.level === level) ? `(${x.shown})` : x.shown;
    return {
      part: ask(kind, a.part, b.part),
      shown: `${wrap(a, false)} ${sign} ${wrap(b, true)}`,
      level,
    };
  };

  const atom = (): Shown | null => {
    const token = tokens[at];
    if (typeof token === "object") {
      at++;
      return { part: token.value, shown: token.shown, level: 3 };
    }
    if (take("|")) {
      const inside = sum();
      return inside && take("|") ? { part: ask("absolute", inside.part), shown: `|${inside.shown}|`, level: 3 } : null;
    }
    if (!take("(")) return null;
    const inside = sum();
    if (!inside || !take(")")) return null;
    if (!(inside.part instanceof Num)) first ??= firstStep(inside.part);
    return inside.shown.startsWith("−") ? { ...inside, shown: `(${inside.shown})`, level: 3 } : inside;
  };
  const factorial = (): Shown | null => {
    const base = atom();
    if (!base || !take("!")) return base;
    return {
      part: ask("factorial", base.part),
      shown: `${base.level < 3 ? `(${base.shown})` : base.shown}!`,
      level: 3,
    };
  };
  const power = (): Shown | null => {
    const base = factorial();
    if (!base || !take("^")) return base;
    const exponent = tokens[at++];
    if (typeof exponent !== "object" || !exponent.value.isInteger) return null;
    return {
      part: ask("power", base.part, exponent.value),
      shown: `${base.level < 3 || /[{^]/.test(base.shown) ? `(${base.shown})` : base.shown}^${exponent.shown}`,
      level: 3,
    };
  };
  const product = (left = power()): Shown | null => {
    while (left) {
      const sign = take("*", "÷", "/") ?? (tokens[at] === "(" ? "*" : null);
      if (!sign) return left;
      const right = power();
      if (!right) return null;
      left = sign === "*" ? join("times", "×", left, right, 2) : join("divide", "÷", left, right, 2);
    }
    return left;
  };
  /** Only at the start, or in brackets: "-6 + 4", "5 × (-3)". In "-2^2" only the 2 is squared. */
  const negative = (): Shown | null => {
    const number = tokens[at];
    if (typeof number !== "object") return null;
    if (tokens[at + 1] === "^") {
      const raised = power();
      return raised && product({ part: ask("opposite", raised.part), shown: `−${raised.shown}`, level: 3 });
    }
    tokens[at] = { value: number.value.neg(), shown: `−${number.shown}` };
    return product();
  };
  const sum = (): Shown | null => {
    let left = take("-") ? negative() : product();
    while (left) {
      const sign = take("+", "-");
      if (!sign) return left;
      const right = product();
      if (!right) return null;
      left = sign === "+" ? join("plus", "+", left, right, 1) : join("minus", "−", left, right, 1);
    }
    return left;
  };

  const result = sum();
  if (!result || at !== tokens.length) return null;
  // With only a power or a factorial and one other sign, the order is not the hard part.
  // Nor is it with bars, which say themselves what goes first.
  const kinds = result.part instanceof Num ? [] : [...kindsIn(result.part)].filter((kind) => !/^(power|factorial)$/.test(kind));
  if (!(result.part instanceof Num) && kinds.length > 1 && !kinds.includes("absolute"))
    result.first = first ?? firstStep(result.part);
  return result;
};

/** The step to do first in an expression without brackets: a power, then × or ÷, then + or −. */
const firstStep = (question: Question): Question => {
  const ready: Question[] = [];
  const look = (part: Part) => {
    if (part instanceof Num) return;
    part.parts.forEach(look);
    if (part.parts.every((x) => x instanceof Num)) ready.push(part);
  };
  look(question);
  const order = [["power", "factorial"], ["opposite"], ["times", "divide"], ["plus", "minus"]];
  for (const kinds of order) {
    const step = ready.find(({ kind }) => kinds.includes(kind));
    if (step) return step;
  }
  return question;
};
const kindsIn = (part: Part): Set<string> =>
  part instanceof Num ? new Set() : new Set([part.kind, ...part.parts.flatMap((x) => [...kindsIn(x)])]);

/** Other ways to ask the same, in the words that the readers know. */
const REWORDED: [RegExp, string][] = [
  // "A cube has an edge of 5 cm. What is its volume?"
  [new RegExp(`^an? (${Object.keys(SHAPES).join("|")}) (?:has|is|with) ([^(]*?)\\. (?:what is |find )?its (${MEASURED_NAMES})\\b(.*)$`), "$3 of a $1 with $2$4"],
  [/^bases of a trapezoid are (.*?)\. (?:what is |find )?its area$/, "area of a trapezoid with bases of $1"],
  [/^diagonals of a rhombus are (.*?)\. (?:what is |find )?its area$/, "area of a rhombus with diagonals of $1"],
  [/^a triangle has angles of (\d+) ?° and (\d+) ?°\./, "two angles of a triangle are $1° and $2°."],
  [/^it takes (\d+) (\w+) (\d+) (days|hours) to ([^.]+)\./, "$1 $2 $5 in $3 $4."],
  [/^a show sells (\d+) tickets for (\d+) dollars in all\. (adult tickets cost \d+ dollars,? and child tickets cost \d+ dollars)\./, "$3. $1 tickets cost $2 dollars."],
  [/^sum of two numbers is (\d+),? and their difference is (\d+)\./, "two numbers add up to $1. one is $2 more than the other."],
  [/^one class has (\d+) students and a mean score of (\d+)\. another class has (\d+) students and a mean score of (\d+)\./, "on a test, $1 students have a mean score of $2, and $3 others have a mean score of $4."],
  [/^how many (?:different )?groups of (\d+) can (?:you |i |we )?(?:pick|choose|make|form) from (\d+) (\w+)$/, "choose $1 of $2 $3"],
  [/^(\d+) people meet,? and every two of them shake hands\b/, "$1 people all shake hands"],
  [/^(?:in )?how many (?:different )?orders can (\d+) people\b/, "how many ways can $1 people"],
];
const reword = (text: string) => {
  const found = REWORDED.find(([pattern]) => pattern.test(text));
  return found ? text.replace(...found) : text;
};

/** What a typed problem asks, or `null` when the text is not a problem. */
export const readQuestion = (typed: string): Reading | null => {
  if (typed.length > MAX_LENGTH) return null;
  const text = findRepeating(reword(tidy(typed)));
  if (!text) return null;
  // "1,000" is one number, but "gcd(100,200)" and "3,013,023" in a sequence are not.
  const joined = /\([\s-]*\d+\s*,|\bterm\b|common|gcd|gcf|hcf|lcm|mean|average|median|range|quartile/.test(text)
    ? text
    : text.replace(/\b\d{1,3}(,\d{3})+\b(?!,)/g, (number) => number.replace(/,/g, ""));
  const strategy = readStrategy(joined);
  if (strategy) {
    const [kind, numbers, shown] = strategy;
    const values = numbers.map((x) => readSigned(String(x)));
    if (values.every((x) => x !== null)) return { question: ask(kind, ...values), shown };
  }
  for (const [pattern, read] of READERS) {
    const m = pattern.exec(joined);
    const reading = m && read(m, typed);
    if (reading) return reading;
  }
  const result = readArithmetic(joined);
  if (!result || result.part instanceof Num) return null;
  const { part, first, shown } = result;
  // .4 and 2/5 are the same number, but not the same work.
  const isDecimal = /\.\d/.test(joined) &&
    ["times", "divide", ...(joined.includes("/") ? [] : ["plus", "minus"])].includes(part.kind);
  const also = first
    ? ask("first", first)
    : isDecimal && ask(`decimal_${part.kind}`, ...part.parts);
  return { question: part, ...(also && { also }), shown };
};
