// Turns a trick's code into problems.

import {
  compileExpression,
  compileTemplate,
  equal,
  GLOBALS,
  isList,
  iterate,
  newVars,
  show,
  truthy,
  type Scope,
  type Value,
} from "./language.ts";
import { Num } from "./number.ts";
import { type RandomInt, secureRandomInt } from "./random.ts";

export interface Trick {
  name: string;
  code: string;
  format: string;
  units: string;
  rtl: boolean;
}

export interface Problem {
  name: string;
  question: string;
  choices: string[] | null;
  answer: string;
  format: string;
  units: string;
  rtl: boolean;
  /** The question doesn't say how to write the answer, so 2.5, 5/2 and 2 1/2 are all right. */
  any_form: boolean;
}

interface Draft extends Problem {
  questions: Set<string>;
  numChoices: number;
  order: string[] | null;
  key: Value[] | null;
}

export interface Asked {
  problem: Problem;
  key: Value[] | null;
}

type Step = (scope: Scope, draft: Draft) => boolean | void;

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

/** Units in brackets, such as "(fraction)", say how to write the answer. */
const takesAnyForm = (trickFormat: string, { format, units }: Draft) =>
  FREE_FORMATS.includes(trickFormat) && format !== "money" && !units.startsWith("(");

const asChoices = (v: Value) =>
  [...(isList(v) ? iterate(v) : [v])].map((x) => `$${show(x)}$`);

const needsChoices = (draft: Draft) => {
  if (draft.format !== "multiplechoice")
    throw new Error("choices only work in multiple choice tricks");
};

const DIRECTIVES: Record<string, (text: string) => Step> = {
  var: (text) => {
    const split = text.indexOf("=");
    if (split < 0) throw new Error("@var needs a name and a value");
    const name = text.slice(0, split).trim();
    const value = compileExpression(text.slice(split + 1));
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
      if (!(n instanceof Num) || n.toInt() < 2 || n.toInt() > 5)
        throw new Error("@numchoices must be from 2 to 5");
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
      if (!Array.isArray(value) || value.length < 2 || typeof value[0] !== "string")
        throw new Error("@key must be a list that starts with a name");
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
  units: (text) => {
    const units = compileTemplate(text);
    return (scope, draft) => {
      draft.units = units(scope);
    };
  },
};

export const groupOf = (code: string): string[] | null =>
  /^\s*@group\s/.test(code) ? code.trim().split(/\s+/).slice(1) : null;

const compileTrick = (code: string): Step[] =>
  code
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [, name, text] = /^@(\w+)\s+(.*)$/.exec(line) ?? [];
      if (!name || !Object.hasOwn(DIRECTIVES, name))
        throw new Error(`cannot read the line "${line}"`);
      return DIRECTIVES[name](text.trim());
    });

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
    if (choices.some((x) => !order.includes(x)))
      throw new Error("a choice is missing from @order");
    choices = order.filter((x) => choices.includes(x));
  }
  draft.choices = choices;
  draft.answer = String.fromCharCode(65 + choices.indexOf(draft.answer));
};

export class Generator {
  private steps: Step[];

  constructor(
    private trick: Trick,
    private random: RandomInt = secureRandomInt,
    private onError: (error: unknown) => void = () => {},
  ) {
    this.steps = compileTrick(trick.code);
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
    const { name, format, units, rtl } = this.trick;
    const { random } = this;
    const scope: Scope = { vars: newVars(GLOBALS), random };
    const draft: Draft = {
      name,
      question: "",
      choices: null,
      answer: "",
      format,
      units,
      rtl,
      any_form: false,
      questions: new Set(),
      numChoices: 5,
      order: null,
      key: null,
    };
    if (!this.steps.every((step) => step(scope, draft) !== false)) return null;

    const questions = [...draft.questions].sort();
    if (questions.length) draft.question = questions[random(questions.length)];
    if (draft.format === "multiplechoice") placeChoices(draft, random);
    const { question, choices, answer } = draft;
    const any_form = takesAnyForm(format, draft);
    return {
      problem: { name, question, choices, answer, format: draft.format, units: draft.units, rtl, any_form },
      key: draft.key,
    };
  }
}

/** Avoids repeats within a quiz. As a trick runs out of new problems, repeats are allowed further apart. */
export const generateQuiz = (
  tricks: Trick[],
  amount: number,
  random: RandomInt = secureRandomInt,
  onError?: (error: unknown) => void,
): Problem[] => {
  if (!tricks.length) throw new Error("no tricks to generate from");
  const generators = tricks.map((trick) => new Generator(trick, random, onError));
  const problems: Problem[] = [];
  const keys: (Value[] | null)[] = [];
  let failures = 0;
  let generator = generators[0];

  while (problems.length < amount) {
    if (failures === 0 || failures > 10) generator = generators[random(generators.length)];
    const { problem, key } = generator.generate();
    if (failures === 60) throw new Error("could not find enough different problems");

    let recent = keys;
    if (failures >= 50 || (failures >= 20 && keys.length < 10)) recent = keys.slice(-2);
    else if (failures >= 20) recent = keys.slice(Math.floor((keys.length - 5) / 5) * 5);

    if (key?.length && recent.some((k) => k && equal(k, key))) {
      failures++;
      continue;
    }
    failures = 0;
    problems.push(problem);
    keys.push(key);
  }
  return problems;
};
