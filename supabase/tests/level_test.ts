// Easier quizzes for elementary school. Run with: deno test --allow-run --allow-env supabase/tests

import { deepStrictEqual as same, ok } from "node:assert/strict";
import { makeEstimateQuiz, PAGES } from "../functions/contest/estimate.ts";
import { generateQuiz, type Trick } from "../functions/problems/generator.ts";
import { type LevelRow, makersOf } from "../functions/problems/level.ts";
import { secureRandomInt } from "../functions/problems/random.ts";

const trick = (name: string, code: string): Trick => ({ name, code, format: "auto", units: "", rtl: false });
const times = (n: number) => `@var a = rand(10, 999)
@question ${n} \\times {a}
@answer {a * ${n}}`;
const TRICKS = new Map(
  [
    trick("topic", "@group\neasy\nhard\nmiddle_only"),
    trick("easy", times(5)),
    trick("hard", times(25)),
    trick("middle_only", times(125)),
  ].map((x) => [x.name, x]),
);
const row = (part: string, rules: string, places: Partial<LevelRow>): LevelRow => ({
  trick: "topic",
  parts: [part],
  rules: rules && `@condition ${rules}`,
  elementary: null,
  elementary_math: null,
  elementary_quiz: null,
  ...places,
});
const ROWS = [
  row("easy", "a < 100", { elementary: [10, 20] }),
  row("easy", "a > 99", { elementary: [40, 50] }),
  row("hard", "a < 100", { elementary: [25, 35] }),
  row("hard", "a > 99", {}),
  row("middle_only", "", {}),
];
const makers = (rows: LevelRow[]) => makersOf(TRICKS, "topic", true, rows);
const short = (rows: LevelRow[]) => makers(rows).map(({ name, rules, chance }) => [name, rules?.replace("@condition ", ""), chance]);

Deno.test("asks elementary school what its tests ask, easy problems more often", () => {
  // 30 questions later is a quarter as often, and 15 later half as often.
  same(short(ROWS), [["easy", "a < 100", 800], ["easy", "a > 99", 200], ["hard", "a < 100", 500]]);
  const problems = Array.from({ length: 20 }, () => generateQuiz(makers(ROWS), 20)).flat();
  const count = (n: number, digits: number) =>
    problems.filter(({ question }) => new RegExp(`^\\$${n} \\\\times \\d{${digits}}\\$$`).test(question)).length;
  same([count(125, 2), count(125, 3), count(25, 3)], [0, 0, 0]);
  ok(count(5, 2) > 2 * count(5, 3));
  ok(count(25, 2) > 60);
  same(count(5, 2) + count(5, 3) + count(25, 2), problems.length);
});

Deno.test("places what tests don't ask for quizzes alone", () => {
  same(short([...ROWS, row("easy", "a < 50", { elementary_quiz: [10, 20] })]), [
    ["easy", "a < 50", 1000],
    ["hard", "a < 100", 500],
  ]);
  // Question 10 of 50 is as hard as question 16 of 80.
  same(short([row("easy", "", { elementary: [16, 16] }), row("hard", "", { elementary_math: [10, 10] })]), [
    ["easy", "", 1000],
    ["hard", "", 1000],
  ]);
});

Deno.test("has every problem of a topic without places", () => {
  same(makers([]).map(({ name }) => name), ["easy", "hard", "middle_only"]);
  same(makers(ROWS.slice(3)).length, 3);
  // Those of another topic don't count.
  same(makers(ROWS.map((x) => ({ ...x, trick: "other" }))).length, 3);
});

Deno.test("estimates what elementary tests ask", () => {
  for (const page of Object.keys(PAGES)) same(makeEstimateQuiz(page, 20, secureRandomInt, true).length, 20);
});
