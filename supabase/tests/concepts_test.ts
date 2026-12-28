import { deepStrictEqual as same } from "node:assert/strict";
import { Num } from "../functions/problems/number.ts";
import { readQuestion } from "../functions/problems/question.ts";

const read = (text: string) => {
  const question = readQuestion(text)?.question;
  return question ? `${question.kind}(${question.parts.map((part) => (part instanceof Num ? part.format() : "")).join(", ")})` : null;
};

Deno.test("reads the problems of the concept pages", () => {
  const cases: [string, string][] = [
    ["How many minutes is it from 9:45 a.m. to 12:10 p.m.?", "clock_minutes(585, 730)"],
    ["What is the determinant of $\\begin{pmatrix} 3 & 5 \\\\ 2 & 7 \\end{pmatrix}$?", "determinant(3, 5, 2, 7)"],
    ["Two secants meet outside a circle. The two arcs between them are 110° and 40°. How many degrees is the angle where they meet?", "circle_outside(110, 40)"],
    ["Two chords cross inside a circle. One is cut into parts of 4 and 9. One part of the other chord is 6. How long is its other part?", "chord_parts(4, 9, 6)"],
    ["An inscribed angle cuts off an arc of 84°. How many degrees is the angle?", "inscribed_half(84)"],
    ["The central angle of an arc is 110°. How many degrees is the rest of the circle?", "arc_rest(110)"],
    ["Angle A is acute, and sin A = 5/13. What is cos A?", "trig_from(2, 1, \\frac{5}{13})"],
    ["A median of a triangle is 18 long. How far is the centroid from the corner where this median starts?", "median_to_corner(18)"],
    ["The three medians of a triangle meet at one point. What is it called?", "triangle_center(0)"],
    ["What do you call the slice of a circle between two radii and their arc?", "circle_word(0)"],
    ["For which x does 4/(x + 11) have no value?", "x_fraction_zero(11)"],
    ["What is the largest palindrome less than 7028?", "palindrome_before(7028)"],
    ["How many whole numbers are there from 17 to 64, counting both?", "count_whole(17, 64)"],
    ["Round 8362 to the nearest hundred.", "round_to(100, 8362)"],
    ["Which digit is in the hundredths place of 5.634?", "place_digit(\\frac{1}{100}, 5\\frac{317}{500})"],
    ["A town has 500 people, and their number grows by 20% every year. How many people live there after 2 years?", "grows_percent(500, 20)"],
    ["How long is the radius of $(x - 4)^2 + (y + 7)^2 = 36$?", "circle_radius(36)"],
    ["What is $(4 + 3i)(4 - 3i)$?", "i_pair(4, 3)"],
    ["What is $i^{47}$?", "power_of_i(47)"],
    ["Ana gives away 2/5 of her marbles. Then 36 are left. How many did she have at first?", "left_whole(\\frac{2}{5}, 36)"],
    [".4 × .07", "times(\\frac{2}{5}, \\frac{7}{100})"],
    ["4.5 ÷ .09", "divide(4\\frac{1}{2}, \\frac{9}{100})"],
    ["What do you call money that you owe to someone?", "financial_term(0)"],
    ["The rent for Maya's apartment is 900 dollars every month. What kind of expense is that?", "term_example(0)"],
    ["Leo earns 19 dollars an hour. How many dollars is the gross pay for 39 hours?", "wage_pay(19, 39)"],
    ["Noah earns 20 dollars an hour, and time and a half for every hour above 40. How many dollars is the gross pay for a week of 46 hours?", "overtime_pay(20, 46)"],
    ["Ana has a gross income of 3000 dollars a month, and 25% of it goes to taxes. How many dollars is the net income?", "net_percent(3000, 25)"],
    ["Omar owns a car worth 7900 dollars and has 3800 dollars in savings. Omar owes 17100 dollars on a car loan and 600 dollars on a credit card. How many dollars is Omar's net worth?", "net_worth(7900, 3800, 17100, 600)"],
    ["Leo buys 24 mugs for 240 dollars in all, and sells each of them for 11 dollars. How many dollars of profit does Leo make?", "profit(24, 240, 11)"],
    ["Ana pays 110 dollars for tools to make mugs. Each one costs 3 dollars to make and sells for 8 dollars. How many must Ana sell to break even?", "break_even(110, 3, 8)"],
    ["A lamp costs 90 dollars, plus 5% sales tax. How many dollars is the tax?", "just_tax(90, 5)"],
    ["How many years does it take until 700 dollars earn 84 dollars of simple interest at 2% a year?", "interest_time(700, 84, 2)"],
    ["Sam puts 800 dollars into an account that earns 20% interest a year, compounded yearly. How many dollars of interest does it earn in 3 years?", "compound_interest(800, 20, 3)"],
    ["Ivy puts 600 dollars into an account that earns 10% interest a year, compounded twice a year. How many dollars are in the account after 1 year?", "compound_twice(600, 10)"],
    ["Interest is compounded every three months. How many times is it added in 2 years?", "compound_times(4, 2)"],
    ["Use the Rule of 72. About how many years does it take until money doubles at 4% interest, compounded yearly?", "rule_of_72(4)"],
  ];
  for (const [text, kind] of cases) same([text, read(text)], [text, kind]);
});
