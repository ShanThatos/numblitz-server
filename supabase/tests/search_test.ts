// The rules here are made up. The real ones are only in the database.

import { deepStrictEqual as same, ok, throws } from "node:assert/strict";
import { readQuestion } from "../functions/problems/question.ts";
import { compilePattern, search, type SearchableTrick } from "../functions/problems/search.ts";

const TRICKS: SearchableTrick[] = [
  { name: "any", rules: [{ match: "times(a, b)", if: "a > 9 and b > 9", why: "Always.", rank: 3 }] },
  {
    name: "by_12",
    rules: [
      { match: "times(a, 12)", if: "a > 3", why: "One number is 12.", start: "{a} ÷ 5 = {divide(a, 5)}", rank: 1 },
    ],
  },
  { name: "same", rules: [{ match: "times(a, a)", why: "Both are {a}.", rank: 2 }] },
  { name: "shared", rules: [{ match: "plus(times(a, b), times(a, c))", why: "{a} twice.", rank: 1 }] },
  { name: "flip", rules: [{ match: "plus(A, B)", if: "A * B == 1", why: "{math(A)}", rank: 1 }] },
];
const names = (text: string) => search(text, TRICKS).tricks.map(({ name }) => name);

Deno.test("shows only the tricks that fit, best first", () => {
  same(names("30 x 12"), ["by_12", "any"]);
  same(names("12 x 12"), ["by_12", "same", "any"]);
  same(names("7 x 8"), []);
  same(names("3 x 12"), []);
  same(names("7 x 5 + 9 x 7"), ["shared"]);
  same(names("7 x 5 + 9 x 6"), []);
  same(names("3/4 + 4/3"), ["flip"]);
  // A small letter is a whole number.
  same(names("2 1/2 x 2 1/2"), []);
  same(search("12 * 17", TRICKS).tricks[0], {
    name: "by_12", why: "One number is 12.", start: "17 ÷ 5 = 3R2",
  });
});

Deno.test("reads problems however they are typed", () => {
  const cases: [string, string][] = [
    ["32x25", "32 × 25"],
    ["What is 32 times 25?", "32 × 25"],
    ["$32 \\times 25$", "32 × 25"],
    ["1,000 × 25 =", "1000 × 25"],
    ["4 2/5 * 4 3/5", "4{2/5} × 4{3/5}"],
    ["$4\\frac{2}{5} \\times 4\\frac{3}{5}$", "4{2/5} × 4{3/5}"],
    ["2½ x 4", "2{1/2} × 4"],
    ["45²", "45^2"],
    ["45 squared", "45^2"],
    ["39^2 - 31^2", "39^2 − 31^2"],
    ["(3 + 4) x 5", "(3 + 4) × 5"],
    ["15 percent of 80", "15% of 80"],
    ["18 is 25% of what number?", "18 is 25% of what?"],
    ["gcf(12, 18)", "GCD of 12, 18"],
    ["least common multiple of 4 and 6", "LCM of 4, 6"],
    ["1 + 2 + 3 + ... + 50", "1 + 2 + … + 50"],
    ["10th term of 3, 7, 11", "term 10 of 3, 7, 11, …"],
    ["1011 base 2 to base 4", "1011_2 in base 4"],
    ["$1011_2$ (base 4)", "1011_2 in base 4"],
    ["204 to base 5", "204 in base 5"],
    ["MCMXC", "MCMXC as a number"],
    ["1987 in roman numerals", "1987 as a Roman numeral"],
    ["is 57 prime", "prime numbers"],
    ["is 4532 divisible by 7?", "is 4532 divisible by 7?"],
    ["remainder of 4532 / 9", "the remainder of 4532 ÷ 9"],
    [".1666...", "{.1~6}"],
    ["3/4 or 5/7", "{3/4} or {5/7}"],
  ];
  for (const [typed, shown] of cases) same(readQuestion(typed)?.shown, shown, typed);
});

Deno.test("knows what is not a problem", () => {
  for (const typed of [
    "", "12", "squares", "mix", "multiplying by 11", "prime numbers", "x", "5 +", "((((", "1/0",
    "12 base 2", "1 + 2 + ... + ", "3 + 4 + 9 + ... + 20", "MMMMM", "1".repeat(200),
  ])
    same(readQuestion(typed), null, typed);
});

Deno.test("stays quick on long and strange text", () => {
  const started = performance.now();
  for (const piece of ["1 ", "1.1", "(", "1+", "1,", "i", "1/1 ", "9…"])
    readQuestion(piece.repeat(200).slice(0, 120));
  ok(performance.now() - started < 500);
});

Deno.test("reports a broken rule and goes on", () => {
  const errors: string[] = [];
  const broken: SearchableTrick = {
    name: "broken",
    rules: [{ match: "times(a, b)", if: "a.nothing", why: "", rank: 1 }],
  };
  const { tricks } = search("30 x 12", [broken, ...TRICKS], (name) => errors.push(name));
  same(tricks.map(({ name }) => name), ["by_12", "any"]);
  same(errors, ["broken"]);
  throws(() => compilePattern("times(a, b"));
  throws(() => compilePattern("a"));
  throws(() => compilePattern("times(a, b) c"));
});
