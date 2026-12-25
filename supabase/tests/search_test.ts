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
    ["-6 - (-4) x 3", "−6 − (−4) × 3"],
    ["((2+3) x 4 - 5) x 2", "((2 + 3) × 4 − 5) × 2"],
    ["hypotenuse 26 ft, leg 10 ft", "right triangle with leg 10, hypotenuse 26"],
    ["30-60-90 triangle short leg 6", "a 30-60-90 triangle"],
    ["roots of 2x² − 10x + 7 = 0", "2x^2 − 10x + 7 = 0"],
    ["slope of (1,2) and (-4,11)", "slope from (1, 2) to (−4, 11)"],
    ["slope of 3x - 4y = 12", "3x − 4y = 12"],
    ["solve 3(x-4)=21", "3(x − 4) = 21"],
    ["If $\\frac{x}{12} = \\frac{35}{20}$, what is $x$?", "{x/12} = {35/20}"],
    ["3x + 5 <= 26", "3x + 5 ≤ 26"],
    ["f(x) = 3x - 5, find f(4)", "f(x) = 3x − 5, f(4)"],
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
    ["A right triangle has legs of $9$ yd and $12$ yd. How long is its hypotenuse?", "right_triangle_leg_leg(9, 12)"],
    ["leg 9 and the other two sides are 1 apart, right triangle", "right_triangle_apart(9)"],
    ["discriminant of x^2 - 5x + 3", "quadratic(1, -5, 3)"],
    ["x^2 + 10x + k = 0", "quadratic_k(1, 10)"],
    ["The midpoint of $(1, 3)$ and $(h, k)$ is $(4, 6)$. What is $h$?", "midpoint_end(1, 3, 4, 6)"],
    ["y-intercept of 3x - y = 6", "line(3, -1, 6)"],
    ["5x - 4 = 2x + 17", "equation(5, -4, 2, 17)"],
    ["x/4 + 3 = 10", "equation(\\frac{1}{4}, 3, 0, 10)"],
    ["14/21 = 20/x", "proportion(21, 20, 14)"],
    ["If 6 hats cost 15 dollars, how many dollars do 8 hats cost?", "proportion(8, 15, 6)"],
    ["What is the largest whole number $x$ with $3x + 5 \\le 26$?", "less(3, 5, 26)"],
    ["26 < 3x - 5", "greater(3, -5, 26)"],
    ["If $f(x) = x^2 + 6x + 9$, what is $f(47)$?", "function(1, 6, 9, 47)"],
    ["If $f(x) = 3x - 5$, what is $f^{-1}(10)$?", "inverse(3, -5, 10)"],
    ["If $f(x) = 2x$ and $g(x) = x^2 + 1$, what is $f(g(-3))$?", "function_in_function(-3, 10)"],
    ["The area of a circle with a diameter of 14 ft is kπ sq ft. What is k?", "circle_area_diameter(14)"],
  ];
  for (const [typed, asked] of cases) same(show(readQuestion(typed)?.question), asked, typed);
});

Deno.test("finds the step to do first when the operations differ", () => {
  const order: SearchableTrick[] = ["times", "divide", "plus", "minus", "power"].map((kind) => ({
    name: kind,
    rules: [{ match: `first(${kind}(A, B))`, why: "", start: "{signed(A)} {signed(B)}", rank: 3 }],
  }));
  const cases: [string, string | undefined, string?][] = [
    ["6 + 81 / 9 x 3", "divide", "81 9"],
    ["2 + (7 - 3) x 5", "minus", "7 3"],
    ["2 + 3 x 4^2", "power", "4 2"],
    ["-6 - (-4) x 3", "times", "(−4) 3"],
    ["(9 - (2 + 3)) x 2", "plus", "2 3"],
    ["3 + 4 + 5", undefined],
    ["39^2 - 31^2", undefined],
    ["-3^2 + 1", undefined],
  ];
  for (const [typed, name, start] of cases) {
    const [found] = search(typed, order).tricks;
    same([found?.name, found?.start], [name, start], typed);
  }
});

Deno.test("knows what is not a problem", () => {
  for (const typed of [
    "", "12", "squares", "mix", "multiplying by 11", "prime numbers", "x", "5 +", "((((", "1/0",
    "12 base 2", "1 + 2 + ... + ", "3 + 4 + 9 + ... + 20", "MMMMM", "1".repeat(200),
    "area of a circle", "inches", "5 feet to pounds", "5 feet", "divisors", "units digit",
    "right triangle", "slope", "x = 5", "y = 3x + 4", "f(4)", "2x + 3y", "x + 1 = x", "3/x = 0/5", "5 = 5",
  ])
    same(readQuestion(typed), null, typed);
});

Deno.test("stays quick on long and strange text", () => {
  const started = performance.now();
  for (const piece of ["1 ", "1.1", "(", "1+", "1,", "i", "1/1 ", "9…", "x", "(1,1)", "x^2+", "-", "((x+", "hypotenuse ", "1x="])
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
