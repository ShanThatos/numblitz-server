// The rules here are made up. The real ones are only in the database.

import { deepStrictEqual as same, ok, throws } from "node:assert/strict";
import type { Num } from "../functions/problems/number.ts";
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
    ["(2^3)^4", "(2^3)^4"],
    ["If $8^{5} = 2^k$, what is $k$?", "8^5 = 2^k"],
    ["last digit of 7^43", "last digit of 7^43"],
    ["how many factors does 60 have?", "how many divisors 60 has"],
    ["5 ft in in", "5 ft in in"],
    ["2 hr 25 min to min", "2 hr 25 min in min"],
    ["35°C to °F", "35°C in °F"],
    ["60 mph to ft/s", "60 mph in feet per second"],
    ["area of a rectangle 5 by 8", "area of a rectangle with side 5, side 8"],
  ];
  for (const [typed, shown] of cases) same(readQuestion(typed)?.shown, shown, typed);
});

Deno.test("tells what is asked", () => {
  const show = (part: unknown): string => {
    const { kind, parts } = part as { kind?: string; parts?: unknown[] };
    return kind && parts ? `${kind}(${parts.map(show).join(", ")})` : (part as Num).format();
  };
  const cases: [string, string][] = [
    ["2^5 x 2^7 = 2^k", "as_power(times(power(2, 5), power(2, 7)), 2)"],
    ["if 3^x = 5, then 9^x", "letter_power(3, 5, 9)"],
    ["If $3^x = 5$, what is $3^{x+2}$?", "letter_plus(3, 5, 2)"],
    ["If $3^x = 45$, what is $3^{x-1}$?", "letter_minus(3, 45, 1)"],
    ["units digit of 7^43", "last_digit(7, 43)"],
    ["sum of the positive factors of 28", "divisor_sum(28)"],
    ["How many positive whole numbers less than 36 are relatively prime to 36?", "relatively_prime(36)"],
    ["0.8111...", "repeating(\\frac{73}{90})"],
    ["3/8", "value(\\frac{3}{8})"],
    ["how many inches are in 5 1/2 feet", "to_smaller(5\\frac{1}{2}, 12)"],
    ["90 inches = how many feet", "to_bigger(90, 12)"],
    ["2 hours 25 minutes in minutes", "two_units(2, 60, 25)"],
    ["3 sq yd to sq ft", "to_smaller(3, 9)"],
    ["100 fahrenheit to celsius", "from_fahrenheit(100)"],
    ["How many miles per hour is 44 feet per second?", "to_mph(44)"],
    ["area of a triangle with a height of 5 ft and a base of 8 ft", "triangle_area_base_height(8, 5)"],
    ["perimeter of a rectangle with an area of 96 sq ft and a length of 12 ft",
      "rectangle_perimeter_area_side(96, 12)"],
    ["The area of a circle with a diameter of 14 ft is kπ sq ft. What is k?", "circle_area_diameter(14)"],
  ];
  for (const [typed, asked] of cases) same(show(readQuestion(typed)?.question), asked, typed);
});

Deno.test("knows what is not a problem", () => {
  for (const typed of [
    "", "12", "squares", "mix", "multiplying by 11", "prime numbers", "x", "5 +", "((((", "1/0",
    "12 base 2", "1 + 2 + ... + ", "3 + 4 + 9 + ... + 20", "MMMMM", "1".repeat(200),
    "area of a circle", "inches", "5 feet to pounds", "5 feet", "divisors", "units digit",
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
