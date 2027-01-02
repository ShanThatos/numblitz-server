import {
  compileExpression,
  compileTemplate,
  equal,
  fromJson,
  GLOBALS,
  isList,
  iterate,
  type Json,
  newVars,
  type Scope,
  show,
  toJson,
  truthy,
  type Value,
} from "./language.ts";
import { compileAbout, compileDraw, type Draft as FigureDraft, type Figure, finishFigure } from "./figure.ts";
import { Num } from "./number.ts";
import type { Part } from "./question.ts";
import { type RandomInt, secureRandomInt } from "./random.ts";
import { compilePattern, matches, namesIn, type Pattern } from "./search.ts";
import {
  compileLines,
  compileVar,
  type Draft as WayDraft,
  type Line,
  readLines,
  runLines,
  type Source,
  tidy,
} from "./ways.ts";

export interface Trick {
  name: string;
  code: string;
  format: string;
  units: string;
  rtl: boolean;
  rules?: string;
}

export interface Made {
  by: string;
  numbers: Record<string, Json>;
}

export type Test = "number sense" | "general math" | "choices";

export interface Problem {
  name: string;
  question: string;
  choices: string[] | null;
  answer: string;
  format: string;
  units: string;
  rtl: boolean;
  any_form: boolean;
  figure?: Figure;
}

interface Draft extends Omit<Problem, "figure"> {
  figure: FigureDraft;
  questions: Set<string>;
  numChoices: number;
  order: string[] | null;
  key: Value[] | null;
}

export interface Asked {
  problem: Problem;
  key: Value[] | null;
  /** It must not reach the browser with the question. */
  made?: Made;
  wrong: Num[][];
}

type Directive = (scope: Scope, draft: Draft) => boolean | void;

// Some tricks reject over 90% of attempts, so a low limit makes requests fail at random.
const MAX_TRIES = 1000;

const ANSWER_FORMATS: [string, RegExp][] = [
  ["number", /^\$-?\d+\$$/],
  ["decimal", /^\$-?\d*\.\d+\$$/],
  ["fraction", /^\$-?\\frac{\d+}{\d+}\$$/],
  ["mixed", /^\$-?\d+\\frac{\d+}{\d+}\$$/],
];

const recognizeFormat = (answer: string) => {
  const match = ANSWER_FORMATS.find(([, pattern]) => pattern.test(answer));
  if (!match) throw new Error(`no answer format fits ${answer}`);
  return match[0];
};

const FORMATS = [...ANSWER_FORMATS.map(([format]) => format), "money"];
const FREE_FORMATS = ["auto", "decimal", "fraction", "mixed"];

const takesAnyForm = (trickFormat: string, { format, units }: Draft) =>
  FREE_FORMATS.includes(trickFormat) && format !== "money" && !units.startsWith("(");

const asChoices = (v: Value) => [...(isList(v) ? iterate(v) : [v])].map((x) => `$${show(x)}$`);

const needsChoices = (draft: Draft) => {
  if (draft.format !== "multiplechoice") {
    throw new Error("choices only work in multiple choice tricks");
  }
};

const DIRECTIVES: Record<string, (text: string) => Directive> = {
  var: (text) => {
    const { name, value } = compileVar(text);
    return (scope) => {
      scope.vars[name] = value(scope);
    };
  },
  condition: (text) => {
    const test = compileExpression(text);
    return (scope) => truthy(test(scope));
  },
  question: (text) => {
    const question = compileTemplate(`$${text}$`);
    return (scope, draft) => {
      draft.questions.add(question(scope));
    };
  },
  textquestion: (text) => {
    const question = compileTemplate(text);
    return (scope, draft) => {
      draft.questions.add(question(scope));
    };
  },
  answer: (text) => {
    const answer = compileTemplate(`$${text}$`);
    return (scope, draft) => {
      draft.answer = answer(scope);
      if (draft.format === "auto") draft.format = recognizeFormat(draft.answer);
    };
  },
  choices: (text) => {
    const choices = compileExpression(text);
    return (scope, draft) => {
      needsChoices(draft);
      draft.choices = [...(draft.choices ?? []), ...asChoices(choices(scope))];
    };
  },
  numchoices: (text) => {
    const count = compileExpression(text);
    return (scope, draft) => {
      needsChoices(draft);
      const n = count(scope);
      if (!(n instanceof Num) || n.toInt() < 2 || n.toInt() > 5) {
        throw new Error("@numchoices must be from 2 to 5");
      }
      draft.numChoices = n.toInt();
    };
  },
  order: (text) => {
    const order = compileExpression(text);
    return (scope, draft) => {
      needsChoices(draft);
      draft.order = asChoices(order(scope));
    };
  },
  key: (text) => {
    const key = compileExpression(text);
    return (scope, draft) => {
      const value = key(scope);
      if (!Array.isArray(value) || value.length < 2 || typeof value[0] !== "string") {
        throw new Error("@key must be a list that starts with a name");
      }
      draft.key = value;
    };
  },
  format: (text) => {
    const format = compileTemplate(text);
    return (scope, draft) => {
      draft.format = format(scope);
      if (!FORMATS.includes(draft.format)) throw new Error(`no format "${draft.format}"`);
    };
  },
  draw: (text) => {
    const draw = compileDraw(text);
    return (scope, draft) => draw(scope, draft.figure);
  },
  drawing: (text) => {
    const about = compileAbout(text);
    return (scope, draft) => about(scope, draft.figure);
  },
  units: (text) => {
    const units = compileTemplate(text);
    return (scope, draft) => {
      draft.units = units(scope);
    };
  },
};

export const groupOf = (code: string): string[] | null =>
  /^\s*@group\s/.test(code) ? code.trim().split(/\s+/).slice(1) : null;

const noRandom: RandomInt = () => {
  throw new Error("only the lines above @read can be random");
};

interface Read {
  pattern: Pattern | null;
  names: string[];
  others: { name: string; value: ReturnType<typeof compileExpression>; fixed?: Value }[];
}

const compileRead = (text: string): Read => {
  const [source, ...rest] = text.split(/\s+with\s+/);
  const pattern = compilePattern(source);
  const others = rest.length
    ? rest.join(" with ").split(/,\s*(?=[A-Za-z_]\w*\s*=(?!=))/).map((part) => {
      const { name, value } = compileVar(part);
      try {
        return { name, value, fixed: value({ vars: newVars(GLOBALS), random: noRandom }) };
      } catch {
        return { name, value };
      }
    })
    : [];
  return { pattern, names: [...namesIn(pattern)], others };
};

const NUMBER = /^(-?)(?:(\d*)\\frac\{(\d+)\}\{(\d+)\}|(\d[\d,]*)?(?:\.(\d+))?)$/;

const readValue = (text: string): Value => {
  const [, minus, whole, top, bottom, digits = "", places = ""] = NUMBER.exec(text) ?? [];
  if (minus === undefined || !(bottom || digits || places)) return text;
  const size = bottom
    ? new Num(BigInt(whole || 0) * BigInt(bottom) + BigInt(top), BigInt(bottom))
    : new Num(BigInt(digits.replace(/,/g, "") + places), 10n ** BigInt(places.length));
  return minus ? new Num(-size.num, size.den) : size;
};

type Text = (question: string) => Names | null;

const compileText = (source: string): Text => {
  const names: { name: string; isList: boolean }[] = [];
  const pattern = source
    .split(/(\{\{|\}\}|\{[A-Za-z_]\w*(?::list)?\})/)
    .map((part) => {
      if (part === "{{" || part === "}}") return `\\${part[0]}`;
      const [, name, list] = /^\{(\w+)(:list)?\}$/.exec(part) ?? [];
      if (!name) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      names.push({ name, isList: !!list });
      return "(.+?)";
    })
    .join("");
  const regex = new RegExp(`^${pattern}$`);
  return (question) => {
    const values = regex.exec(question)?.slice(1);
    if (!values) return null;
    const found: Names = {};
    for (const [i, { name, isList }] of names.entries()) {
      const value = isList ? values[i].split(/, */).map(readValue) : readValue(values[i]);
      if (found[name] !== undefined && !equal(found[name], value)) return null;
      found[name] = value;
    }
    return found;
  };
};

interface Way {
  fits: ReturnType<typeof compileExpression> | null;
  lines: Line[];
  section?: string;
}
interface Compiled {
  pick: Directive[];
  reads: Read[];
  texts: Text[];
  problem: Directive[];
  plain: ReturnType<typeof compileExpression>[];
  ways: Way[];
  wrong: ReturnType<typeof compileExpression>[];
}

const compileDirectives = (lines: Source[]) =>
  lines.map(({ name, text }) => {
    if (!Object.hasOwn(DIRECTIVES, name)) throw new Error(`cannot read the line "@${name} ${text}"`);
    return DIRECTIVES[name](text);
  });

const HANDS_OVER = ["read", "given"];
const NOT_IN_PROBLEM = [...HANDS_OVER, "text", "plain"];

const compileTrick = (code: string): Compiled => {
  const lines = readLines(code);
  const indexOr = (index: number, other: number) => index < 0 ? other : index;
  const start = indexOr(lines.findIndex(({ name }) => HANDS_OVER.includes(name)), lines.length);
  const end = indexOr(lines.findIndex(({ name }) => name === "way"), lines.length);
  if (end < start) throw new Error("a @way needs a @read or @given before it");
  const middle = lines.slice(start, end);
  const isAsking = ({ name }: Source) => name === "question" || name === "textquestion";
  if (middle.some(isAsking)) throw new Error("the question must stand above @read and @given");

  const ways: { fits: string; lines: Source[] }[] = [];
  for (const line of lines.slice(end).filter(({ name }) => name !== "wrong")) {
    if (line.name === "way") ways.push({ fits: line.text, lines: [] });
    else ways[ways.length - 1].lines.push(line);
  }
  return {
    pick: compileDirectives(lines.slice(0, start)),
    reads: middle.filter(({ name }) => HANDS_OVER.includes(name)).map(({ name, text }) =>
      name === "read" ? compileRead(text) : { pattern: null, names: text.split(/\s*,\s*/), others: [] }
    ),
    texts: middle.filter(({ name }) => name === "text").map(({ text }) => compileText(text)),
    problem: compileDirectives(middle.filter(({ name }) => !NOT_IN_PROBLEM.includes(name))),
    plain: middle.filter(({ name }) => name === "plain").map(({ text }) => compileExpression(text)),
    ways: ways.map(({ fits, lines }) => ({
      fits: fits ? compileExpression(fits) : null,
      lines: compileLines(lines.filter(({ name }) => name !== "section")),
      section: lines.find(({ name }) => name === "section")?.text,
    })),
    wrong: lines.slice(end).filter(({ name }) => name === "wrong").map(({ text }) => compileExpression(text)),
  };
};

const compiled = new Map<string, Compiled>();
const compile = (code: string) => {
  let trick = compiled.get(code);
  if (!trick) {
    trick = compileTrick(code);
    compiled.set(code, trick);
  }
  return trick;
};

const newDraft = ({ name, format, units, rtl }: Trick): Draft => ({
  name,
  question: "",
  choices: null,
  answer: "",
  format,
  units,
  rtl,
  any_form: false,
  figure: { about: "", items: [] },
  questions: new Set(),
  numChoices: 5,
  order: null,
  key: null,
});

export type Names = Record<string, Value>;

const scopeOf = (numbers: Names): Scope => ({
  vars: Object.assign(newVars(GLOBALS), numbers),
  random: noRandom,
});

const run = (lines: Directive[], scope: Scope, draft: Draft) => lines.every((line) => line(scope, draft) !== false);

const isFixed = ({ others }: Read, numbers: Names) =>
  others.every(({ name, fixed }) => fixed === undefined || numbers[name] !== undefined && equal(numbers[name], fixed));

const readOthers = (others: Read["others"], text: Names): Names => {
  const { vars } = scopeOf(text);
  return Object.fromEntries(
    others.map(({ name, value }) => [name, value({ vars, random: noRandom })]),
  );
};

const handOver = (reads: Read[], picked: Scope): Names => {
  const read = reads.find((read) => isFixed(read, picked.vars));
  if (!read) throw new Error("no @read fits these numbers");
  const fromText = read.others.filter(({ name }) => picked.vars[name] === undefined);
  return Object.fromEntries(
    [...read.names, ...read.others.filter((x) => !fromText.includes(x)).map(({ name }) => name)]
      .map((name) => {
        const value = picked.vars[name];
        if (value === undefined) throw new Error(`@read needs "${name}"`);
        return [name, value];
      }),
  );
};

const sample = (items: string[], count: number, random: RandomInt) => {
  const pool = [...items];
  for (let i = 0; i < count; i++) {
    const j = i + random(pool.length - i);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
};

const placeChoices = (draft: Draft, random: RandomInt) => {
  const wrong = [...new Set(draft.choices ?? [])].filter((x) => x !== draft.answer).sort();
  const count = draft.numChoices - 1;
  if (wrong.length < count) throw new Error("not enough different choices");
  let choices = sample(wrong, count, random);
  choices.splice(random(count + 1), 0, draft.answer);

  const { order } = draft;
  if (order) {
    if (choices.some((x) => !order.includes(x))) {
      throw new Error("a choice is missing from @order");
    }
    choices = order.filter((x) => choices.includes(x));
  }
  draft.choices = choices;
  draft.answer = String.fromCharCode(65 + choices.indexOf(draft.answer));
};

export class Generator {
  private lines: Compiled;
  private rules: Directive[];

  constructor(
    private trick: Trick,
    private random: RandomInt = secureRandomInt,
    private onError: (error: unknown) => void = () => {},
  ) {
    this.lines = compile(trick.code);
    this.rules = compileDirectives(readLines(trick.rules ?? ""));
  }

  generate(): Asked {
    let lastError: unknown;
    for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
      // One unlucky set of numbers must not cost someone their whole quiz.
      try {
        const result = this.attempt();
        if (result) return result;
      } catch (error) {
        lastError = error;
        this.onError(error);
      }
    }
    throw new Error(`${this.trick.name} rejected ${MAX_TRIES} attempts in a row`, {
      cause: lastError,
    });
  }

  private attempt(): Asked | null {
    const { trick, random } = this;
    const { pick, reads, problem, wrong } = this.lines;
    const scope: Scope = { vars: newVars(GLOBALS), random };
    const draft = newDraft(trick);
    if (!run(pick, scope, draft)) return null;
    let made: Made | undefined;
    if (reads.length) {
      const numbers = handOver(reads, scope);
      const known = scopeOf(numbers);
      if (!run(problem, known, draft)) return null;
      made = {
        by: trick.name,
        numbers: Object.fromEntries(
          Object.entries(numbers).map(([name, value]) => [name, toJson(value)]),
        ),
      };
      Object.assign(scope.vars, known.vars);
    }
    if (!run(this.rules, scope, draft)) return null;

    const questions = [...draft.questions].sort();
    if (questions.length) draft.question = questions[random(questions.length)];
    if (draft.format === "multiplechoice") placeChoices(draft, random);
    const { name, question, choices, answer, format, units, rtl } = draft;
    const any_form = takesAnyForm(trick.format, draft);
    const figure = finishFigure(draft.figure);
    return {
      problem: { name, question, choices, answer, format, units, rtl, any_form, ...(figure && { figure }) },
      key: draft.key,
      ...(made && { made }),
      wrong: wrong.map((list) =>
        [...iterate(list(scope))].map((value) => {
          if (!(value instanceof Num)) throw new Error("@wrong needs a list of numbers");
          return value;
        })
      ),
    };
  }
}

export function* readNumbers(trick: Trick, find: (pattern: Pattern) => Iterable<Names>, text: Names) {
  const { reads, texts } = compile(trick.code);
  for (const readText of texts) {
    const found = typeof text.question === "string" && readText(text.question);
    if (found) yield { ...text, ...found };
  }
  for (const { pattern, others } of reads) {
    for (const found of pattern ? find(pattern) : []) {
      let rest: Names;
      try {
        rest = readOthers(others, { ...text, ...found });
      } catch {
        continue;
      }
      yield { ...found, ...rest };
    }
  }
}

export function* savedNumbers(trick: Trick, made: Made, text: Names): IterableIterator<Names> {
  const numbers = Object.fromEntries(
    Object.entries(made.numbers).map(([name, value]) => [name, fromJson(value)]),
  );
  const read = compile(trick.code).reads.find((read) => isFixed(read, numbers));
  if (!read) return;
  if (!read.pattern) {
    yield { ...text, ...numbers };
    return;
  }
  const fill = (pattern: Pattern): Part => {
    if ("value" in pattern) return pattern.value;
    if ("kind" in pattern) return { kind: pattern.kind, parts: pattern.parts.map(fill) };
    const value = numbers[pattern.name];
    if (!(value instanceof Num)) throw new Error(`"${pattern.name}" is missing`);
    return value;
  };
  const missing = read.others.filter(({ name }) => numbers[name] === undefined);
  for (const names of matches(read.pattern, fill(read.pattern), {})) {
    yield { ...numbers, ...names, ...readOthers(missing, { ...text, ...numbers, ...names }) };
  }
}

export const hasFigure = ({ code }: Trick) => /^\s*@draw\s/m.test(code);

export const hasWays = ({ code }: Trick) => compile(code).reads.length > 0;

export interface TopicNames {
  title?: string;
  category?: string;
  sections?: Map<string, string>;
}

export const solveFrom = (
  trick: Trick,
  readings: Iterable<Names>,
  answer: string,
  test: Test,
  names: TopicNames = {},
): WayDraft[] | null | undefined => {
  const { problem, plain, ways } = compile(trick.code);
  const scopes = [...readings].map((numbers) => scopeOf({ ...numbers, test })).filter((scope) => {
    const draft = newDraft(trick);
    try {
      return run(problem, scope, draft) && draft.answer === answer;
    } catch {
      // Such as a root that isn't whole: a trick only has to work for its own numbers.
      return false;
    }
  });
  if (!scopes.length) return undefined;
  if (test !== "choices" && scopes.some((scope) => plain.some((isPlain) => truthy(isPlain(scope))))) {
    return null;
  }
  for (const { fits, lines, section } of ways) {
    for (const { vars } of scopes) {
      const scope: Scope = { vars: newVars(vars), random: noRandom };
      const solutions: WayDraft[] = [];
      if ((!fits || truthy(fits(scope))) && runLines(lines, scope, solutions)) {
        const name = names.sections?.get(section ?? "");
        return tidy(solutions, name ?? names.title).map((solution) => ({ ...solution, ...(name && { section }) }));
      }
    }
  }
  return null;
};

export const partsOf = <T extends Trick>(
  tricks: Map<string, T>,
  name: string,
  groups: string[] = [],
): T[] => {
  const trick = tricks.get(name);
  if (!trick || groups.includes(name)) return [];
  const group = groupOf(trick.code);
  return group ? group.flatMap((x) => partsOf(tricks, x, [...groups, name])) : [trick];
};

export type QuizProblem = Problem & { made?: Made };

const pickGenerator = <T extends { chance: number }>(makers: T[], random: RandomInt) => {
  let left = random(makers.reduce((sum, { chance }) => sum + chance, 0));
  return makers.find(({ chance }) => (left -= chance) < 0)!;
};

export const generateQuiz = (
  tricks: (Trick & { chance?: number })[],
  amount: number,
  random: RandomInt = secureRandomInt,
  onError?: (error: unknown) => void,
): QuizProblem[] => {
  if (!tricks.length) throw new Error("no tricks to generate from");
  const makers = tricks.map((trick) => ({
    generator: new Generator(trick, random, onError),
    chance: trick.chance ?? 1,
  }));
  const problems: QuizProblem[] = [];
  const keys: (Value[] | null)[] = [];
  let failures = 0;
  let { generator } = makers[0];

  while (problems.length < amount) {
    if (failures === 0 || failures > 10) ({ generator } = pickGenerator(makers, random));
    const { problem, key: ownKey, made } = generator.generate();
    const { name, question, figure } = problem;
    const key = ownKey ?? (figure ? [name, question, figure.about] : null);
    if (failures === 60) throw new Error("could not find enough different problems");

    let recent = keys;
    if (failures >= 50 || (failures >= 20 && keys.length < 10)) recent = keys.slice(-2);
    else if (failures >= 20) recent = keys.slice(Math.floor((keys.length - 5) / 5) * 5);

    if (key?.length && recent.some((k) => k && equal(k, key))) {
      failures++;
      continue;
    }
    failures = 0;
    problems.push(figure && made ? { ...problem, made } : problem);
    keys.push(key);
  }
  return problems;
};
