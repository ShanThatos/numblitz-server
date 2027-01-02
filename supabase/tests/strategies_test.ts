import { deepStrictEqual as same } from "node:assert/strict";
import { Num } from "../functions/problems/number.ts";
import { readQuestion } from "../functions/problems/question.ts";
import { readStrategy } from "../functions/problems/strategies.ts";

const read = (text: string) => {
  const question = readQuestion(text)?.question;
  return question
    ? `${question.kind}(${question.parts.map((part) => (part instanceof Num ? part.format() : "")).join(", ")})`
    : null;
};

Deno.test("reads the problems of the strategy pages, also in other words", () => {
  const cases: [string, string][] = [
    ["How many ways can you arrange the letters of NOODLE?", "letters(6, 1)"],
    ["number of arrangements of the letters in the word cat", "letters(3, 0)"],
    ["How many ways can 6 people sit around a round table?", "round_table(6)"],
    ["In how many ways can you share 7 identical apples among 3 children?", "share(7, 3)"],
    ["How many ways can you give 9 identical pens to 4 friends, if each gets at least one?", "share_one_each(9, 4)"],
    ["How many whole-number solutions does $a + b + c = 9$ have?", "whole_solutions(9, 3)"],
    ["You walk 5 blocks east and 3 blocks north. How many different paths are there?", "paths(5, 3)"],
    ["How many paths go from (0, 0, 0) to (2, 1, 3)?", "lattice(2, 1, 3)"],
    ["A bug climbs 6 stairs, 1 or 2 at a time. How many ways are there?", "stairs(6, 2)"],
    ["You flip a coin 6 times. How many results never have two tails in a row?", "no_two_heads(6)"],
    ["What is the sum of the numbers in row 7 of Pascal's triangle?", "pascal_row(7)"],
    ["What is the coefficient of $x^2y^3$ in the expansion of $(x + 2y)^5$?", "binomial(5, 3)"],
    ["coefficient of a^3b^2 in (a - b)^5", "binomial(5, 2)"],
    [
      "What is the coefficient of $x^2$ (the number in front of it) when $(3x - 4)^5$ is multiplied out?",
      "binomial_number(3, -4, 5, 2)",
    ],
    ["What is the sum of all coefficients when $(2x + y)^{5}$ is multiplied out?", "binomial_sum(2, 1, 5)"],
    ["How many terms does $(x - 3y)^{12}$ have when it is multiplied out?", "binomial_terms(1, -3, 12)"],
    [
      "What is the constant term when $\\left(x^2 - \\frac{3}{x}\\right)^6$ is multiplied out?",
      "binomial_constant(-3, 2, 1, 6)",
    ],
    [
      "What is the constant term when $\\left(x + \\frac{2}{x^2}\\right)^3$ is multiplied out?",
      "binomial_constant(2, 1, 2, 3)",
    ],
    ["You roll a die 3 times. What is the probability of at least one six?", "at_least_one(6, 3)"],
    ["How many whole numbers from 1 to 60 are multiples of 4 or 6?", "count_multiples(60, 4, 6)"],
    ["How many whole numbers from 1 to 60 are multiples of neither 4 nor 6?", "count_not_multiples(60, 4, 6)"],
    ["$\\sqrt{12 + \\sqrt{12 + \\sqrt{12 + \\sqrt{12 + \\dots}}}}$", "endless_plus(12, 1)"],
    ["$2 + \\frac{8}{2 + \\frac{8}{2 + \\dots}}$", "endless_fraction(2, 8)"],
    ["A triangle has sides 13, 14 and 15. What is its area?", "heron(13, 14, 15)"],
    ["A triangle has corners (1, 1), (5, 2) and (3, 6). What is its area?", "shoelace(1, 1, 5, 2, 3, 6)"],
    ["A polygon has 8 dots inside and 5 dots on its border. What is its area?", "pick(8, 5)"],
    ["What is the product of the three roots of $2x^3 - 3x^2 - 11x + 6 = 0$?", "cubic_product(2, 6)"],
    ["$xy + 2x + 3y = 22$", "simon(2, 3, 22)"],
    ["$x - \\frac{1}{x} = 5$. What is $x^2 + \\frac{1}{x^2}$?", "reciprocal_minus(5, 2)"],
    ["$x + y = 9$, $y + z = 11$ and $x + z = 10$. What is $x + y + z$?", "three_sums(9, 11, 10)"],
    ["The sum of 3 consecutive odd numbers is 33. What is the largest of them?", "in_a_row_by_2(3, 33)"],
    ["3 + 6 + 12 + ... + 384", "doubling_sum(3, 2, 384)"],
    ["What is the 6th term of 2, 6, 18, ...?", "geometric_term(6, 2, 3)"],
    ["How many divisors of 360 are perfect squares?", "divisors_squares(360)"],
    ["What day of the week will it be in 100 days?", "weekday(100)"],
    ["8^(2/3)", "fraction_power(8, 2, 3)"],
    ["What is 45000 in scientific notation?", "scientific(1)"],
  ];
  same(cases.map(([typed]) => read(typed)), cases.map(([, expected]) => expected));
});

Deno.test("leaves the other problems to their own readers", () => {
  for (const text of ["32 * 25", "10th term of 3, 7, 11", "1 + 2 + 3 + … + 50", "x^2 - 5x + 6 = 0", "letters", ""]) {
    same(readStrategy(text), null, text);
  }
});
