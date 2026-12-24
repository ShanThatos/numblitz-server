// Reads a problem the way a kid types it, such as "32 x 25", "15% of 80" or "gcd of 12 and 18".
// The result says what is asked, so that search rules can match it.

import { Num } from "./number.ts";

/** What is asked: `times(32, 25)` is `{ kind: "times", parts: [32, 25] }`. */
export interface Question {
  kind: string;
  parts: Part[];
}
export type Part = Num | Question;

export interface Reading {
  question: Question;
  /** The problem as the app draws it: `{3/5}` is a fraction, `x^2` a power, `14_5` a base. */
  shown: string;
}

const MAX_LENGTH = 120;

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
  [/\\overline\s*\{(\d+)\}/g, "~$1"],
  [/\\pmod\s*\{?(\d+)\}?/g, " mod $1"],
  [/\\text\s*\{([^}]*)\}/g, "$1"],
  [/\\(times|cdot)/g, "*"],
  [/\\div/g, "÷"],
  [/\\[lc]?dots/g, "…"],
  [/\\%/g, "%"],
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
  [/(\d)\s*x\s*(?=[\d(.])/g, "$1*"],
  [/\)\s*x\s*(?=[\d(.])/g, ")*"],
];

const tidy = (text: string) => {
  let out = text.toLowerCase().replace(/[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g, (c) => ` ${FRACTIONS[c]} `);
  for (const [from, to] of WORDS) out = out.replace(from, to);
  return out
    .replace(/^(\s*(what|whats|is|are|find|solve|calculate|compute|evaluate|how do (you|i) do|the)\b)+(?!\s*\d+\s*(prime|divisible))/, "")
    .replace(/\s+/g, " ")
    .replace(/[\s=?.!]+$/, "")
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
  [
    ["millimeter|millimeters|mm", 1], ["centimeter|centimeters|cm", 10],
    ["meter|meters|m", 1000], ["kilometer|kilometers|km", 1000000],
  ],
  [["milligram|milligrams|mg", 1], ["gram|grams|g", 1000], ["kilogram|kilograms|kg", 1000000]],
  [["milliliter|milliliters|ml", 1], ["liter|liters|l", 1000]],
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

// ---------- Shapes ----------

const SHAPES: Record<string, string> = {
  square: "square", rectangle: "rectangle", triangle: "triangle", trapezoid: "trapezoid",
  rhombus: "rhombus", circle: "circle", cube: "cube", box: "box", "rectangular prism": "box",
  "rectangular box": "box",
};
const MEASURED: Record<string, string> = {
  "surface area": "surface", area: "area", perimeter: "perimeter", circumference: "circumference",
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

type Reader = [RegExp, (m: RegExpExecArray, typed: string) => Reading | null];

const READERS: Reader[] = [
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
  // Units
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
  [/^(\d+) ?[÷/] ?(\d+),? remainder$/, (m) => remainder(m[1], m[2])],
  [/^(\d+) ?\(? ?mod ?(\d+)\)?$/, (m) => remainder(m[1], m[2])],
  [/^(\d+) (?:as|in|to|into) (?:a |an )?roman(?: numerals?)?$/, (m) => toRoman(m[1])],
  [/^(?:write )?(?:the )?roman numerals? (?:for|of) (\d+)$/, (m) => toRoman(m[1])],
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
  [/^(\d+)(?: ?_ ?| \(?base )(\d+)\)? ?([+-]) ?(\d+)(?: ?_ ?| \(?base )(\d+)\)?(?:,? ?=? ?\??,? ?\(?(?:to |in |into )?base (\d+)\)?)?$/, (m) => {
    const [, a, from, sign, b, second, to = from] = m;
    if (!inBase(a, +from) || !inBase(b, +second) || +to < 2 || +to > 10) return null;
    return {
      question: ask(sign === "+" ? "base_plus" : "base_minus", ...[a, from, b, second, to].map(whole)),
      shown: `${a}_${from} ${sign === "+" ? "+" : "−"} ${b}_${second} in base ${to}`,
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
}

const TOKEN = new RegExp(` ?(?:(${NUMBER})(?![\\d/])|([-+*÷/^()]))`, "y");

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
    if (!take("(")) return null;
    const inside = sum();
    return inside && take(")") ? inside : null;
  };
  const power = (): Shown | null => {
    const base = atom();
    if (!base || !take("^")) return base;
    const exponent = tokens[at++];
    if (typeof exponent !== "object" || !exponent.value.isInteger) return null;
    return {
      part: ask("power", base.part, exponent.value),
      shown: `${base.level < 3 || /[{^]/.test(base.shown) ? `(${base.shown})` : base.shown}^${exponent.shown}`,
      level: 3,
    };
  };
  const product = (): Shown | null => {
    let left = power();
    while (left) {
      const sign = take("*", "÷", "/") ?? (tokens[at] === "(" ? "*" : null);
      if (!sign) return left;
      const right = power();
      if (!right) return null;
      left = sign === "*" ? join("times", "×", left, right, 2) : join("divide", "÷", left, right, 2);
    }
    return left;
  };
  const sum = (): Shown | null => {
    let left = product();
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
  return result && at === tokens.length ? result : null;
};

/** What a typed problem asks, or `null` when the text is not a problem. */
export const readQuestion = (typed: string): Reading | null => {
  if (typed.length > MAX_LENGTH) return null;
  const text = findRepeating(tidy(typed));
  if (!text) return null;
  // "1,000" is one number, but "gcd(100,200)" and "3,013,023" in a sequence are not.
  const joined = /\bterm\b|common|gcd|gcf|hcf|lcm/.test(text)
    ? text
    : text.replace(/\b\d{1,3}(,\d{3})+\b(?!,)/g, (number) => number.replace(/,/g, ""));
  for (const [pattern, read] of READERS) {
    const m = pattern.exec(joined);
    const reading = m && read(m, typed);
    if (reading) return reading;
  }
  const result = readArithmetic(joined);
  return result && !(result.part instanceof Num)
    ? { question: result.part, shown: result.shown }
    : null;
};
