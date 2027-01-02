import { compileExpression, compileTemplate, GLOBALS, newVars, truthy, type Value } from "./language.ts";
import { Num } from "./number.ts";
import { type Part, type Question, type Reading, readQuestion } from "./question.ts";

export interface SearchRule {
  match: string;
  if?: string;
  why: string;
  start?: string;
  rank: 1 | 2 | 3;
}
export const SEARCH_RULES =
  "trick_search?select=rules,trick:mathgen_models!inner(name)&trick.hidden=is.false&order=model_id";

export interface SearchableTrick {
  name: string;
  rules: SearchRule[];
}
export interface FoundTrick {
  name: string;
  why: string;
  start?: string;
}

export type Pattern = { kind: string; parts: Pattern[] } | { name: string; isWhole: boolean } | { value: Num };
type Names = Record<string, Num>;

const TOKEN = /\s*(?:(\d+)|([A-Za-z_]\w*)|([(),]))/y;

export const compilePattern = (source: string): Pattern => {
  const tokens: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.trimEnd().length) {
    const m = TOKEN.exec(source);
    if (!m) throw new Error(`cannot read the pattern "${source}"`);
    tokens.push(m[1] ?? m[2] ?? m[3]);
  }
  let at = 0;
  const read = (): Pattern => {
    const token = tokens[at++];
    if (/^\d/.test(token)) return { value: new Num(BigInt(token)) };
    if (!/^[A-Za-z]/.test(token ?? "")) throw new Error(`cannot read the pattern "${source}"`);
    if (token === "any" && /^[A-Za-z]/.test(tokens[at] ?? "")) {
      return { name: tokens[at++], isWhole: false };
    }
    if (tokens[at] !== "(") return { name: token, isWhole: /^[a-z]/.test(token) };
    const parts: Pattern[] = [];
    do {
      at++;
      parts.push(read());
    } while (tokens[at] === ",");
    if (tokens[at++] !== ")") throw new Error(`a ( is never closed in "${source}"`);
    return { kind: token, parts };
  };
  const pattern = read();
  if (at !== tokens.length || !("kind" in pattern)) {
    throw new Error(`cannot read the pattern "${source}"`);
  }
  return pattern;
};

export const namesIn = (pattern: Pattern): Set<string> =>
  "kind" in pattern
    ? new Set(pattern.parts.flatMap((part) => [...namesIn(part)]))
    : new Set("name" in pattern ? [pattern.name] : []);

const ANY_ORDER = new Set(["times", "plus", "gcd", "lcm", "compare"]);

export function* matches(pattern: Pattern, part: Part, names: Names): IterableIterator<Names> {
  if ("value" in pattern) {
    if (part instanceof Num && part.cmp(pattern.value) === 0) yield names;
  } else if ("name" in pattern) {
    if (!(part instanceof Num)) return;
    const { name, isWhole } = pattern;
    if (isWhole && !part.isInteger) return;
    if (!(name in names)) yield { ...names, [name]: part };
    else if (names[name].cmp(part) === 0) yield names;
  } else {
    if (part instanceof Num || part.kind !== pattern.kind) return;
    if (part.parts.length !== pattern.parts.length) return;
    yield* matchParts(pattern.parts, part.parts, names);
    if (ANY_ORDER.has(pattern.kind) && part.parts.length === 2) {
      yield* matchParts(pattern.parts, [part.parts[1], part.parts[0]], names);
    }
  }
}
function* matchParts(patterns: Pattern[], parts: Part[], names: Names): IterableIterator<Names> {
  if (!patterns.length) {
    yield names;
    return;
  }
  for (const next of matches(patterns[0], parts[0], names)) {
    yield* matchParts(patterns.slice(1), parts.slice(1), next);
  }
}

const asNum = (v: Value) => {
  if (!(v instanceof Num)) throw new Error("expected a number");
  return v;
};

const draw = (x: Num) => {
  const size = x.abs();
  const front = size.floor();
  if (x.isInteger) return x.format().replace("-", "−");
  return `${x.num < 0n ? "−" : ""}${front || ""}{${size.num - front * size.den}/${size.den}}`;
};

const HELPERS: Record<string, Value> = {
  math: ([v]: Value[]) => draw(asNum(v)),
  signed: ([v]: Value[]) => {
    const x = asNum(v);
    return x.num < 0n ? `(${draw(x)})` : draw(x);
  },
  divide: ([a, b]: Value[]) => {
    const [x, y] = [asNum(a), asNum(b)];
    const left = x.mod(y);
    return `${x.floorDiv(y).format()}${left.num ? `R${left.format()}` : ""}`;
  },
};

type Text = ReturnType<typeof compileTemplate>;
interface Compiled {
  pattern: Pattern;
  test: ReturnType<typeof compileExpression> | null;
  why: Text;
  start: Text | null;
  rank: number;
}
const compiled = new Map<string, Compiled>();

export const compileRule = (rule: SearchRule): Compiled => {
  const key = JSON.stringify(rule);
  let result = compiled.get(key);
  if (!result) {
    result = {
      pattern: compilePattern(rule.match),
      test: rule.if ? compileExpression(rule.if) : null,
      why: compileTemplate(rule.why),
      start: rule.start ? compileTemplate(rule.start) : null,
      rank: rule.rank,
    };
    compiled.set(key, result);
  }
  return result;
};

const applyRule = (rule: SearchRule, question: Question) => {
  const { pattern, test, why, start, rank } = compileRule(rule);
  for (const names of matches(pattern, question, {})) {
    const vars = Object.assign(newVars(GLOBALS), HELPERS, names);
    const scope = { vars, random: () => 0 };
    if (test && !truthy(test(scope))) continue;
    return { rank, why: why(scope), start: start?.(scope) };
  }
  return null;
};

type OnError = (name: string, error: unknown) => void;

const findTricks = (
  { question, also }: Pick<Reading, "question" | "also">,
  tricks: SearchableTrick[],
  onError: OnError,
) => {
  const found: (FoundTrick & { rank: number })[] = [];
  for (const { name, rules } of tricks) {
    for (const rule of rules) {
      try {
        const result = applyRule(rule, question) ?? (also && applyRule(rule, also));
        if (!result) continue;
        found.push({ name, ...result });
        break;
      } catch (error) {
        onError(name, error);
      }
    }
  }
  return found.sort((a, b) => a.rank - b.rank);
};

export const ranksFor = (text: string, tricks: SearchableTrick[], onError: OnError = () => {}) => {
  const reading = readQuestion(text);
  const found = reading ? findTricks({ question: reading.question }, tricks, onError) : [];
  return new Map(found.map(({ name, rank }) => [name, rank]));
};

export const search = (
  text: string,
  tricks: SearchableTrick[],
  onError: OnError = () => {},
): { problem: string | null; tricks: FoundTrick[] } => {
  const reading = readQuestion(text);
  if (!reading) return { problem: null, tricks: [] };
  return {
    problem: reading.shown,
    tricks: findTricks(reading, tricks, onError).map(({ name, why, start }) => ({ name, why, start })),
  };
};
