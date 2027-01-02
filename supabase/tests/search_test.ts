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
  same(names("2 1/2 x 2 1/2"), []);
  same(search("12 * 17", TRICKS).tricks[0], {
    name: "by_12",
    why: "One number is 12.",
    start: "17 ÷ 5 = 3R2",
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
    [
      "perimeter of a rectangle with an area of 96 sq ft and a length of 12 ft",
      "rectangle_perimeter_area_side(96, 12)",
    ],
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
    ["What does an 80 dollar coat cost at 25% off?", "sale(80, 25)"],
    [
      "A tent costs $80$ dollars. It is $25\\%$ off, and then $5\\%$ sales tax is added. What is the total?",
      "sale_and_tax(80, 25, 5)",
    ],
    ["$60 plus 5% tax", "taxed(60, 5)"],
    ["At $20\\%$ off, a lamp costs $36$ dollars. What did it cost before?", "before_sale(36, 20)"],
    ["simple interest on $1,200 at 2.5% for 18 months", "interest(1200, 2\\frac{1}{2}, 18)"],
    [
      "$600$ dollars earn $72$ dollars of simple interest in $3$ years. What is the yearly rate?",
      "interest_rate(600, 72, 3)",
    ],
    ["what percent of 80 is 20", "what_percent(20, 80)"],
    ["$20$ is what percent of $80$?", "what_percent(20, 80)"],
    ["percent change from 40 to 50", "change(40, 50)"],
    ["A price goes down from $50$ to $40$ dollars. By what percent does it go down?", "change(50, 40)"],
    ["Which is equal to $(3a^{2}b)^{3}$?", "letters_power(3, 2, 1, 3)"],
    ["3x^2y * 4xy^3", "letters_times(3, 2, 1, 4, 1, 3)"],
    ["$(12a^{5}b^{3}) \\div (4a^{2}b)$", "letters_divide(12, 5, 3, 4, 2, 1)"],
    ["On a map, $1$ inch stands for $20$ miles. How many inches on the map are $120$ miles?", "proportion(120, 1, 20)"],
    ["How many integers $x$ make $-33 < 4x - 9 \\le 55$ true?", "between(-33, 4, -9, 55, 0, 1)"],
    ["The vertex of $y = 2(x - 3)^2 + 5$ is $(h, k)$. What is $h$?", "vertex(2, -12, 23)"],
    ["volume of a cone with a diameter of 18 cm and a height of 7 cm", "cone_volume_diameter_height(18, 7)"],
    ["lateral surface area of a cylinder with radius 3 and height 5", "cylinder_lateral_radius_height(3, 5)"],
    ["If $72 = 2^a \\times 3^b$, what is $a + b$?", "prime_powers(72)"],
    ["What is the sum of the different prime factors of $84$?", "prime_sum(84)"],
    ["how many zeros are at the end of 100!", "end_zeros(100)"],
    ["XXXIII x XXII", "roman_times(33, 22)"],
    ["How many cents are $3$ quarters, $4$ dimes and $7$ nickels?", "coins(3, 4, 7, 0)"],
    ["how many nickels are in $13.35", "coins_in(13\\frac{7}{20}, 5)"],
    ["How many degrees is $\\frac{2\\pi}{5}$ radians?", "radians(\\frac{2}{5})"],
    ["40 degrees to radians", "to_radians(40)"],
    ["Ana and Ben share $72$ pencils in the ratio $1:5$. How many does Ben get?", "share(72, 5, 1)"],
    [
      "Ivy and Raj share some cards in the ratio $6:11$. Raj gets $25$ more than Ivy. How many does Ivy get?",
      "share_gap(25, 6, 11)",
    ],
    ["divide 40 in the ratio 3 to 5", "share(40, 3, 5)"],
    [
      "The ratio of red to blue tiles is $4:7$. The ratio of blue to green is $5:1$. What is the ratio of red to green, as a fraction?",
      "ratio_chain(4, 7, 5, 1)",
    ],
    [
      "Two cars are $170$ miles apart and drive toward each other at $40$ and $45$ miles per hour. After how many hours do they meet?",
      "closing(170, 40, 45)",
    ],
    [
      "Two buses leave the same place in the same direction at 70 and 50 mph. After how many hours are they 60 miles apart?",
      "pulling_away(60, 70, 50)",
    ],
    ["$10$ workers build a wall in $2$ days. At the same speed, how many days do $5$ workers need?", "crew(10, 2, 5)"],
    [
      "One hose can fill a tank in $20$ hours, and another in $30$ hours. How many hours do both need together?",
      "together(20, 30)",
    ],
    ["If $3x - 2y = -10$ and $5x + 2y = 58$, what is $x$?", "system(3, -2, -10, 5, 2, 58, 1)"],
    ["x + y = 12, x - y = 4", "system(1, 1, 12, 1, -1, 4, 1)"],
    [
      "A jar has $20$ coins, all quarters and dimes. They are worth $275$ cents. How many dimes are there?",
      "two_kinds(20, 10, 25, 275)",
    ],
    [
      "$4$ pens and $3$ erasers cost $23$ dollars. $3$ pens and $4$ erasers cost $19$ dollars. How many dollars do one of each cost together?",
      "price_of_both(4, 3, 23, 3, 4, 19)",
    ],
    [
      "Two numbers add up to $15$. One is $7$ more than the other. What is the smaller number?",
      "sum_and_difference(15, 7, -1)",
    ],
    ["If $a + b = 13$ and $ab = 40$, what is $a^2 + b^2$?", "squares_from_sum(13, 40)"],
    ["If $x + y = 7$ and $xy = 5$, what is $x^3 + y^3$?", "cubes_from_sum(7, 5)"],
    ["If $xy = 3$ and $x - y = 4$, what is $x^3 - y^3$?", "cubes_from_difference(4, 3)"],
    ["If $x^2 - y^2 = 63$ and $x + y = 21$, what is $x - y$?", "other_factor(63, 21)"],
    ["$2x^2 + kx - 15 = (2x + 3)(x - 5)$. What is $k$?", "expand(2, 3, 1, -5)"],
    ["(x+4)(x-9)", "expand(1, 4, 1, -9)"],
    ["$9x^2 + kx + 25 = (3x - 5)^2$. What is $k$?", "expand_square(3, -5)"],
    ["$4x^2 - 12x + k$ is a perfect square. What is $k$?", "complete_square(4, -12)"],
    ["factor x^2 - 5x - 14", "factor(1, -5, -14)"],
    ["What is the remainder when $x^3 - 5x - 6$ is divided by $x + 3$?", "polynomial_remainder(1, 0, -5, -6, -3)"],
    ["Which is equal to $\\sqrt{72}$?", "root(72)"],
    ["$3\\sqrt{8} - \\sqrt{50} = k\\sqrt{2}$. What is $k$?", "roots_sum(3, 8, -1, 50)"],
    ["$\\sqrt{6} \\times \\sqrt{10} = k\\sqrt{15}$. What is $k$?", "roots_product(6, 10)"],
    ["Which is equal to $\\frac{18}{\\sqrt{2}}$?", "over_root(18, 2)"],
    ["What is the median of $16$, $7$, $13$ and $30$?", "median(4, 13, 16)"],
    ["range of 100,200,350", "range(3, 100, 350)"],
    ["What is the interquartile range of $26$, $31$, $36$, $64$, $37$, $42$ and $40$?", "quartile_range(7, 26, 64)"],
    ["What is the mean absolute deviation of $22$, $15$, $16$ and $23$?", "deviation(4, 15, 23)"],
    ["$7! \\div 5!$", "divide(factorial(7), factorial(5))"],
    ["(6! + 5!)/4!", "divide(plus(factorial(6), factorial(5)), factorial(4))"],
    ["5! x 3!", "times(factorial(5), factorial(3))"],
    ["If $n! = 720$, what is $n$?", "which_factorial(720)"],
    ["What is the supplement of the complement of a $35$° angle?", "supplement_complement(35)"],
    ["Two angles of a triangle are $47$° and $68$°. What is the third angle?", "third_angle(47, 68)"],
    ["The angles of a triangle are in the ratio $2:3:4$. What is the largest angle?", "angle_ratio(2, 3, 4)"],
    ["sum of the interior angles of an octagon", "polygon_total(8)"],
    ["How big is each interior angle of a regular polygon with $15$ sides?", "polygon_inside(15)"],
    ["Each exterior angle of a regular polygon is $24$°. How many sides does it have?", "polygon_sides(24)"],
    ["area of a rhombus with diagonals of 10 and 16", "rhombus_area_diagonal_diagonal(10, 16)"],
    ["What is the smaller angle between the hands of a clock at 4:20?", "clock(4, 20)"],
    ["How many proper subsets does a set with $6$ elements have?", "proper_subsets(6)"],
    ["How many ways can you choose $3$ of $8$ friends?", "choose(8, 3)"],
    ["8c3", "choose(8, 3)"],
    ["$9$ runners race. How many ways can first, second and third place turn out?", "arrange(9, 3)"],
    ["You roll two dice. What is the probability that they add to $7$?", "dice(7)"],
    [
      "A bag has $4$ red and $6$ blue marbles. You take one without looking. What is the probability that it is blue?",
      "bag(6, 4)",
    ],
    ["You draw one card from a deck of $52$. What is the probability that it is a red ace?", "card(2)"],
    ["average of 100,120,140", "mean(3, 360)"],
    ["The mean of $84$, $91$ and $x$ is $90$. What is $x$?", "mean_missing(90, 2, 175)"],
    ["harmonic mean of 6 and 3", "harmonic_mean(6, 3)"],
    ["1/3 + 1/15 + 1/35", "telescope(1, 2, 7)"],
    ["$\\frac{1}{2} + \\frac{1}{6} + \\frac{1}{12} + \\dots + \\frac{1}{90}$", "telescope(1, 1, 10)"],
    ["1/2 + 1/3 + 1/4", "plus(plus(\\frac{1}{2}, \\frac{1}{3}), \\frac{1}{4})"],
    ["$18 - 6 + 2 - \\dots$", "endless(18, -\\frac{1}{3})"],
    ["8 + 4 + 2 + 1 + ...", "endless(8, \\frac{1}{2})"],
    ["1 - 2 + 3 - 4 + ... + 25", "alternating(1, 2, 25)"],
    ["What is the larger solution of $|2x + 6| = 10$?", "absolute(2, 6, 10)"],
    ["|x - 5| = 9", "absolute(1, -5, 9)"],
    ["The solutions of $|x - c| = d$ are $-4$ and $10$. What is $c$?", "absolute_ends(-4, 10)"],
    ["How many integers $x$ make $|2x - 14| \\le 8$ true?", "absolute_integers(2, -14, 8, 1)"],
    ["What is the sum of all integers $x$ that make $|x + 3| < 5$ true?", "absolute_integers(1, 3, 5, 0)"],
    ["What is $|3 - 8| \\times |9 - 2|$?", "times(absolute(minus(3, 8)), absolute(minus(9, 2)))"],
    ["-2^2", "opposite(power(2, 2))"],
    ["What is $-5^2 + 8$?", "plus(opposite(power(5, 2)), 8)"],
    ["(-2)^2", "power(-2, 2)"],
    ["10 - (-3)^2", "minus(10, power(-3, 2))"],
    ["-3^2 x 4", "times(opposite(power(3, 2)), 4)"],
    ["|3 - 8| x |9 - 2|", "times(absolute(minus(3, 8)), absolute(minus(9, 2)))"],
    ["What is the remainder of $2^{10} \\div 7$?", "remainder(power(2, 10), 7)"],
    ["(13 x 25 - 4 x 9) mod 6", "remainder(minus(times(13, 25), times(4, 9)), 6)"],
    [
      "From the third number on, each number is the sum of the two before it. What is $3 + 4 + 7 + 11 + \\dots + 47 + 76$?",
      "fibonacci_series(3, 4, 47, 76)",
    ],
    ["1 + 1 + 2 + 3 + 5 + ... + 21", "fibonacci_series(1, 1, 13, 21)"],
    ["1 + 2 + 3 + 4 + ... + 50", "series(1, 2, 50, 1)"],
    ["What is the square root of $196$?", "root(196)"],
    ["cube root of 27", "cube_root(27)"],
    [
      "What is the height of a triangle with an area of $36$ sq ft and a base of $12$ ft?",
      "triangle_height_area_base(36, 12)",
    ],
    [
      "The bases of a trapezoid are $12$ m and $17$ m. How long is its median, the line halfway between the bases?",
      "trapezoid_median(12, 17)",
    ],
    [
      "The three different faces of a box have areas of $12$ sq m, $15$ sq m and $20$ sq m. What is the volume of the box?",
      "box_from_faces(12, 15, 20)",
    ],
    [
      "A box is $3$ in by $4$ in by $12$ in. How long is its inner diagonal, from one corner to the farthest corner?",
      "box_diagonal_side_side_side(3, 4, 12)",
    ],
    [
      "An equilateral triangle has a perimeter of $30$ cm. Its area is $k\\sqrt{3}$ sq cm. What is $k$?",
      "equilateral_perimeter(30)",
    ],
    ["An isosceles triangle has a base angle of $70$°. How big is its vertex angle?", "isosceles_base(70)"],
    ["How many edges does an octagonal prism have?", "solid_prism(8)"],
    ["How many vertices does a regular icosahedron have?", "solid_regular(20)"],
    ["faces of a cube", "solid_cube(4)"],
    [
      "A solid with flat faces and no holes has $10$ faces and $24$ edges. How many vertices does it have?",
      "euler_other(10, 24)",
    ],
    [
      "A solid with flat faces and no holes has $10$ faces and $16$ vertices. How many edges does it have?",
      "euler_edges(10, 16)",
    ],
    [
      "The faces of a solid without holes are $6$ squares and $2$ hexagons. How many edges does it have?",
      "solid_faces(6, 4, 2, 6)",
    ],
    ["How many years are in $48$ months?", "to_bigger(48, 12)"],
    ["How many decigrams are in $.5$ hectograms?", "to_smaller(\\frac{1}{2}, 1000)"],
    ["How many dozen are in $60$ eggs?", "to_bigger(60, 12)"],
    ["5 gross in dozen", "to_smaller(5, 12)"],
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
    ["-3^2 + 1", "power", "3 2"],
    ["-3^2", undefined],
    ["7! / 5!", undefined],
    ["|2 - 9| + |3 - 4|", undefined],
  ];
  for (const [typed, name, start] of cases) {
    const [found] = search(typed, order).tricks;
    same([found?.name, found?.start], [name, start], typed);
  }
});

Deno.test("reads the same question in other words", () => {
  for (
    const [one, other] of [
      ["A cube has an edge of 9 cm. What is its volume?", "What is the volume of a cube with an edge of 9 cm?"],
      [
        "The bases of a trapezoid are 8 ft and 14 ft, and its height is 6 ft. What is its area?",
        "What is the area of a trapezoid with bases of 8 ft and 14 ft and a height of 6 ft?",
      ],
      [
        "The diagonals of a rhombus are 6 ft and 18 ft. What is its area?",
        "What is the area of a rhombus with diagonals of 6 ft and 18 ft?",
      ],
      [
        "A triangle has angles of 41° and 63°. How big is its third angle?",
        "Two angles of a triangle are 41° and 63°. What is the third angle?",
      ],
      [
        "The sum of two numbers is 31, and their difference is 7. What is the larger number?",
        "Two numbers add up to 31. One is 7 more than the other. What is the larger number?",
      ],
      ["How many different groups of 3 can you pick from 11 people?", "How many ways can you choose 3 of 11 people?"],
      ["In how many different orders can 6 people stand in a line?", "How many ways can 6 people stand in a line?"],
    ]
  ) {
    ok(readQuestion(one)?.question, one);
    same(readQuestion(one)?.question, readQuestion(other)?.question, one);
  }
});

Deno.test("knows what is not a problem", () => {
  for (
    const typed of [
      "",
      "12",
      "squares",
      "mix",
      "multiplying by 11",
      "prime numbers",
      "x",
      "5 +",
      "((((",
      "1/0",
      "12 base 2",
      "1 + 2 + ... + ",
      "3 + 4 + 9 + ... + 20",
      "MMMMM",
      "1".repeat(200),
      "area of a circle",
      "inches",
      "5 feet to pounds",
      "5 feet",
      "divisors",
      "units digit",
      "right triangle",
      "slope",
      "x = 5",
      "y = 3x + 4",
      "f(4)",
      "2x + 3y",
      "x + 1 = x",
      "3/x = 0/5",
      "5 = 5",
      "|3 - 8",
      "how many legs are in 5 dogs",
      "how many days are in 5 years",
      "edges of a cone",
      "5 dozen",
    ]
  ) {
    same(readQuestion(typed), null, typed);
  }
});

Deno.test("stays quick on long and strange text", () => {
  const started = performance.now();
  for (
    const piece of [
      "1 ",
      "1.1",
      "(",
      "1+",
      "1,",
      "i",
      "1/1 ",
      "9…",
      "x",
      "(1,1)",
      "x^2+",
      "-",
      "((x+",
      "hypotenuse ",
      "1x=",
      "5!",
      "1/2+",
      "8+4+",
      "1-2+",
      "mean of 1, ",
      "2 coins ",
      "|",
      "|1-",
      "1+1+2+",
      "box 1 by ",
    ]
  ) {
    readQuestion(piece.repeat(200).slice(0, 120));
  }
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
