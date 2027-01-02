import { deepStrictEqual as same } from "node:assert/strict";
import type { Level, Question } from "../functions/contest/build.ts";
import { solveTest, type SolvingTopic } from "../functions/contest/solutions.ts";
import type { Trick } from "../functions/problems/generator.ts";
import { createComparison } from "../functions/problems/easiest.ts";
import { methodsOf, namesOf } from "../functions/problems/steps.ts";

const trick = (name: string, ways: string): Trick => ({
  name,
  code: String.raw`
@var a = rand(10, 99)
@var b = rand(10, 99)
@question ${"$"}{a} \times {b}${"$"}
@read times(a, b)
@answer {a * b}
${ways}`,
  format: "number",
  units: "",
  rtl: false,
});

const TRICKS = [
  trick(
    "paper",
    String.raw`@way
@var ones = b % 10
@var tens = b - ones
@step Multiply by the ones.
@math ${"$"}{a} \times {ones} = {a * ones}${"$"}
@step Multiply by the tens.
@math ${"$"}{a} \times {tens} = {a * tens}${"$"}
@step Add.
@math ${"$"}{a * ones} + {a * tens} = {a * b}${"$"}`,
  ),
  trick(
    "middle_square",
    String.raw`@way
@var m = (a + b) // 2
@step Square the middle.
@math ${"$"}{m} \times {m} = {m * m}${"$"}
@step Subtract 1.
@math ${"$"}{m * m} - 1 = {a * b}${"$"}`,
  ),
];
const byName = new Map(TRICKS.map((x) => [x.name, x]));
const METHODS = new Map(TRICKS.map(({ name }) => [name, methodsOf(byName, name, namesOf([{ name, title: name }]))]));

const topic = (name: string, condition: string): SolvingTopic => ({
  name,
  rules: [{ match: "times(a, b)", if: condition, why: "", rank: 1 }],
  isMental: true,
  isElementary: true,
});
const PAPER = topic("paper", "True");
const SQUARE = topic("middle_square", "a - b in [2, -2]");

const ask = (a: number, b: number, more: Partial<Question> = {}): Question => ({
  name: "paper",
  question: String.raw`$${a} \times ${b}$`,
  choices: null,
  answer: `$${a * b}$`,
  format: "number",
  units: "",
  rtl: false,
  any_form: true,
  ...more,
});

const solve = (question: Question, topics = [PAPER, SQUARE], subject = "number_sense", level: Level = "middle") => {
  const { tricks, solutions } = solveTest(METHODS, topics, { questions: [question], subject, level });
  return [tricks[0], solutions[0]?.[0].name];
};

Deno.test("a test shows the easiest way, whichever topic made the question", () => {
  same(solve(ask(49, 51)), ["middle_square", "middle_square"]);
  same(solve(ask(49, 58)), ["paper", "paper"]);
  same(solve(ask(49, 51, { name: "middle_square" })), ["middle_square", "middle_square"]);
});

Deno.test("when the work is the same, only a much more specific topic takes over", () => {
  const ways = TRICKS.find(({ name }) => name === "middle_square")!;
  const methods = new Map(["general", "special"].map((name) => {
    const copy = { ...ways, name };
    return [name, methodsOf(new Map([[name, copy]]), name, namesOf([{ name, title: name }]))];
  }));
  const shown = (name: string, ranks: [general: 1 | 2 | 3, special: 1 | 2 | 3]) => {
    const topics = ["general", "special"].map((topicName, i): SolvingTopic => {
      const { rules: [rule], ...rest } = topic(topicName, "True");
      return { ...rest, rules: [{ ...rule, rank: ranks[i] }] };
    });
    const test = { questions: [ask(49, 51, { name })], subject: "number_sense", level: "middle" as const };
    return solveTest(methods, topics, test).tricks[0];
  };
  same(shown("general", [3, 1]), "special");
  same(shown("general", [2, 1]), "general");
  same(shown("special", [3, 1]), "special");
});

Deno.test("only topics that suit the test take part", () => {
  const topics = [PAPER, { ...SQUARE, isElementary: false }];
  same(solve(ask(49, 51), topics, "number_sense", "elementary"), ["paper", "paper"]);
  same(solve(ask(49, 51), topics), ["middle_square", "middle_square"]);
  same(solve(ask(49, 51), [PAPER, SQUARE], "math"), ["paper", "paper"]);
});

Deno.test("estimates and plain schoolwork stay as they are", () => {
  same(solve(ask(49, 51, { exact: 2499 }))[0], "paper");
  same(solve(ask(3, 4, { name: "warmup" })), ["warmup", undefined]);
});

Deno.test("a broken rule costs nobody the steps", () => {
  same(solve(ask(49, 51), [topic("middle_square", "nothing(")]), ["paper", "paper"]);
});

Deno.test("a solution that turns the fractions into others doesn't count", () => {
  const code = String.raw`
@var a = rand(1, 11)
@var b = rand(1, 11)
@question ${"$"}\frac{{{a}}}{{12}} + \frac{{{b}}}{{12}}${"$"}
@read plus(A, B) with a = A * 12, b = B * 12
@answer {(a + b) / 12}
@way
@step Add.
@math ${"$"}{a / 12} + {b / 12} = {(a + b) / 12}${"$"}`;
  const adding = { ...trick("adding", ""), code, format: "fraction" };
  const methods = new Map([[
    "adding",
    methodsOf(new Map([["adding", adding]]), "adding", namesOf([{ name: "adding", title: "adding" }])),
  ]]);
  const paper = {
    solutions: [{
      steps: [{ do: "Add the numerators.", math: ["$\\frac{2}{12} + \\frac{7}{12} = \\frac{9}{12}$"] }, {
        do: "Simplify.",
        math: ["$\\frac{9}{12} = \\frac{3}{4}$"],
      }],
    }],
  };
  const topics = [{ name: "adding", rules: [{ match: "plus(A, B)", why: "", rank: 1 as const }] }];
  const choose = (a: number, b: number, answer: string) =>
    createComparison(methods, topics).easiest({
      question: String.raw`$\frac{${a}}{12} + \frac{${b}}{12}$`,
      answer,
      units: "",
    }, paper).topic;
  same(choose(2, 7, String.raw`$\frac{3}{4}$`), undefined);
  same(choose(1, 7, String.raw`$\frac{2}{3}$`), "adding");
});
