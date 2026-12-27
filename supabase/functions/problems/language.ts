// The trick language's expressions: a small, safe subset of Python, compiled to functions.
// Nothing in a trick can reach the server, the network or JavaScript itself.

import { gcdBig, lcmBig, Num } from "./number.ts";
import type { RandomInt } from "./random.ts";

export class Tuple {
  constructor(readonly items: Value[]) {}
}
export class Dict {
  private map = new Map<string, Value>();
  set(key: Value, value: Value) {
    this.map.set(hashKey(key), value);
  }
  get(key: Value) {
    const value = this.map.get(hashKey(key));
    if (value === undefined) throw new Error("key is not in the dictionary");
    return value;
  }
  has(key: Value) {
    return this.map.has(hashKey(key));
  }
}
type Func = (args: Value[], random: RandomInt) => Value;
export type Value =
  | Num
  | string
  | boolean
  | null
  | Value[]
  | Tuple
  | Dict
  | Func
  | IterableIterator<Value>;

export interface Scope {
  vars: Record<string, Value>;
  random: RandomInt;
}
type Compiled = (scope: Scope) => Value;

export const newVars = (parent: Record<string, Value> | null = null) =>
  Object.create(parent) as Record<string, Value>;

// ---------- Values ----------

const hashKey = (v: Value): string => {
  if (typeof v === "string") return `s${v}`;
  if (typeof v === "boolean") v = new Num(v ? 1 : 0);
  if (v instanceof Num) return `n${v.num}/${v.den}`;
  if (v instanceof Tuple) return JSON.stringify(v.items.map(hashKey));
  throw new Error("this value cannot be a dictionary key");
};

const isIterator = (v: Value): v is IterableIterator<Value> =>
  typeof v === "object" && v !== null && "next" in v;

export const isList = (v: Value) =>
  Array.isArray(v) || v instanceof Tuple || isIterator(v);

export const iterate = (v: Value): Iterable<Value> => {
  if (Array.isArray(v) || typeof v === "string") return v;
  if (v instanceof Tuple) return v.items;
  if (isIterator(v)) return v;
  throw new Error("expected a list");
};
const toArray = (v: Value) => (Array.isArray(v) ? v : [...iterate(v)]);

export const truthy = (v: Value): boolean => {
  if (v instanceof Num) return v.num !== 0n;
  if (Array.isArray(v) || typeof v === "string") return v.length > 0;
  if (v instanceof Tuple) return v.items.length > 0;
  return v !== false && v !== null;
};

const asNum = (v: Value): Num => {
  if (v instanceof Num) return v;
  if (typeof v === "boolean") return new Num(v ? 1 : 0);
  throw new Error("expected a number");
};

export const equal = (a: Value, b: Value): boolean => {
  if (typeof a === "boolean") a = asNum(a);
  if (typeof b === "boolean") b = asNum(b);
  if (a instanceof Num && b instanceof Num) return a.num === b.num && a.den === b.den;
  if (a instanceof Tuple && b instanceof Tuple) return equal(a.items, b.items);
  if (Array.isArray(a) && Array.isArray(b)) {
    const other = b;
    return a.length === b.length && a.every((x, i) => equal(x, other[i]));
  }
  return a === b;
};

const compare = (a: Value, b: Value): number => {
  if (typeof a === "string" && typeof b === "string") return a < b ? -1 : a > b ? 1 : 0;
  if (a instanceof Tuple && b instanceof Tuple) return compare(a.items, b.items);
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.min(a.length, b.length); i++)
      if (!equal(a[i], b[i])) return compare(a[i], b[i]);
    return a.length - b.length;
  }
  return asNum(a).cmp(asNum(b));
};

export const show = (v: Value, spec = ""): string => {
  if (v instanceof Num) return v.format(spec);
  if (spec) throw new Error(`only numbers can be shown as "${spec}"`);
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "True" : "False";
  throw new Error("this value cannot be shown in a problem");
};

/** A value that is saved with a problem. */
export type Json = number | string | boolean | null | { fraction: string } | Json[];

export const toJson = (v: Value): Json => {
  if (v instanceof Num) {
    const number = Number(v.num);
    return v.isInteger && Number.isSafeInteger(number) ? number : { fraction: `${v.num}/${v.den}` };
  }
  if (typeof v === "string" || typeof v === "boolean" || v === null) return v;
  if (Array.isArray(v)) return v.map(toJson);
  throw new Error("only numbers, text and lists of them can be saved with a problem");
};

export const fromJson = (v: Json): Value => {
  if (typeof v === "number") return new Num(v);
  if (Array.isArray(v)) return v.map(fromJson);
  if (typeof v !== "object" || v === null) return v;
  const [top, bottom] = v.fraction.split("/").map(BigInt);
  return new Num(top, bottom);
};

const contains = (list: Value, item: Value): boolean => {
  if (list instanceof Dict) return list.has(item);
  if (typeof list === "string") return typeof item === "string" && list.includes(item);
  for (const x of iterate(list)) if (equal(x, item)) return true;
  return false;
};

const binary = (op: string, a: Value, b: Value): Value => {
  if (op === "+") {
    if (typeof a === "string" && typeof b === "string") return a + b;
    if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b];
    if (a instanceof Tuple && b instanceof Tuple) return new Tuple([...a.items, ...b.items]);
  }
  if (op === "*" && (typeof a === "string" || Array.isArray(a))) {
    const times = Math.max(0, asNum(b).toInt());
    if (times * a.length > 10000) throw new Error("result is too long");
    return typeof a === "string"
      ? a.repeat(times)
      : Array.from({ length: times }, () => a as Value[]).flat();
  }
  const x = asNum(a);
  const y = asNum(b);
  switch (op) {
    case "+":
      return x.add(y);
    case "-":
      return x.sub(y);
    case "*":
      return x.mul(y);
    case "/":
      return x.div(y);
    case "//":
      return x.floorDiv(y);
    case "%":
      return x.mod(y);
    default:
      return x.pow(y);
  }
};

/** `list[start:end]`, also for text. */
const slice = (list: Value, start?: Value, end?: Value): Value => {
  const from = start === undefined ? 0 : asNum(start).toInt();
  const to = end === undefined ? undefined : asNum(end).toInt();
  if (typeof list === "string" || Array.isArray(list)) return list.slice(from, to);
  if (list instanceof Tuple) return new Tuple(list.items.slice(from, to));
  throw new Error("only a list or text can be cut");
};

// ---------- Functions tricks can call ----------

const everyNum = (test: (x: Num) => boolean): Func => (args) =>
  args.every((x) => test(asNum(x)));

const startStopStep = (args: Value[]): [Num, Num, Num] => {
  const [a, b, c] = args.map(asNum);
  if (args.length < 1 || args.length > 3) throw new Error("expected 1 to 3 numbers");
  return args.length === 1
    ? [new Num(0), a, new Num(1)]
    : [a, b, c ?? new Num(1)];
};

function* range(args: Value[]): IterableIterator<Value> {
  const [start, stop, step] = startStopStep(args);
  const up = start.cmp(stop) < 0;
  if (step.num === 0n || (up !== step.num > 0n && start.cmp(stop) !== 0))
    throw new Error("range never ends");
  for (let x = start; up ? x.cmp(stop) < 0 : x.cmp(stop) > 0; x = x.add(step)) yield x;
}

const isPrime = (v: Num) => {
  if (!v.isInteger) return false;
  const n = v.abs().num;
  if (n < 2n) return false;
  for (let i = 2n; i * i <= n; i += i === 2n ? 1n : 2n) if (n % i === 0n) return false;
  return true;
};

const ROMAN: [number, string][] = [
  [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"],
  [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
];

const best = (args: Value[], sign: number) => {
  const items = args.length === 1 ? toArray(args[0]) : args;
  if (!items.length) throw new Error("nothing to compare");
  return items.reduce((a, b) => (compare(b, a) * sign > 0 ? b : a));
};

const reduceNums = (args: Value[], f: (a: Num, b: Num) => Num) => {
  if (!args.length) throw new Error("expected at least one number");
  return args.map(asNum).reduce(f);
};

const BUILTINS: Record<string, Func> = {
  rand: (args, random) => {
    const [start, stop, step] = startStopStep(args).map((x) => x.floor());
    if (step === 0n) throw new Error("rand step cannot be 0");
    const gap = stop - start;
    const count = gap > 0n === step > 0n && gap !== 0n
      ? (gap + step - (step > 0n ? 1n : -1n)) / step
      : 0n;
    if (count <= 0n) throw new Error("rand has nothing to choose from");
    return new Num(start + step * BigInt(random(Number(count))));
  },
  choice: ([list], random) => {
    const items = toArray(list);
    if (!items.length) throw new Error("choice has nothing to choose from");
    return items[random(items.length)];
  },
  // Several different items, in a random order.
  sample: ([list, size], random) => {
    const items = [...iterate(list)].sort(compare);
    const count = asNum(size).toInt();
    if (count < 0 || count > items.length) throw new Error("sample has too few items to choose from");
    for (let i = 0; i < count; i++) {
      const j = i + random(items.length - i);
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items.slice(0, count);
  },
  range: (args) => range(args),
  sum: ([list, start]) => {
    let total: Value = start ?? new Num(0);
    for (const x of iterate(list)) total = binary("+", total, x);
    return total;
  },
  is_integer: everyNum((x) => x.isInteger),
  is_fraction: everyNum((x) => !x.isInteger),
  is_proper: everyNum((x) => x.isProper),
  is_improper: everyNum((x) => x.isImproper),
  is_repeating: everyNum((x) => x.isRepeating),
  is_prime: everyNum(isPrime),
  gcd: (args) =>
    reduceNums(args, (a, b) => new Num(gcdBig(a.num, b.num), lcmBig(a.den, b.den))),
  lcm: (args) =>
    reduceNums(args, (a, b) => new Num(lcmBig(a.num, b.num), gcdBig(a.den, b.den))),
  a2r: ([v]) => {
    let n = asNum(v).toInt();
    if (n < 1 || n > 3999) throw new Error("roman numerals go from 1 to 3999");
    let out = "";
    for (const [value, letters] of ROMAN)
      while (n >= value) {
        out += letters;
        n -= value;
      }
    return out;
  },
  convert_base: (args) => {
    if (args.length < 2 || args.length > 3)
      throw new Error("convert_base needs a number and one or two bases");
    const bases = args.slice(1).map((x) => asNum(x).toInt());
    const to = bases[bases.length - 1];
    const from = bases.length === 2 ? bases[0] : 10;
    if ([from, to].some((b) => b < 2 || b > 10)) throw new Error("bases go from 2 to 10");
    if (from !== 10 && typeof args[0] !== "string")
      throw new Error("numbers in another base must be text");
    const text = show(args[0]);
    if (!/^-?\d+$/.test(text)) throw new Error("convert_base needs a whole number");
    let n = 0n;
    for (const digit of text.replace("-", "")) {
      if (Number(digit) >= from) throw new Error("digit is too large for its base");
      n = n * BigInt(from) + BigInt(digit);
    }
    return (text[0] === "-" && n ? "-" : "") + n.toString(to);
  },
  join: ([list, between]) => {
    if (typeof between !== "string") throw new Error("join needs the text that goes between");
    return [...iterate(list)].map((x) => show(x)).join(between);
  },
  text: ([v]) => `\\text{${show(v)}}`,

  // Only the last digit of a sum is written, and the others are carried.
  write: ([v]) => {
    const n = asNum(v);
    const carry = n.floorDiv(new Num(10));
    const digit = `Write $\\underline{${show(n.mod(new Num(10)))}}$`;
    return truthy(carry) ? `${digit}, carry $\\boxed{${show(carry)}}$` : digit;
  },

  PN: ([num, den]) => (den === undefined ? asNum(num) : asNum(num).div(asNum(den))),
  abs: ([v]) => asNum(v).abs(),
  int: ([v]) => {
    if (typeof v === "string") {
      if (!/^\s*[+-]?\d+\s*$/.test(v)) throw new Error("not a whole number");
      return new Num(BigInt(v.trim().replace("+", "")));
    }
    const n = asNum(v);
    return new Num(n.num / n.den);
  },
  str: ([v]) => show(v),
  bool: ([v]) => truthy(v),
  len: ([v]) => new Num(toArray(v).length),
  min: (args) => best(args, -1),
  max: (args) => best(args, 1),
  sorted: ([v]) => [...iterate(v)].sort(compare),
  reversed: ([v]) => [...iterate(v)].reverse()[Symbol.iterator](),
  list: ([v]) => (v === undefined ? [] : [...iterate(v)]),
  tuple: ([v]) => new Tuple(v === undefined ? [] : [...iterate(v)]),
  all: ([v]) => {
    for (const x of iterate(v)) if (!truthy(x)) return false;
    return true;
  },
  any: ([v]) => {
    for (const x of iterate(v)) if (truthy(x)) return true;
    return false;
  },
  next: ([v, fallback]) => {
    if (!isIterator(v)) throw new Error("next needs a sequence");
    const result = v.next();
    if (!result.done) return result.value;
    if (fallback !== undefined) return fallback;
    throw new Error("sequence is empty");
  },
};

export const GLOBALS: Record<string, Value> = Object.assign(newVars(), BUILTINS, {
  blank: "$\\underline{\\qquad}$",
});

const ATTRIBUTES: Record<string, (x: Num) => Value> = Object.assign(Object.create(null), {
  num: (x: Num) => new Num(x.num),
  den: (x: Num) => new Num(x.den),
  is_integer: (x: Num) => x.isInteger,
  is_fraction: (x: Num) => !x.isInteger,
  is_proper: (x: Num) => x.isProper,
  is_improper: (x: Num) => x.isImproper,
  is_repeating: (x: Num) => x.isRepeating,
});

// ---------- Parser ----------

interface Token {
  type: "num" | "name" | "op" | "str" | "fstr" | "end";
  text: string;
}

const TOKEN =
  /\s*(?:(\d[\d_]*(?:\.\d+)?|\.\d+)|(f?)("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|([A-Za-z_]\w*)|(\*\*|\/\/|==|!=|<=|>=|[-+*\/%<>()[\]{},:.]))/y;

const ESCAPES: Record<string, string> = { n: "\n", t: "\t", "\\": "\\", "'": "'", '"': '"' };
const unescape = (s: string) =>
  s.replace(/\\(.)/gs, (all, c: string) => ESCAPES[c] ?? all);

const tokenize = (source: string): Token[] => {
  const tokens: Token[] = [];
  const text = source.trimEnd();
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex;
    const m = TOKEN.exec(text);
    if (!m) throw new Error(`cannot read "${text.slice(at, at + 20)}"`);
    if (m[1]) tokens.push({ type: "num", text: m[1].replace(/_/g, "") });
    else if (m[3])
      tokens.push({ type: m[2] ? "fstr" : "str", text: unescape(m[3].slice(1, -1)) });
    else if (m[4]) tokens.push({ type: "name", text: m[4] });
    else tokens.push({ type: "op", text: m[5] });
  }
  tokens.push({ type: "end", text: "" });
  return tokens;
};

const KEYWORDS = new Set(["if", "else", "for", "in", "and", "or", "not", "is", "lambda"]);
const LEVELS = [["+", "-"], ["*", "/", "//", "%"]];

class Parser {
  private at = 0;
  private tokens: Token[];

  constructor(source: string) {
    this.tokens = tokenize(source);
  }

  parse(): Compiled {
    const first = this.expression();
    if (!this.is(",")) {
      this.expectEnd();
      return first;
    }
    const items = this.items(first, "");
    this.expectEnd();
    return (s) => new Tuple(items(s));
  }

  private get token() {
    return this.tokens[this.at];
  }
  private is(text: string) {
    const { type } = this.token;
    return this.token.text === text && (type === "op" || type === "name");
  }
  private take(text: string) {
    if (!this.is(text)) return false;
    this.at++;
    return true;
  }
  private expect(text: string) {
    if (!this.take(text)) throw new Error(`expected "${text}" before "${this.token.text}"`);
  }
  private expectEnd() {
    if (this.token.type !== "end") throw new Error(`unexpected "${this.token.text}"`);
  }

  private expression(): Compiled {
    const value = this.or();
    if (!this.take("if")) return value;
    const test = this.or();
    this.expect("else");
    const other = this.expression();
    return (s) => (truthy(test(s)) ? value(s) : other(s));
  }

  private or(): Compiled {
    let left = this.and();
    while (this.take("or")) {
      const a = left;
      const b = this.and();
      left = (s) => {
        const v = a(s);
        return truthy(v) ? v : b(s);
      };
    }
    return left;
  }

  private and(): Compiled {
    let left = this.not();
    while (this.take("and")) {
      const a = left;
      const b = this.not();
      left = (s) => {
        const v = a(s);
        return truthy(v) ? b(s) : v;
      };
    }
    return left;
  }

  private not(): Compiled {
    if (!this.take("not")) return this.comparison();
    const value = this.not();
    return (s) => !truthy(value(s));
  }

  private comparisonOp(): ((a: Value, b: Value) => boolean) | null {
    if (this.take("==")) return equal;
    if (this.take("!=")) return (a, b) => !equal(a, b);
    if (this.take("<=")) return (a, b) => compare(a, b) <= 0;
    if (this.take(">=")) return (a, b) => compare(a, b) >= 0;
    if (this.take("<")) return (a, b) => compare(a, b) < 0;
    if (this.take(">")) return (a, b) => compare(a, b) > 0;
    if (this.take("in")) return (a, b) => contains(b, a);
    if (this.take("not")) {
      this.expect("in");
      return (a, b) => !contains(b, a);
    }
    return null;
  }

  private comparison(): Compiled {
    const first = this.arithmetic(0);
    const rest: { op: (a: Value, b: Value) => boolean; value: Compiled }[] = [];
    for (let op = this.comparisonOp(); op; op = this.comparisonOp())
      rest.push({ op, value: this.arithmetic(0) });
    if (!rest.length) return first;
    return (s) => {
      let left = first(s);
      for (const { op, value } of rest) {
        const right = value(s);
        if (!op(left, right)) return false;
        left = right;
      }
      return true;
    };
  }

  private arithmetic(level: number): Compiled {
    if (level === LEVELS.length) return this.unary();
    let left = this.arithmetic(level + 1);
    for (;;) {
      const op = LEVELS[level].find((x) => this.take(x));
      if (!op) return left;
      const a = left;
      const b = this.arithmetic(level + 1);
      left = (s) => binary(op, a(s), b(s));
    }
  }

  private unary(): Compiled {
    if (this.take("-")) {
      const value = this.unary();
      return (s) => asNum(value(s)).neg();
    }
    if (this.take("+")) return this.unary();
    const base = this.postfix();
    if (!this.take("**")) return base;
    const power = this.unary();
    return (s) => binary("**", base(s), power(s));
  }

  private postfix(): Compiled {
    let value = this.atom();
    for (;;) {
      const target = value;
      if (this.take("(")) {
        const args = this.items(null, ")");
        value = (s) => {
          const f = target(s);
          if (typeof f !== "function") throw new Error("this is not a function");
          return f(args(s), s.random);
        };
      } else if (this.take("[")) {
        const index = this.is(":") ? null : this.expression();
        if (this.take(":")) {
          const end = this.is("]") ? null : this.expression();
          this.expect("]");
          value = (s) => slice(target(s), index?.(s), end?.(s));
          continue;
        }
        if (!index) throw new Error("expected an index");
        this.expect("]");
        value = (s) => {
          const list = target(s);
          const i = index(s);
          if (list instanceof Dict) return list.get(i);
          const items = toArray(list);
          const item = items.at(asNum(i).toInt());
          if (item === undefined) throw new Error("index is out of range");
          return item;
        };
      } else if (this.take(".")) {
        const name = this.token.text;
        const read = ATTRIBUTES[name];
        if (!read) throw new Error(`numbers have no "${name}"`);
        this.at++;
        value = (s) => read(asNum(target(s)));
      } else return value;
    }
  }

  /** Comma separated values up to `close`, allowing *spread and a single `x for y in z`. */
  private items(first: Compiled | null, close: string): (s: Scope) => Value[] {
    const parts: { spread: boolean; value: Compiled }[] = [];
    if (first) {
      parts.push({ spread: false, value: first });
      this.expect(",");
    }
    const atEnd = () => (close ? this.take(close) : this.token.type === "end");
    while (!atEnd()) {
      const spread = this.take("*");
      let value = this.expression();
      if (this.is("for")) {
        const loop = this.comprehension(value);
        value = (s) => loop(s);
      }
      parts.push({ spread, value });
      if (atEnd()) break;
      this.expect(",");
    }
    return (s) => {
      const out: Value[] = [];
      for (const { spread, value } of parts)
        if (spread) out.push(...iterate(value(s)));
        else out.push(value(s));
      return out;
    };
  }

  private comprehension(value: Compiled): (s: Scope) => IterableIterator<Value> {
    const loops: { names: string[]; list: Compiled; tests: Compiled[] }[] = [];
    while (this.take("for")) {
      const names: string[] = [];
      do {
        if (this.token.type !== "name") throw new Error("expected a name after for");
        names.push(this.token.text);
        this.at++;
      } while (this.take(","));
      this.expect("in");
      const list = this.or();
      const tests: Compiled[] = [];
      while (this.take("if")) tests.push(this.or());
      loops.push({ names, list, tests });
    }
    function* run(s: Scope, depth: number): IterableIterator<Value> {
      if (depth === loops.length) {
        yield value(s);
        return;
      }
      const { names, list, tests } = loops[depth];
      for (const item of iterate(list(s))) {
        const vars = newVars(s.vars);
        if (names.length === 1) vars[names[0]] = item;
        else {
          const values = toArray(item);
          names.forEach((name, i) => (vars[name] = values[i]));
        }
        const inner = { vars, random: s.random };
        if (tests.every((test) => truthy(test(inner)))) yield* run(inner, depth + 1);
      }
    }
    return (s) => run(s, 0);
  }

  private atom(): Compiled {
    const { type, text } = this.token;
    if (type === "num") {
      this.at++;
      const [whole, decimals = ""] = text.split(".");
      const value = new Num(BigInt(whole + decimals), 10n ** BigInt(decimals.length));
      return () => value;
    }
    if (type === "str") {
      this.at++;
      return () => text;
    }
    if (type === "fstr") {
      this.at++;
      return compileTemplate(text);
    }
    if (type === "name" && !KEYWORDS.has(text)) {
      this.at++;
      if (text === "True" || text === "False") return () => text === "True";
      if (text === "None") return () => null;
      return (s) => {
        const value = s.vars[text];
        if (value === undefined) throw new Error(`"${text}" is not defined`);
        return value;
      };
    }
    if (this.take("[")) {
      const start = this.at;
      if (!this.is("]") && !this.is("*")) {
        const value = this.expression();
        if (this.is("for")) {
          const loop = this.comprehension(value);
          this.expect("]");
          return (s) => [...loop(s)];
        }
      }
      this.at = start;
      return this.items(null, "]");
    }
    if (this.take("(")) {
      if (this.take(")")) return () => new Tuple([]);
      const start = this.at;
      if (!this.is("*")) {
        const value = this.expression();
        if (this.is("for")) {
          const loop = this.comprehension(value);
          this.expect(")");
          return loop;
        }
        if (this.take(")")) return value;
      }
      this.at = start;
      const items = this.items(null, ")");
      return (s) => new Tuple(items(s));
    }
    if (this.take("{")) {
      const entries: [Compiled, Compiled][] = [];
      while (!this.take("}")) {
        const key = this.expression();
        this.expect(":");
        entries.push([key, this.expression()]);
        if (!this.is("}")) this.expect(",");
      }
      return (s) => {
        const dict = new Dict();
        for (const [key, value] of entries) dict.set(key(s), value(s));
        return dict;
      };
    }
    throw new Error(type === "end" ? "unexpected end" : `unexpected "${text}"`);
  }
}

export const compileExpression = (source: string): Compiled =>
  new Parser(source).parse();

/** Text with values in it, such as `{a} \times {b:fraction}`. `{{` and `}}` are plain braces. */
export const compileTemplate = (source: string): ((s: Scope) => string) => {
  const parts: (string | ((s: Scope) => string))[] = [];
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if ((c === "{" || c === "}") && source[i + 1] === c) {
      parts.push(c);
      i += 2;
    } else if (c === "}") throw new Error("a single } must be written as }}");
    else if (c === "{") {
      const start = ++i;
      let depth = 0;
      let quote = "";
      let colon = -1;
      for (; i < source.length; i++) {
        const x = source[i];
        if (quote) {
          if (x === quote) quote = "";
        } else if (x === '"' || x === "'") quote = x;
        else if (colon < 0 && "([{".includes(x)) depth++;
        else if (x === "}" && depth === 0) break;
        else if (colon < 0 && ")]}".includes(x)) depth--;
        else if (x === ":" && depth === 0 && colon < 0) colon = i;
      }
      if (i >= source.length) throw new Error("a { is never closed");
      const value = compileExpression(source.slice(start, colon < 0 ? i : colon));
      const spec = colon < 0 ? "" : source.slice(colon + 1, i);
      parts.push((s) => show(value(s), spec));
      i++;
    } else {
      let end = i;
      while (end < source.length && source[end] !== "{" && source[end] !== "}") end++;
      parts.push(source.slice(i, end));
      i = end;
    }
  }
  return (s) => parts.map((p) => (typeof p === "string" ? p : p(s))).join("");
};
