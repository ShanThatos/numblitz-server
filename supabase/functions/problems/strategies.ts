import { CONCEPTS } from "./concepts.ts";

export type Found = [kind: string, numbers: (number | string)[], shown: string];
export type Strategy = [pattern: RegExp, read: (n: number[], m: RegExpExecArray) => Found | null];

const COUNTS: Record<string, number> = {
  once: 1,
  one: 1,
  two: 2,
  twice: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};
const power = (letter: string, n: string) => n === "1" ? letter : `${letter}^${n}`;
const counted = (word: string) => COUNTS[word] ?? Number(word);

const STRATEGIES: Strategy[] = [
  [
    /\b(?:arrange|rearrange|order|orders|arrangements|permutations|anagrams)\b.*?\b(?:letters (?:of|in)|word)(?: the word)? ([a-z]{2,12})$/,
    (_, m) => {
      const letters = [...m[1]];
      const repeated = [...new Set(letters)].filter((x) => letters.indexOf(x) !== letters.lastIndexOf(x));
      return ["letters", [letters.length, repeated.length], `orders of the letters of ${m[1].toUpperCase()}`];
    },
  ],
  [
    /\bin a row\b.*\bno two\b.*\b(?:touch|next|adjacent|together)\b/,
    (n) =>
      n.length === 2
        ? ["no_two_touch", n, `${n[0]} and ${n[1]} in a row, with no two of the ${n[1]} side by side`]
        : null,
  ],
  [
    /\bdifferent rows\b.*?\b\d+ [a-z]+ and \d+ [a-z]+/,
    (n) => n.length === 2 ? ["rows", n, `rows of ${n[0]} and ${n[1]} things`] : null,
  ],
  [
    /^(\d+) .*\b(?:line|row|bench|shelf)\b.*\b(must|must not|can ?not|cant|want to|refuse to)\b.*\b(?:side by side|next to each other|together|apart)\b/,
    (n, m) => {
      const isApart = /not|cant|refuse/.test(m[2]) !== /\bapart\b/.test(m[0]);
      return [
        isApart ? "apart" : "together",
        [n[0]],
        `${n[0]} in a line, two of them ${isApart ? "apart" : "together"}`,
      ];
    },
  ],
  [
    /\b(?:round|circular) table\b|\b(?:in|around) a circle\b.*\b(?:ways|orders)\b|\b(?:ways|orders)\b.*\b(?:in|around) a circle\b/,
    (n) => n.length === 1 ? ["round_table", n, `${n[0]} people around a table`] : null,
  ],
  [
    /\b(?:share|give|split|distribute|divide|hand out)\b.*?\b\d+\b.*?\b(?:among|between|to)\b.*?\b\d+\b(.*)$/,
    (n, m) =>
      n.length >= 2 && /\b(?:ways|how many)\b/.test(m.input) &&
        /\b(?:none|at least one|equal|identical|alike|same)\b/.test(m.input)
        ? /\bat least (?:one|1)\b/.test(m[1])
          ? ["share_one_each", n.slice(0, 2), `share ${n[0]} things among ${n[1]}, at least one each`]
          : ["share", n.slice(0, 2), `share ${n[0]} equal things among ${n[1]}`]
        : null,
  ],
  [/\bsolutions?\b.*?\b([a-z](?: ?\+ ?[a-z]){1,4}) ?= ?(\d+)\b/, (_, m) => {
    const letters = m[1].split("+").length;
    return ["whole_solutions", [m[2], letters], `whole-number solutions of ${m[1]} = ${m[2]}`];
  }],
  [
    /\b(\d+) blocks? (?:east|west|north|south|right|left|up|down) and (\d+)(?: blocks?)? (?:east|west|north|south|right|left|up|down)\b/,
    (n) =>
      n.length === 2
        ? ["paths", n, `paths of ${n[0]} and ${n[1]} blocks`]
        : n.length === 4
        ? ["paths_corner", n, `paths of ${n[0]} and ${n[1]} blocks, with a corner on the way`]
        : null,
  ],
  [/\((\d+), ?(\d+), ?(\d+)\) to \((\d+), ?(\d+), ?(\d+)\)/, (_, m) => {
    const steps = [1, 2, 3].map((i) => +m[i + 3] - +m[i]);
    return steps.every((x) => x >= 0) && /\b(?:paths|ways|routes)\b/.test(m.input)
      ? ["lattice", steps, `paths of ${steps.join(", ")} steps in space`]
      : null;
  }],
  [/\b(\d+) (?:stairs|steps)\b.*\b1(, ?2,?)? or ([23])\b/, (n, m) => {
    const most = +m[3];
    return most === 3 && !m[2] ? null : ["stairs", [n[0], most], `${n[0]} stairs, 1 to ${most} at a time`];
  }],
  [
    /\bflip\b.*?\b(\d+) (?:\*|coins)(?=\W|$).*\b(heads|tails) in a row\b|\bflip\b.*?\b(\d+) (?:\*|coins)(?=\W|$).*\b(?:two|2|consecutive) (heads|tails)\b/,
    (_, m) =>
      /\b(?:never|no|not|without)\b/.test(m.input)
        ? ["no_two_heads", [m[1] ?? m[3]], `${m[1] ?? m[3]} flips without two ${m[2] ?? m[4]} in a row`]
        : null,
  ],
  [/\bpascal/, (n, m) => {
    const row = n[n.length - 1];
    if (row === undefined) return null;
    const isAll = /\b(?:all|first|rows)\b.*\b(?:to|through)\b/.test(m.input);
    const place = /\b(second|third|fourth|fifth)\b/.exec(m.input)?.[1];
    if (place) {
      const at = ["second", "third", "fourth", "fifth"].indexOf(place) + 1;
      return ["pascal_number", [row, at], `the ${place} number in row ${row} of Pascal’s triangle`];
    }
    if (!/\b(?:sum|add)\b/.test(m.input)) return null;
    return isAll
      ? ["pascal_rows", [row], `the sum of rows 0 to ${row} of Pascal’s triangle`]
      : ["pascal_row", [row], `the sum of row ${row} of Pascal’s triangle`];
  }],
  [
    /\b(?:number|coefficient|term)\b.*?\b([a-z])(?:\^(\d+))?([a-z])(?:\^(\d+))?(?: \([a-z ]*\))? (?:in|of|when) (?:the expansion of )?\(\1 ?([-+]) ?(\d*)\3\)\^(\d+)(?: is (?:multiplied out|expanded))?$/,
    (_, m) => {
      const [, a, i = "1", b, k = "1", sign, times, n] = m;
      return +i + +k === +n
        ? ["binomial", [n, k], `the coefficient of ${power(a, i)}${power(b, k)} in (${a} ${sign} ${times}${b})^${n}`]
        : null;
    },
  ],
  [
    /\b(?:number|coefficient|term)\b.*?\b([a-z])(?:\^(\d+))?(?: \([a-z ]*\))? (?:in|of|when) (?:the expansion of )?\((\d*)\1 ?([-+]) ?(\d+)\)\^(\d+)(?: is (?:multiplied out|expanded))?$/,
    (_, m) => {
      const [, x, i = "1", a, sign, b, n] = m;
      return +i < +n && +n <= 10
        ? [
          "binomial_number",
          [a || 1, `${sign === "-" ? "-" : ""}${b}`, n, i],
          `the coefficient of ${power(x, i)} in (${a}${x} ${sign} ${b})^${n}`,
        ]
        : null;
    },
  ],
  [
    /\b(?:(sum|add)\b.*\b(?:coefficients|numbers in front)|how many terms)\b.*?\((\d*)([a-z]) ?([-+]) ?(\d*)([a-z])?\)\^(\d+)\b/,
    (_, m) => {
      const [, sum, a, x, sign, b, y = "", n] = m;
      if (!b && !y) return null;
      return [
        sum ? "binomial_sum" : "binomial_terms",
        [a || 1, `${sign === "-" ? "-" : ""}${b || 1}`, n],
        `${sum ? "the sum of the coefficients" : "the number of terms"} of (${a}${x} ${sign} ${b}${y})^${n}`,
      ];
    },
  ],
  [
    /\b(?:constant term|term without)\b.*?\(([a-z])(?:\^(\d))? ?([-+]) ?(\d+)\/\1(?:\^(\d))? ?(?:right)?\)\^(\d+)\b/,
    (_, m) => {
      const [, x, p = "1", sign, c, q = "1", n] = m;
      return (+p * +n) % (+p + +q) === 0 && +n <= 10
        ? [
          "binomial_constant",
          [`${sign === "-" ? "-" : ""}${c}`, p, q, n],
          `the constant term of (${power(x, p)} ${sign} ${c}/${power(x, q)})^${n}`,
        ]
        : null;
    },
  ],
  [/\b(flip|toss|roll)\b.*?\b(\d+) (?:\*|coins|dice)(?=\W|$).*\bat least (?:one|1)\b/, (_, m) => {
    const sides = m[1] === "roll" ? 6 : 2;
    return ["at_least_one", [sides, m[2]], `at least one in ${m[2]} ${sides === 6 ? "rolls" : "flips"}`];
  }],
  [
    /\bspinner has (\d+|two|three|four|five|six|seven|eight) equal parts\b.*?\b(\d+) \*.*\bat least (?:one|1)\b/,
    (_, m) => ["at_least_one", [counted(m[1]), m[2]], `at least one in ${m[2]} spins`],
  ],
  [
    /\b(\d+) [a-z]+ (?:marbles? )?and (\d+) [a-z]+ (?:marbles?|balls?|chips?|socks?)\b.*\b(?:take|draw|pick|choose)\b.*?\b(?:2|two)\b(.*)$/,
    (_, m) => {
      const bag = [m[1], m[2]];
      if (/\bat least (?:one|1)\b/.test(m[3])) {
        return ["two_at_least", bag, `two from ${bag.join(" and ")}, at least one of a color`];
      }
      const isBack = /\b(?:putting|put|with replacement|replacing)\b/.test(m[3]) &&
        !/\bwithout (?:putting|replac)|dont put\b/.test(m[3]);
      return [isBack ? "two_put_back" : "two_drawn", bag, `two from ${bag.join(" and ")}`];
    },
  ],
  [
    /\bwhole number from 1 to (\d+)\b.*\bmultiple of (\d+) or (\d+)$/,
    (n) => ["pick_multiple", n.slice(1), `a multiple of ${n[2]} or ${n[3]}, from 1 to ${n[1]}`],
  ],
  [
    /\b(circle|square)s? (?:with|of) (?:radius|side) (\d+)\b.*\b(?:inside|within|in)\b.*\b(?:circle|square) (?:with|of) (?:radius|side) (\d+)\b.*\bprobability\b/,
    (_, m) => ["area_chance", [m[2], m[3]], `a point in a ${m[1]} of ${m[2]} inside one of ${m[3]}`],
  ],
  [
    /\b(\d+) points 1\/(\d+) of the time\b.*?\b(\d+) (?:points )?otherwise\b/,
    (n) => ["expected", [n[0], n[2], n[3]], `the expected value of ${n[0]} and ${n[3]} points`],
  ],
  [
    /^of (\d+) .*\bhow many (?:do|have|play|drink|take|like) (both|neither|exactly one of the two)$/,
    (n, m) =>
      n.length === 4
        ? [/both/.test(m[2]) ? "groups_both" : "groups", n, `groups of ${n[1]} and ${n[2]} out of ${n[0]}`]
        : null,
  ],
  [
    /\ball three\b.*\bat least one\b/,
    (n) => n.length === 7 ? ["three_groups", n, `groups of ${n[0]}, ${n[1]} and ${n[2]}`] : null,
  ],
  [
    /\bfrom 1 to (\d+) (are|are not) (?:multiples of|divisible by) (\d+) or (\d+)$/,
    (
      _,
      m,
    ) => [
      m[2] === "are" ? "count_multiples" : "count_not_multiples",
      [m[1], m[3], m[4]],
      `numbers from 1 to ${m[1]} that ${m[2]} multiples of ${m[3]} or ${m[4]}`,
    ],
  ],
  [
    /\bfrom 1 to (\d+) are multiples of neither (\d+) nor (\d+)$/,
    (
      n,
    ) => ["count_not_multiples", n.slice(1), `numbers from 1 to ${n[1]} that are not multiples of ${n[2]} or ${n[3]}`],
  ],
  [
    /\b(\d+) (?:different )?colors\b.*\b(?:be )?sure\b.*?\b(\d+|two|three|four) (?:of|socks|marbles)\b.*\bsame color\b/,
    (_, m) => ["pigeonhole", [m[1], counted(m[2])], `${counted(m[2])} of the same of ${m[1]} colors`],
  ],
  [
    /^(?:√|sqrt) ?\(?(\d+) ?([-+]) ?(\d*)(?:√|sqrt) ?\(?\1 ?\2 ?\3(?:√|sqrt) ?\(?\1\b.*…\)*$/,
    (
      _,
      m,
    ) => [
      m[2] === "+" ? "endless_plus" : "endless_minus",
      [m[1], m[3] || 1],
      `√(${m[1]} ${m[2]} ${m[3]}√(${m[1]} ${m[2]} …`,
    ],
  ],
  [
    /^(?:\d+ ?[-+*]? ?)?(?:√|sqrt) ?\(?(\d+) ?(?:√|sqrt) ?\(?\1 ?(?:√|sqrt).*…\)*$/,
    (_, m) => ["endless_times", [m[1]], `√(${m[1]}√(${m[1]} …`],
  ],
  [
    /^(\d+) ?\+ ?(?:frac)?\(?(\d+)\)?\/?\(?\1 ?\+ ?(?:frac)?\(?\2\)?\/?\(?\1 ?\+ ?…\)*$/,
    (_, m) => ["endless_fraction", [m[1], m[2]], `${m[1]} + ${m[2]}/(${m[1]} + ${m[2]}/(${m[1]} + …`],
  ],
  [
    /\bsides (\d+), ?(\d+),? and (\d+)\b.*\bsimilar\b.*?\bis (\d+)\b/,
    (n) => ["similar_side", n.slice(0, 4), `a triangle similar to ${n.slice(0, 3).join(", ")}`],
  ],
  [
    /\b(\d+) (?:ft|feet|foot|m|meters) tall\b.*\bshadow\b.*?\b(\d+)\b.*\bshadow\b.*?\b(\d+)\b.*\bhow tall\b/,
    (_, m) => ["shadow", [m[1], m[2], m[3]], `a shadow of ${m[3]}, when ${m[1]} has one of ${m[2]}`],
  ],
  [
    /\b(?:similar|cubes|squares|spheres)\b.*\bratio (?:of )?(\d+) ?(?:to|:) ?(\d+)\b.*\bsmaller (?:one has (?:the|an?) )?(area|volume) (?:is |of )?(\d+)\b/,
    (
      _,
      m,
    ) => [
      m[3] === "area" ? "similar_area" : "similar_volume",
      [m[1], m[2], m[4]],
      `the larger ${m[3]}, with sides in the ratio ${m[1]} to ${m[2]}`,
    ],
  ],
  [/\btriangle (?:has |with )?sides (?:of )?(\d+), ?(\d+),? and (\d+)\b(.*)$/, (_, m) => {
    const sides = m.slice(1, 4);
    if (/\bradius\b.*\b(?:inside|inscribed|touches all)\b|\binscribed\b.*\bradius\b|\binradius\b/.test(m[4])) {
      return ["inscribed_circle", sides, `the circle inside a triangle with sides ${sides.join(", ")}`];
    }
    return /\barea\b/.test(m.input) ? ["heron", sides, `the area of a triangle with sides ${sides.join(", ")}`] : null;
  }],
  [/\bcorners \((\d+), ?(\d+)\), ?\((\d+), ?(\d+)\),? and \((\d+), ?(\d+)\).*\barea\b/, (_, m) => {
    const c = m.slice(1, 7);
    return ["shoelace", c, `the area of the triangle (${c[0]}, ${c[1]}), (${c[2]}, ${c[3]}), (${c[4]}, ${c[5]})`];
  }],
  [
    /\b(\d+) (?:dots |points )?inside\b.*?\b(\d+) (?:dots |points )?on (?:its|the) (?:border|boundary|edge)\b.*\barea\b/,
    (_, m) => ["pick", [m[1], m[2]], `the area of a shape with ${m[1]} dots inside and ${m[2]} on its border`],
  ],
  [
    /\btwo sides of a triangle are (\d+) and (\d+)\b.*\bwhole numbers\b/,
    (n) => ["third_side", n, `the third side of a triangle with sides ${n[0]} and ${n[1]}`],
  ],
  [
    /\bcube\b.*\bpainted\b.*\bcut\b.*?\b(\d+) (?:along|on)\b.*\b(no paint|(?:exactly )?[012] painted)\b/,
    (
      _,
      m,
    ) => [
      "painted_cube",
      [m[1], m[2] === "no paint" ? 0 : /\d/.exec(m[2])![0]],
      `a painted cube, cut into ${m[1]} along each edge`,
    ],
  ],
  [
    /^(?:point )?\((-?\d+), ?(-?\d+)\) is (?:reflected (?:in|across|over) the (?:line )?(x-axis|y-axis|y ?= ?x)|turned (?:90|180)°)/,
    (_, m) => {
      const steps = [m[1], m[2]].map((x) => Math.abs(+x));
      return ["moved_point", steps, `(${m[1]}, ${m[2]}), ${m[3] ? "reflected" : "turned"}`];
    },
  ],
  [
    /\br and s are the roots of x\^2 - (\d+)x \+ (\d+) = 0\b/,
    (_, m) => ["both_roots", [m[1], m[2]], `the roots of x^2 − ${m[1]}x + ${m[2]}, together`],
  ],
  [
    /\b(sum|product) of the (?:three )?(?:roots|solutions|zeros) of (\d*)x\^3 ([-+]) (\d*)x\^2 ([-+]) (\d*)x ([-+]) (\d+)\b/,
    (_, m) => {
      const isSum = m[1] === "sum";
      return [
        isSum ? "cubic_sum" : "cubic_product",
        [m[2] || 1, (isSum ? m[4] : m[8]) || 1],
        `the ${m[1]} of the roots of a cubic`,
      ];
    },
  ],
  [
    /\bxy \+ (\d*)x \+ (\d*)y = (\d+)\b/,
    (_, m) => ["simon", [m[1] || 1, m[2] || 1, m[3]], `xy + ${m[1]}x + ${m[2]}y = ${m[3]}`],
  ],
  [
    /\bx ([-+]) (?:1\/x|frac1x) = (\d+)\b.*\bx\^(\d) \+ (?:1\/x\^\3|frac1x\^\3)/,
    (
      _,
      m,
    ) => [
      m[1] === "+" ? "reciprocal_plus" : "reciprocal_minus",
      [m[2], m[3]],
      `x ${m[1]} 1/x = ${m[2]}, to the power ${m[3]}`,
    ],
  ],
  [
    /\bx \+ y = (\d+),? y \+ z = (\d+),?(?: and)? x \+ z = (\d+)\b/,
    (n) => ["three_sums", n, `x + y = ${n[0]}, y + z = ${n[1]}, x + z = ${n[2]}`],
  ],
  [
    /\bab = (\d+),? bc = (\d+),?(?: and)? ac = (\d+)\b/,
    (n) => ["three_products", n, `ab = ${n[0]}, bc = ${n[1]}, ac = ${n[2]}`],
  ],
  [
    /\bis (\d+) \* as old as\b.*?\bin (\d+) years\b.*?\bbe (\d+) \* as old\b/,
    (n) => ["ages", n, `${n[0]} times as old, and ${n[2]} times in ${n[1]} years`],
  ],
  [
    /^(\d+|two|three|four|five) (?:consecutive )?(whole|odd|even)? ?(?:numbers|integers)(?: in a row)? (?:add up to|have a sum of|have the sum) (\d+)\b/,
    (_, m) =>
      /\b(?:in a row|consecutive)\b/.test(m[0])
        ? [
          m[2] === "odd" || m[2] === "even" ? "in_a_row_by_2" : "in_a_row",
          [counted(m[1]), m[3]],
          `${counted(m[1])} ${m[2] ?? "whole"} numbers in a row with the sum ${m[3]}`,
        ]
        : null,
  ],
  [
    /^sum of (\d+|two|three|four|five) consecutive (whole|odd|even)? ?(?:numbers|integers) is (\d+)\b/,
    (
      _,
      m,
    ) => [
      m[2] === "odd" || m[2] === "even" ? "in_a_row_by_2" : "in_a_row",
      [counted(m[1]), m[3]],
      `${counted(m[1])} consecutive ${m[2] ?? "whole"} numbers with the sum ${m[3]}`,
    ],
  ],
  [
    /^(?:left)?\(1 ?([-+]) ?1\/(\d+) ?(?:right)?\) ?(?:left)?\(1 ?\1 ?1\/(\d+) ?(?:right)?\).*….*1\/(\d+) ?(?:right)?\)$/,
    (_, m) => ["folding_product", [m[2], m[4]], `(1 ${m[1]} 1/${m[2]})(1 ${m[1]} 1/${m[3]})… up to 1/${m[4]}`],
  ],
  [/^(\d+) \+ (\d+) \+ (\d+) \+(?: \d+ \+)* … \+ (\d+)$/, (_, m) => {
    const [a, b, c, last] = m.slice(1, 5).map(Number);
    const r = b / a;
    let next = c;
    if (!Number.isInteger(r) || r < 2 || c !== b * r) return null;
    while (next < last) next *= r;
    return next === last ? ["doubling_sum", [a, r, last], `${a} + ${b} + ${c} + … + ${last}`] : null;
  }],
  [/\b(\d+)(?:st|nd|rd|th) term (?:of|in) (?:the )?(?:[a-z]+ )?(?:sequence )?(\d+(?:, ?\d+)+)/, (_, m) => {
    const terms = m[2].split(",").map(Number);
    if (terms.length < 3) return null;
    const steps = terms.slice(1).map((x, i) => x - terms[i]);
    const ratio = terms[1] / terms[0];
    if (steps[0] !== steps[1] && Number.isInteger(ratio) && terms.slice(1).every((x, i) => x === terms[i] * ratio)) {
      return ["geometric_term", [m[1], terms[0], ratio], `term ${m[1]} of ${terms.join(", ")}, …`];
    }
    const growth = steps[1] - steps[0];
    return terms.length > 3 && growth > 0 && steps[0] > 0 && steps.slice(1).every((x, i) => x - steps[i] === growth)
      ? ["growing_term", [m[1], steps[0], growth], `term ${m[1]} of ${terms.join(", ")}, …`]
      : null;
  }],
  [
    /\bdivisors of (\d+) (?:are|that are) (perfect squares|odd|even)$/,
    (_, m) => [`divisors_${m[2].replace("perfect ", "")}`, [m[1]], `divisors of ${m[1]} that are ${m[2]}`],
  ],
  [
    /\bproduct of (?:all )?(?:the )?(?:divisors|factors) of (\d+)\b/,
    (_, m) => ["divisor_product", [m[1]], `the product of the divisors of ${m[1]}`],
  ],
  [
    /\b(?:gcd|gcf|greatest common divisor) of two numbers is (\d+)\b.*\blcm is (\d+)\b.*\bone of them is (\d+)\b/,
    (n) => ["gcd_lcm_other", n, `a number whose GCD with ${n[2]} is ${n[0]}, and whose LCM is ${n[1]}`],
  ],
  [
    /\b(?:gcd|gcf|greatest common divisor) of (\d+) and (\d+) is (\d+)\b.*\blcm\b/,
    (n) => ["gcd_to_lcm", n, `the LCM of ${n[0]} and ${n[1]}`],
  ],
  [
    /\bleaves? (?:a )?remainder (?:of )?(\d+) when (?:it is )?(?:÷|divided by) (?:each of )?(\d+), ?(\d+),? (?:or|and) (\d+)\b/,
    (_, m) => ["same_remainder", m.slice(1, 5), `remainder ${m[1]} when divided by ${m[2]}, ${m[3]} or ${m[4]}`],
  ],
  [
    /\bpacks of (\d+) and (?:packs )?(?:of )?(\d+)\b.*\b(?:can ?not|can you not|cant|impossible)\b/,
    (n) => ["two_packs", n, `what packs of ${n[0]} and ${n[1]} can’t make`],
  ],
  [/\bday of the week\b.*\bin (\d+) days\b/, (n) => ["weekday", n, `the weekday ${n[0]} days later`]],
  [
    /^(?:on a [a-z]+, )?(\d+) .*\bmean (?:score )?of (\d+)\b.*?\b(\d+) (?:others|other)\b.*\bmean (?:score )?of (\d+)\b.*\bmean (?:score )?of all\b/,
    (n) => ["two_means", n.slice(0, 4), `the mean of ${n[0]} with ${n[1]} and ${n[2]} with ${n[3]}`],
  ],
  [
    /\bgoes (up|down) (\d+) ?%.*\bgoes (up|down) (\d+) ?%/,
    (_, m) => ["percents_in_a_row", [m[2], m[4]], `${m[1]} ${m[2]}%, then ${m[3]} ${m[4]}%`],
  ],
  [
    /^(\d+) ?\^ ?\(?(-)? ?(\d)\/(\d)\)?$/,
    (
      _,
      m,
    ) => [
      "fraction_power",
      m[2] ? [m[1], m[3], m[4], 1] : [m[1], m[3], m[4]],
      `${m[1]} to the power ${m[2] ? "−" : ""}${m[3]}/${m[4]}`,
    ],
  ],
  [/\bscientific notation\b/, (n) => n.length ? ["scientific", [n.length], "a number in scientific notation"] : null],
  [/^log ?_? ?(\d+)[ ,]+(\d+)$/, (n) => ["logarithm", n, `log base ${n[0]} of ${n[1]}`]],
];

export const readStrategy = (text: string): Found | null => {
  const numbers = (text.match(/\d+/g) ?? []).map(Number);
  for (const [pattern, read] of [...STRATEGIES, ...CONCEPTS]) {
    const m = pattern.exec(text);
    const found = m && read(numbers, m);
    if (found) return found;
  }
  return null;
};
