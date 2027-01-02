import type { Strategy } from "./strategies.ts";

const N = String.raw`(\d+)`;
const ANY = String.raw`(\d+\/\d+|\d*\.\d+|\d+)`;
const make = (pattern: string) => new RegExp(pattern.replaceAll("ANY", ANY).replaceAll("NUM", N));

const said = (pattern: string, kind: string, shown: (...x: string[]) => string, order?: number[]): Strategy => [
  make(pattern),
  (_, m) => {
    const numbers = m.slice(1).filter((x) => x !== undefined);
    const ordered = order ? order.map((i) => numbers[i]) : numbers;
    return [kind, ordered, shown(...ordered)];
  },
];
const signed = (sign: string, n: string) => sign === "-" ? `-${n}` : n;

const FUNCTIONS = ["", "sin", "cos", "tan", "csc", "sec", "cot"];
const TRIG = "(sin|cos|tan|csc|sec|cot)";

const PLACES: Record<string, string> = {
  one: "1",
  "whole number": "1",
  ten: "10",
  hundred: "100",
  thousand: "1000",
  "ten thousand": "10000",
  "hundred thousand": "100000",
  tenth: "1/10",
  hundredth: "1/100",
  thousandth: "1/1000",
};
const PLACE = "((?:ten |hundred )?thousand|whole number|thousandth|hundredth|tenth|hundred|ten|one)s?";

const TIMES = ["", "", "twice", "three", "four", "five", "six", "seven", "eight", "nine"];

const TIME = String.raw`(\d+):(\d\d) ?([ap])\.? ?m\b\.?`;
const LONG = String.raw`(?:(\d+) hours?)?(?: and)? ?(?:(\d+) min(?:ute)?s?)?`;
const minutes = (hour: string, minute: string, half: string) =>
  String(+hour % 12 * 60 + +minute + (half === "p" ? 720 : 0));
const lasting = (hours = "0", rest = "0") => String(+hours * 60 + +rest);

const MATRIX = String.raw`beginpmatrix ${N} & ${N} ${N} & ${N} endpmatrix`;

const TIMES_A_YEAR: Record<string, string> = { "twice a year": "2", "every three months": "4", "every month": "12" };
const MONEY_WORDS = /\b(?:money|pay|earn|price|tax|cost|costs|business|expense|bank|principal|own|sell|borrows)\b/;

const CIRCLE_PARTS = /\b(?:circle|radii)\b/;

export const CONCEPTS: Strategy[] = [
  [
    /^do you call (.*)$/,
    (_, m) => CIRCLE_PARTS.test(m[1]) ? ["circle_word", ["0"], "the name of a part of a circle"] : null,
  ],
  said(
    "radius of a circle is NUM.*longest chord",
    "circle_longest",
    (r) => `the longest chord of a circle with the radius ${r}`,
  ),
  said(
    "longest chord of a circle is NUM long.*long is the radius",
    "circle_radius_of",
    (d) => `the radius of a circle with a chord of up to ${d}`,
  ),
  said(
    "ends of a diameter, and ab is NUM long.*from the center",
    "circle_half",
    (d) => `the way from the center to the end of a diameter of ${d}`,
  ),
  said(
    "tangent touches.*and pt is NUM long.*radius of the circle is NUM.*from the center",
    "circle_to_center",
    (t, r) => `a tangent of ${t} on a circle with the radius ${r}`,
  ),
  said(
    "tangent touches.*which is NUM from the center.*radius of the circle is NUM.*long is pt",
    "circle_touch",
    (h, r) => `a tangent from ${h} away on a circle with the radius ${r}`,
  ),
  said(
    "central angle of an arc is NUM ?°.*rest of the circle",
    "arc_rest",
    (b) => `the rest of a circle beside an arc of ${b}°`,
  ),
  said(
    "circle is (?:cut|divided) into NUM equal (?:arcs|parts)",
    "arc_equal",
    (n) => `a circle cut into ${n} equal arcs`,
  ),
  said(
    "fraction of (?:its|a|the) circle is an arc of NUM ?°",
    "arc_share",
    (a) => `the part of a circle that has ${a}°`,
  ),
  said(
    "circumference of a circle is NUM.*long is an arc of NUM ?°",
    "arc_length",
    (c, a) => `an arc of ${a}° on a circle that is ${c} around`,
  ),
  said("radius of NUM.*arc of NUM ?°.*long", "arc_pi", (r, a) => `an arc of ${a}° with the radius ${r}`),
  said(
    "circumference of a circle is NUM.*degrees is an arc.* NUM (?:cm )?long",
    "arc_degrees",
    (c, long) => `an arc ${long} long on a circle that is ${c} around`,
  ),
  said("inscribed angle cuts off an arc of NUM ?°", "inscribed_half", (b) => `an inscribed angle with an arc of ${b}°`),
  said(
    "inscribed angle is NUM ?°.*degrees is the arc",
    "inscribed_double",
    (x) => `the arc of an inscribed angle of ${x}°`,
  ),
  said(
    "central angle is NUM ?°.*inscribed angle",
    "inscribed_from_central",
    (b) => `an inscribed angle with the arc of a central angle of ${b}°`,
  ),
  said(
    "inscribed angle is NUM ?°.*central angle",
    "inscribed_to_central",
    (x) => `a central angle with the arc of an inscribed angle of ${x}°`,
  ),
  said(
    "diameter of a circle.*angle a is NUM ?°.*angle b",
    "inscribed_diameter",
    (x) => `a triangle on the diameter of a circle, with an angle of ${x}°`,
  ),
  said(
    "corners of abcd are on a circle.*is NUM ?°.*opposite",
    "inscribed_four",
    (x) => `the angle across from ${x}° in a circle`,
  ),
  said(
    "chords cross inside a circle\\..*are NUM ?° and NUM ?°",
    "circle_inside",
    (a, b) => `two chords with arcs of ${a}° and ${b}°`,
  ),
  said(
    "(?:secants|a secant and a tangent) meet outside a circle\\..*are NUM ?° and NUM ?°",
    "circle_outside",
    (a, b) => `two lines from outside a circle with arcs of ${a}° and ${b}°`,
  ),
  said(
    "two tangents meet outside a circle.*arc between them is NUM ?°",
    "circle_tangents",
    (a) => `two tangents with an arc of ${a}°`,
  ),
  said(
    "tangent and a chord meet on a circle.*is NUM ?°",
    "circle_tangent_chord",
    (c) => `a tangent and a chord with an arc of ${c}°`,
  ),
  said(
    "chords cross inside a circle at an angle of NUM ?°.*is NUM ?°",
    "circle_inside_arc",
    (x, b) => `two chords with an angle of ${x}° and an arc of ${b}°`,
  ),
  said(
    "secants meet outside a circle at an angle of NUM ?°.*is NUM ?°",
    "circle_outside_arc",
    (x, b) => `two secants with an angle of ${x}° and an arc of ${b}°`,
  ),
  said(
    "chords cross inside a circle.*parts of NUM and NUM\\..*is NUM",
    "chord_parts",
    (a, b, c) => `chords with the parts ${a} and ${b}, ${c} and x`,
  ),
  said(
    "two secants start.*after NUM and its far side after NUM\\..*after NUM",
    "secant_parts",
    (a, b, c) => `secants with the parts ${a} and ${b}, ${c} and x`,
  ),
  said(
    "tangent and a secant start.*after NUM and its far side after NUM",
    "tangent_length",
    (a, b) => `a tangent beside a secant with ${a} and ${b}`,
  ),
  said(
    "tangent is NUM long.*secant reaches the circle after NUM",
    "secant_far",
    (t) => `a secant beside a tangent of ${t}`,
  ),
  [
    /two tangents to a circle start at the same point.* is (\d+) long.* is (\d*)x(?: ?\+ ?(\d+))? long/,
    (_, m) => ["equal_tangents", [m[1], m[2] || "1", m[3] ?? "0"], `two tangents from the same point`],
  ],
  ...([
    ["how long is its radius|what is its radius", "circle_radius"],
    ["area is kπ", "circle_area"],
    ["circumference is kπ", "circle_around"],
  ].map(([words, kind]): Strategy => [
    new RegExp(String.raw`equation of a circle is .*y.*= (\d+)\..*(?:${words})`),
    (_, m) => [kind, [m[1]], `a circle whose equation ends in ${m[1]}`],
  ])),
  [
    /\b(radius|area|circumference) of (?:the circle )?.*x.*\^2 \+ .*y.*\^2 = (\d+)\b(?!.*\bk\b)/,
    (
      _,
      m,
    ) => [
      { radius: "circle_radius", area: "circle_area", circumference: "circle_around" }[m[1]]!,
      [m[2]],
      `the ${m[1]} of a circle whose equation ends in ${m[2]}`,
    ],
  ],
  [
    /equation of a circle is (?:\(x ([-+]) (\d+)\)|x)\^2 \+ (?:\(y ([-+]) (\d+)\)|y)\^2 = (\d+)\..*\b([xy])-coordinate/,
    (_, m) => {
      const [sign, n = "0"] = m[6] === "x" ? [m[1], m[2]] : [m[3], m[4]];
      return [
        "circle_center",
        [m[6] === "x" ? "1" : "2", signed(sign === "-" ? "+" : "-", n), m[5]],
        "the center of a circle from its equation",
      ];
    },
  ],
  [
    /center at \(.*radius of (\d+)\..*equation is/,
    (_, m) => ["circle_square", [m[1]], `the equation of a circle with the radius ${m[1]}`],
  ],
  [
    new RegExp(String.raw`opposite angle a is (\d+).*next to it is (\d+).*hypotenuse is (\d+).*what is ${TRIG} a\b`),
    (
      _,
      m,
    ) => [
      "trig_sides",
      [String(FUNCTIONS.indexOf(m[4])), m[1], m[2], m[3]],
      `${m[4]} A with the sides ${m[1]}, ${m[2]} and ${m[3]}`,
    ],
  ],
  [new RegExp(String.raw`(sin|cos|tan) a = ?${ANY} ?\. what is ${TRIG} a\b`), (_, m) => {
    const [from, to] = [FUNCTIONS.indexOf(m[1]), FUNCTIONS.indexOf(m[3])];
    const shown = `${m[3]} A when ${m[1]} A = {${m[2]}}`;
    return from === to
      ? null
      : to === from + 3
      ? ["trig_flip", [String(to), m[2]], shown]
      : to < 4
      ? ["trig_from", [String(to), String(from), m[2]], shown]
      : null;
  }],
  [
    new RegExp(String.raw`(sin|cos) a = ?${ANY} ?, and the hypotenuse is (\d+)`),
    (
      _,
      m,
    ) => [
      "trig_length",
      [String(FUNCTIONS.indexOf(m[1])), m[2], m[3]],
      `a side when ${m[1]} A = {${m[2]}} and the hypotenuse is ${m[3]}`,
    ],
  ],
  said(
    "median of a triangle is NUM long.*centroid from the corner",
    "median_to_corner",
    (m) => `the centroid on a median of ${m}`,
  ),
  said(
    "median of a triangle is NUM long.*centroid from the side",
    "median_to_side",
    (m) => `the centroid on a median of ${m}`,
  ),
  said(
    "centroid of a triangle is NUM from one corner.*long is the median",
    "median_from_corner",
    (m) => `the median with the centroid ${m} from the corner`,
  ),
  said(
    "median of a triangle, the centroid is NUM from the side",
    "median_from_side",
    (m) => `the centroid ${m} from the side`,
  ),
  said(
    "hypotenuse of a right triangle is NUM.*circumcenter",
    "circumcenter_right",
    (m) => `the circumcenter of a right triangle with the hypotenuse ${m}`,
  ),
  [
    /corners at \((\d+), ?(\d+)\), \((\d+), ?(\d+)\) and \((\d+), ?(\d+)\).*\b([xy])-coordinate of its centroid/,
    (_, m) => {
      const at = m[7] === "x" ? 1 : 2;
      return ["centroid_point", [String(at), m[at], m[at + 2], m[at + 4]], "the centroid of a triangle"];
    },
  ],
  [/\btriangle\b.*what is it called/, () => ["triangle_center", ["0"], "the name of a center of a triangle"]],
  [
    make(`digit is in the ${PLACE} place of ANY`),
    (_, m) => ["place_digit", [PLACES[m[1]], m[2]], `the ${m[1]}s digit of ${m[2]}`],
  ],
  said("much is the NUM worth in ANY", "place_worth", (d, n) => `what the ${d} is worth in ${n}`),
  [
    make(`^round ANY (?:to|off to) the nearest ${PLACE}`),
    (_, m) => ["round_to", [PLACES[m[2]], m[1]], `${m[1]} rounded to the nearest ${m[2]}`],
  ],
  [
    make(`(smallest|largest) whole number that rounds to NUM .*nearest ${PLACE}`),
    (
      _,
      m,
    ) => [
      m[1] === "smallest" ? "rounds_least" : "rounds_most",
      [PLACES[m[3]], m[2]],
      `the ${m[1]} number that rounds to ${m[2]}`,
    ],
  ],
  said(
    "many whole numbers (?:are there )?from NUM to NUM\\b(?! (?:are|have|end|contain))",
    "count_whole",
    (a, b) => `the whole numbers from ${a} to ${b}`,
  ),
  said(
    "many whole numbers (?:are there |are )?between NUM and NUM\\b(?! (?:are|have|end|contain))",
    "count_inside",
    (a, b) => `the whole numbers between ${a} and ${b}`,
  ),
  said(
    "many multiples of NUM (?:are there |are )?from NUM to NUM",
    "count_multiples",
    (k, a, b) => `the multiples of ${k} from ${a} to ${b}`,
  ),
  said(
    "many multiples of NUM (?:are there |are )?between NUM and NUM",
    "count_multiples_inside",
    (k, a, b) => `the multiples of ${k} between ${a} and ${b}`,
  ),
  said(
    "many even numbers (?:are there |are )?from NUM to NUM",
    "count_even",
    (a, b) => `the even numbers from ${a} to ${b}`,
  ),
  said(
    "many odd numbers (?:are there |are )?from NUM to NUM",
    "count_odd",
    (a, b) => `the odd numbers from ${a} to ${b}`,
  ),
  said("fence is NUM m long.*post every NUM m", "count_posts", (k, c) => `a fence of ${c} m with a post every ${k} m`, [
    1,
    0,
  ]),
  said("top of page NUM to the end of page NUM", "count_pages", (a, b) => `the pages from ${a} to ${b}`),
  said(
    "(?:smallest|next) palindrome (?:greater than|after) NUM",
    "palindrome_after",
    (n) => `the next palindrome after ${n}`,
  ),
  said(
    "(?:largest|last) palindrome (?:less than|before) NUM",
    "palindrome_before",
    (n) => `the last palindrome before ${n}`,
  ),
  [/how many (three|four|five|six|seven|eight|\d)-digit (?:numbers are )?palindromes/, (_, m) => {
    const size = ["three", "four", "five", "six", "seven", "eight"].indexOf(m[1]) + 3;
    return ["palindrome_count", [size > 2 ? size : m[1]], `the ${m[1]}-digit palindromes`];
  }],
  said("^i ?\\^ ?NUM\\??$", "power_of_i", (n) => `i^${n}`),
  said("^i ?\\^ ?NUM ?\\* ?i ?\\^ ?NUM\\??$", "i_powers", (a, b) => `i^${a} × i^${b}`),
  [/^(\d+)i ?\* ?(\d+)i\??$/, (_, m) => ["i_times", [m[1], m[2]], `${m[1]}i × ${m[2]}i`]],
  [/^\((\d+)i\) ?\^ ?2\??$/, (_, m) => ["i_square", [m[1]], `(${m[1]}i)^2`]],
  [
    /^\((\d+) ?\+ ?(\d*)i\) ?\((\d+) ?- ?(\d*)i\)\??$/,
    (_, m) =>
      m[1] === m[3] && m[2] === m[4]
        ? ["i_pair", [m[1], m[2] || "1"], `(${m[1]} + ${m[2]}i)(${m[1]} − ${m[2]}i)`]
        : null,
  ],
  [
    /there are (\d+) .*(doubles|triples) every (\d+) .*after (\d+)/,
    (
      _,
      m,
    ) => [
      "growth_times",
      [m[1], m[2] === "doubles" ? "2" : "3", m[3], m[4]],
      `${m[1]} that ${m[2].slice(0, -1)} every ${m[3]}, after ${m[4]}`,
    ],
  ],
  said(
    "half of .* gone every NUM .*there are NUM .*after NUM",
    "half_life",
    (now, gap, t) => `${now}, half gone every ${gap}, after ${t}`,
    [1, 0, 2],
  ),
  said(
    "has NUM people.*grows by NUM ?% every year.*after 2 years",
    "grows_percent",
    (p, x) => `${p} growing by ${x}% twice`,
  ),
  said(
    "has NUM people.*shrinks by NUM ?% every year.*after 2 years",
    "shrinks_percent",
    (p, x) => `${p} shrinking by ${x}% twice`,
  ),
  said("(?:growth|decay) factor .*y = \\d+\\(ANY\\)\\^x", "growth_factor", (b) => `the factor of (${b})^x`),
  said("(?:growth|decay) rate .*y = \\d+\\(ANY\\)\\^x", "growth_rate", (b) => `the rate of (${b})^x`),
  [
    /^\(x\^2 ([-+]) (\d*)x ([-+]) (\d+)\) ?\/ ?\(x ([-+]) (\d+)\)/,
    (
      _,
      m,
    ) => [
      "x_fraction_three",
      [signed(m[1], m[2] || "1"), signed(m[3], m[4]), signed(m[5], m[6])],
      `(x^2 ${m[1]} ${m[2]}x ${m[3]} ${m[4]}) ÷ (x ${m[5]} ${m[6]})`,
    ],
  ],
  [
    /^\(x\^2 - (\d+)\) ?\/ ?\(x ([-+]) (\d+)\)/,
    (_, m) => ["x_fraction_squares", [m[1], signed(m[2], m[3])], `(x^2 − ${m[1]}) ÷ (x ${m[2]} ${m[3]})`],
  ],
  [
    /^\((\d+)x ([-+]) (\d+)\) ?\/ ?\(x ([-+]) (\d+)\)/,
    (
      _,
      m,
    ) => [
      "x_fraction_common",
      [m[1], signed(m[2], m[3]), signed(m[4], m[5])],
      `(${m[1]}x ${m[2]} ${m[3]}) ÷ (x ${m[4]} ${m[5]})`,
    ],
  ],
  [
    /for which x (?:does|is) \(?\d+\)? ?\/ ?\(x ([-+]) (\d+)\) (?:have no value|undefined)/,
    (_, m) => ["x_fraction_zero", [signed(m[1], m[2])], `a fraction with the bottom x ${m[1]} ${m[2]}`],
  ],
  [
    /^\(?(\d+)\)? ?\/ ?\(?x\)? \+ \(?(\d+)\)? ?\/ ?\(?(\d+)x\)? = \(?k\)? ?\/ ?\(?\3x/,
    (_, m) => ["x_fraction_add", [m[1], m[2], m[3]], `{${m[1]}/x} + {${m[2]}/${m[3]}x}`],
  ],
  [
    /^(\d+)\((\d*)x ([-+]) (\d+)\) ([-+]) (\d+)x = kx/,
    (
      _,
      m,
    ) => [
      "like_terms",
      [m[1], m[2] || "1", signed(m[3], m[4]), signed(m[5], m[6])],
      `${m[1]}(${m[2]}x ${m[3]} ${m[4]}) ${m[5]} ${m[6]}x`,
    ],
  ],
  [
    /^sqrt ?(\d*)x ([-+]) (\d+) = (\d+)\b/,
    (_, m) => ["root_equation", [m[1] || "1", signed(m[2], m[3]), m[4]], `√(${m[1]}x ${m[2]} ${m[3]}) = ${m[4]}`],
  ],
  said(
    "number is \\* ?(?:by )?NUM, and then NUM is added\\. (?:the )?result is NUM",
    "words_times_plus",
    (a, b, r) => `${a}n + ${b} = ${r}`,
  ),
  [new RegExp(`^(\\d+) (more|less) than (twice|\\w+ \\*) a number is (\\d+)`), (_, m) => {
    const a = TIMES.indexOf(m[3].replace(" *", ""));
    return a < 2
      ? null
      : [`words_${m[2]}`, [m[1], String(a), m[4]], `${a}n ${m[2] === "more" ? "+" : "−"} ${m[1]} = ${m[4]}`];
  }],
  [/number and (twice|\w+ \*) that number add up to (\d+)/, (_, m) => {
    const a = TIMES.indexOf(m[1].replace(" *", ""));
    return a < 2 ? null : ["words_total", [String(a + 1), m[2]], `n + ${a}n = ${m[2]}`];
  }],
  said("^NUM ?\\* (?:the )?sum of a number and NUM is NUM", "words_sum", (a, b, r) => `${a}(n + ${b}) = ${r}`),
  [
    /^a (\S+) b = (\d+)a ([-+]) (\d+)b ?\. what is (\(?)(\d+) \1 (\d+)(?:\) \1 (\d+))?/,
    (_, m) =>
      m[8] ? m[3] === "+" ? ["sign_twice", [m[2], m[4], m[6], m[7], m[8]], `a made-up sign, twice`] : null : [
        m[3] === "+" ? "sign_plus" : "sign_minus",
        [m[2], m[4], m[6], m[7]],
        `${m[2]}a ${m[3]} ${m[4]}b with a = ${m[6]} and b = ${m[7]}`,
      ],
  ],
  [
    /^a (\S+) b = a\^2 \+ b\^2 ?\. what is (\d+) \1 (\d+)/,
    (_, m) => ["sign_squares", [m[2], m[3]], `a^2 + b^2 with a = ${m[2]} and b = ${m[3]}`],
  ],
  [
    /^a (\S+) b = ab \+ (\d+) ?\. what is (\d+) \1 (\d+)/,
    (_, m) => ["sign_product", [m[2], m[3], m[4]], `ab + ${m[2]} with a = ${m[3]} and b = ${m[4]}`],
  ],
  [
    /^domain of f\(x\) = sqrt ?(\d*)x ([-+]) (\d+)/,
    (_, m) => ["domain_root", [m[1] || "1", signed(m[2], m[3])], `the domain of √(${m[1]}x ${m[2]} ${m[3]})`],
  ],
  [
    /not in the domain of f\(x\) = \(1\)\/\((\d*)x ([-+]) (\d+)\)/,
    (_, m) => ["domain_bottom", [m[1] || "1", signed(m[2], m[3])], `the domain of 1/(${m[1]}x ${m[2]} ${m[3]})`],
  ],
  [
    /^range of f\(x\) = x\^2 ([-+]) (\d+)/,
    (_, m) => ["range_low", [signed(m[1], m[2])], `the range of x^2 ${m[1]} ${m[2]}`],
  ],
  [/^range of f\(x\) = (\d+) - x\^2/, (_, m) => ["range_high", [m[1]], `the range of ${m[1]} − x^2`]],
  [
    /^domain of f\(x\) = (\d+)x ([-+]) (\d+) is only ([-\d, ]+)\. what is the (largest|smallest) number in its range/,
    (_, m) => {
      const xs = m[4].split(",").map(Number);
      const x = m[5] === "largest" ? Math.max(...xs) : Math.min(...xs);
      return ["range_list", [m[1], signed(m[2], m[3]), String(x)], `the ${m[5]} value of ${m[1]}x ${m[2]} ${m[3]}`];
    },
  ],
  [
    /^(\d+)\^2 - (\d+)\^2 \+ (\d+)\^2 - (\d+)\^2$/,
    (_, m) => ["squares_in_turn", m.slice(1, 5), `${m[1]}^2 − ${m[2]}^2 + ${m[3]}^2 − ${m[4]}^2`],
  ],
  [/^(\d+) ?\^-(\d+)$/, (_, m) => ["negative_power", [m[1], "1", m[2]], `${m[1]} to the power −${m[2]}`]],
  [
    /^(?:left)?\( ?(\d+)\/(\d+) ?(?:right)?\) ?\^-(\d+)$/,
    (_, m) => ["negative_power", m.slice(1, 4), `{${m[1]}/${m[2]}} to the power −${m[3]}`],
  ],
  [
    /^(\d+) ?\^-3 ?\+ ?\1 ?\^-2 ?\+ ?\1 ?\^-1$/,
    (_, m) => ["negative_three", [m[1]], `three negative powers of ${m[1]}`],
  ],
  [
    /^(\d+) ?\^-(\d+) ?([-+]) ?\1 ?\^-(\d+)$/,
    (
      _,
      m,
    ) => [m[3] === "+" ? "negative_powers" : "negative_powers_minus", [m[1], m[2], m[4]], `negative powers of ${m[1]}`],
  ],
  [
    /sum of the (\d+)[a-z]{2} (?:triangular number )?and the (\d+)[a-z]{2} (triangular|square|pentagonal|hexagonal) number/,
    (
      _,
      m,
    ) => [
      "polygon_sum",
      [m[1], m[2], String(["triangular", "square", "pentagonal", "hexagonal"].indexOf(m[3]) + 3)],
      `triangular number ${m[1]} + ${m[3]} number ${m[2]}`,
    ],
  ],
  said("nth triangular number is NUM\\b", "polygon_which", (t) => `which triangular number is ${t}`),
  [
    make("^first three digits after the decimal point in ANY"),
    (_, m) => ["first_digits", [m[1], "3"], `the first three digits of {${m[1]}} as a decimal`],
  ],
  [
    make("^write ANY as a decimal\\. stop after four decimal places"),
    (_, m) => ["first_decimals", [m[1], "4"], `the first decimal places of {${m[1]}}`],
  ],
  [
    /^(one|\d+) [a-z]+ trades? for (\d+) [a-z]+, and (one|\d+) [a-z]+ trades? for (\d+) [a-z]+\..* for (\d+) [a-z]+/,
    (
      _,
      m,
    ) => [
      "trades",
      [m[1] === "one" ? "1" : m[1], m[2], m[3] === "one" ? "1" : m[3], m[4], m[5]],
      `two trades with ${m[5]}`,
    ],
  ],
  [
    /box plot .*end at (\d+) and (\d+)\..*from (\d+) to (\d+), with a line at (\d+)\..*?\b(interquartile range|range|median)\b/,
    (
      _,
      m,
    ) => [
      { range: "box_plot_range", median: "box_plot_median" }[m[6]] ?? "box_plot_box",
      m.slice(1, 6),
      `the ${m[6]} of a box plot`,
    ],
  ],
  [
    /dot plot has (\d+) dots? above (\d+), (\d+) dots? above (\d+) and (\d+) dots? above (\d+)\..*\b(mode|median|mean)\b/,
    (_, m) => [`dot_plot_${m[7]}`, m.slice(1, 7), `the ${m[7]} of a dot plot`],
  ],
  [
    /parallel lines are crossed .* is (\d+) ?°.*its (corresponding|alternate interior|alternate exterior|same-side interior) angle/,
    (
      _,
      m,
    ) => [
      {
        corresponding: "parallel_same",
        "alternate interior": "parallel_between",
        "alternate exterior": "parallel_outside",
      }[m[2]] ?? "parallel_side",
      [m[1]],
      `the ${m[2]} angle of ${m[1]}°`,
    ],
  ],
  [
    /parallel lines are crossed .*corresponding angles are (\d+)x ?° and (\d*)x \+ (\d+) ?°/,
    (_, m) => ["parallel_letters", [m[1], m[2] || "1", m[3]], `${m[1]}x = ${m[2]}x + ${m[3]}`],
  ],
  [
    new RegExp(`minutes (?:is it )?from ${TIME} to ${TIME}`),
    (
      _,
      m,
    ) => [
      "clock_minutes",
      [minutes(m[1], m[2], m[3]), minutes(m[4], m[5], m[6])],
      `the minutes from ${m[1]}:${m[2]} to ${m[4]}:${m[5]}`,
    ],
  ],
  [
    new RegExp(`(?:leaves|starts) at ${TIME} .*?(?:lasts|for) ${LONG}\\. when`),
    (_, m) =>
      m[4] || m[5]
        ? [
          "clock_end",
          [minutes(m[1], m[2], m[3]), lasting(m[4], m[5])],
          `${m[1]}:${m[2]} and ${lasting(m[4], m[5])} minutes`,
        ]
        : null,
  ],
  [
    new RegExp(`took ${LONG} and ended at ${TIME}`),
    (_, m) =>
      m[1] || m[2]
        ? [
          "clock_start",
          [minutes(m[3], m[4], m[5]), lasting(m[1], m[2])],
          `${lasting(m[1], m[2])} minutes before ${m[3]}:${m[4]}`,
        ]
        : null,
  ],
  [
    new RegExp(`${TIME} written on a 24-hour clock`),
    (_, m) => ["clock_to_24", [minutes(m[1], m[2], m[3])], `${m[1]}:${m[2]} on a 24-hour clock`],
  ],
  [
    new RegExp(`(?=.*determinant).*?${MATRIX}`),
    (_, m) => ["determinant", m.slice(1, 5), "the determinant of a matrix"],
  ],
  [
    new RegExp(`${MATRIX} and b = ${MATRIX}.*row (\\d), column (\\d) of a ?([-+]?) ?b\\b`),
    (
      _,
      m,
    ) => [
      m[11] === "+" ? "matrix_plus" : m[11] === "-" ? "matrix_minus" : "matrix_product",
      m.slice(1, 11),
      `A ${m[11]} B of two matrices`,
    ],
  ],
  [
    new RegExp(`${MATRIX}.*row (\\d), column (\\d) of (\\d*)a\\b`),
    (_, m) =>
      m[7]
        ? ["matrix_times", [m[7], ...m.slice(1, 7)], `${m[7]} times a matrix`]
        : ["matrix_entry", m.slice(1, 7), "a number in a matrix"],
  ],
  said(
    "has NUM .*(?:gives away|loses|spends|eats|uses) ANY of them.*left",
    "left_of",
    (total, f) => `what is left of ${total} without {${f}}`,
  ),
  said(
    "(?:gives away|loses|spends|eats|uses) ANY of .*then ANY of the rest\\. .*?NUM are left",
    "left_twice",
    (f, g, rest) => `the whole when ${rest} are left after {${f}} and {${g}} of the rest`,
  ),
  said(
    "(?:gives away|loses|spends|eats|uses) ANY of .*then NUM are left",
    "left_whole",
    (f, rest) => `the whole when ${rest} are left after {${f}}`,
  ),
  said(
    "sells NUM ?% of .*then NUM are left",
    "left_percent",
    (p, rest) => `the whole when ${rest} are left after ${p}%`,
  ),
  [
    /^(?:write |simplify |reduce )?(\d+)\/(\d+) (?:in|to) (?:lowest terms|(?:its )?simplest form)$|^(?:simplify|reduce) (\d+)\/(\d+)$/,
    (_, m) => {
      const [top, bottom] = [m[1] ?? m[3], m[2] ?? m[4]];
      return +top && +bottom ? ["lowest_terms", [top, bottom], `{${top}/${bottom}} in lowest terms`] : null;
    },
  ],
  [
    /^write (\d+)\/(\d+) with the (denominator|numerator) (\d+)/,
    (
      _,
      m,
    ) => [
      m[3] === "denominator" ? "with_denominator" : "with_numerator",
      [m[1], m[2], m[4]],
      `{${m[1]}/${m[2]}} with the ${m[3]} ${m[4]}`,
    ],
  ],
  [
    make("^NUM (?:is|=) (?:what|how many) ?% less than NUM$"),
    (_, m) => +m[1] < +m[2] ? ["percent_less", [m[1], m[2]], `${m[1]} is what percent less than ${m[2]}?`] : null,
  ],
  [
    make("^NUM (?:is|=) (?:what|how many) ?% (?:more|greater) than NUM$"),
    (_, m) =>
      +m[1] > +m[2] && +m[2] ? ["percent_more", [m[1], m[2]], `${m[1]} is what percent more than ${m[2]}?`] : null,
  ],
  [/\ba ?(?:cup|∪|union) ?b\b|\bunion of a and b\b/, () => ["set_union", ["0"], "the union of two sets"]],
  [
    /\ba ?(?:cap|∩|intersect(?:ion)?) ?b\b|\bintersection of a and b\b/,
    () => ["set_intersection", ["0"], "the intersection of two sets"],
  ],
  [/\b(?:[ab] ?=|set).*\b(?:a - b|b - a|complement of a)\b/, () => ["set_rest", ["0"], "what is left of a set"]],
  said(
    "^NUM(?: a)? (?:perfect|abundant|deficient)(?:,? (?:or )?(?:perfect|abundant|deficient))*(?: number)?$",
    "number_kind",
    (n) => `is ${n} perfect, abundant or deficient?`,
  ),
  said(
    "^(?:sum of )?(?:the |all )*proper (?:divisors|factors) of NUM$",
    "proper_divisor_sum",
    (n) => `the sum of the proper divisors of ${n}`,
  ),
  [
    /^when (\d*)x\^3 ([-+]) (\d*)x\^2 ([-+]) (\d*)x ([-+]) (\d+) is ÷ (?:by )?x ([-+]) (\d+), the quotient is ax\^2 \+ bx \+ c\. what is ([abc])$/,
    (
      _,
      m,
    ) => ["quotient_cubic", [
      m[1] || "1",
      signed(m[2], m[3] || "1"),
      signed(m[4], m[5] || "1"),
      signed(m[6], m[7]),
      signed(m[8] === "-" ? "+" : "-", m[9]),
      String("abc".indexOf(m[10])),
    ], `(${m[1]}x^3 ${m[2]} ${m[3]}x^2 ${m[4]} ${m[5]}x ${m[6]} ${m[7]}) ÷ (x ${m[8]} ${m[9]})`.replaceAll("-", "−")],
  ],
  [
    /^when (\d*)x\^2 ([-+]) (\d*)x ([-+]) (\d+) is ÷ (?:by )?x ([-+]) (\d+), the quotient is ax \+ b\. what is ([ab])$/,
    (
      _,
      m,
    ) => ["quotient_square", [
      m[1] || "1",
      signed(m[2], m[3] || "1"),
      signed(m[4], m[5]),
      signed(m[6] === "-" ? "+" : "-", m[7]),
      String("ab".indexOf(m[8])),
    ], `(${m[1]}x^2 ${m[2]} ${m[3]}x ${m[4]} ${m[5]}) ÷ (x ${m[6]} ${m[7]})`.replaceAll("-", "−")],
  ],
  [/^do you call (.*)$/, (_, m) => MONEY_WORDS.test(m[1]) ? ["financial_term", ["0"], "a financial term"] : null],
  [
    /kind of expense is that$|called in a list of net worth$|^balance of .* bank account goes from \d+ to \d+ dollars\. what did|dollars (?:that you save )?called$|store call the \d+ dollars that it adds$/,
    () => ["term_example", ["0"], "an example of a financial term"],
  ],
  said(
    "earns NUM dollars an hour\\. how many dollars is the gross pay for NUM hours",
    "wage_pay",
    (w, h) => `the pay for ${h} hours at ${w} dollars an hour`,
  ),
  said(
    "earns NUM dollars an hour, and time and a half for every hour above 40\\..* week of NUM hours",
    "overtime_pay",
    (w, h) => `the pay for ${h} hours at ${w} dollars an hour, with overtime`,
  ),
  said(
    "earns NUM dollars a week, \\+ a commission of NUM ?% .* with NUM dollars of sales",
    "commission_pay",
    (base, p, sales) => `${base} dollars plus ${p}% of ${sales}`,
  ),
  said(
    "gross income of NUM dollars a month\\. from that, NUM dollars go to income tax and NUM dollars to payroll tax",
    "net_after",
    (g, a, b) => `the net income from ${g} dollars, with taxes of ${a} and ${b}`,
  ),
  said(
    "gross income of NUM dollars a month, and NUM ?% of it goes to taxes",
    "net_percent",
    (g, p) => `the net income from ${g} dollars, with ${p}% in taxes`,
  ),
  said(
    "after NUM ?% is taken out for taxes, .* net income of NUM dollars",
    "gross_from_net",
    (p, net) => `the gross income when ${net} dollars are left after ${p}%`,
  ),
  said(
    "salary of NUM dollars a year.* each month",
    "monthly_pay",
    (year) => `a month’s part of ${year} dollars a year`,
  ),
  said(
    "has NUM dollars in a bank account, makes a deposit of NUM dollars and then a withdrawal of NUM dollars",
    "account_balance",
    (a, b, c) => `a balance of ${a}, plus ${b}, minus ${c}`,
  ),
  said(
    "net income of NUM dollars a month\\. the budget has NUM dollars for rent, NUM dollars for food and NUM dollars for everything else",
    "budget_left",
    (n) => `what a budget leaves of ${n} dollars`,
  ),
  said(
    "net income of NUM dollars a month and (?:spends|saves) NUM dollars of it",
    "budget_share",
    (n, part) => `${part} dollars as a percent of ${n}`,
  ),
  said(
    "net income of NUM dollars a month and budgets NUM ?% of it",
    "budget_part",
    (n, p) => `${p}% of a budget of ${n} dollars`,
  ),
  said(
    "that costs NUM dollars, and has NUM dollars already\\. how many weeks .* saves NUM dollars each week",
    "saving_weeks",
    (goal, have, w) => `saving ${w} dollars a week, from ${have} to ${goal}`,
  ),
  said(
    "car worth NUM dollars and has NUM dollars in savings\\..* owes NUM dollars on a car loan and NUM dollars on a credit card",
    "net_worth",
    (a, b, c, d) => `assets of ${a} and ${b}, and debts of ${c} and ${d}`,
  ),
  said(
    "buys NUM [a-z]+ for NUM dollars in all, and sells each of them for NUM dollars.*profit",
    "profit",
    (n, cost, each) => `the profit from ${n} things for ${each} dollars each, with costs of ${cost}`,
  ),
  said(
    "spends NUM dollars on .* bring in NUM dollars.*loss",
    "loss",
    (cost, got) => `the loss with costs of ${cost} and sales of ${got}`,
  ),
  said(
    "buys an? .* for NUM dollars and (?:adds a markup of|sells it for) NUM ?%",
    "markup",
    (n, p) => `${n} dollars with a markup of ${p}%`,
  ),
  said(
    "buys an? .* for NUM dollars and sells it for NUM dollars.*markup",
    "markup_rate",
    (a, b) => `the markup from ${a} to ${b} dollars`,
  ),
  said(
    "after a markup of NUM ?%, .* for NUM dollars",
    "before_markup",
    (p, sold) => `the cost before a markup of ${p}% to ${sold} dollars`,
  ),
  said(
    "pays NUM dollars for tools.* costs NUM dollars? to make and sells for NUM dollars.*break even",
    "break_even",
    (tools, make, price) => `breaking even with costs of ${tools}, and ${price} − ${make} for each one`,
  ),
  said(
    "costs NUM dollars, but today it is NUM ?% off\\..*do you save",
    "discount",
    (n, p) => `what ${p}% off ${n} dollars saves`,
  ),
  said(
    "costs NUM dollars, \\+ NUM ?% sales tax\\..*dollars is the tax",
    "just_tax",
    (n, p) => `${p}% tax on ${n} dollars`,
  ),
  said("costs NUM dollars, \\+ an? NUM ?% tip", "tipped", (n, p) => `${n} dollars plus a tip of ${p}%`),
  said(
    "costs NUM dollars\\. how many dollars is an? NUM ?% tip",
    "just_tip",
    (n, p) => `a tip of ${p}% on ${n} dollars`,
  ),
  said(
    "puts NUM dollars into an account that earns NUM ?% simple interest a year\\. how many dollars are in the account after NUM years",
    "interest_total",
    (n, r, y) => `${n} dollars with ${r}% simple interest for ${y} years`,
  ),
  said(
    "years does it take until NUM dollars earn NUM dollars of simple interest at NUM ?%",
    "interest_time",
    (n, z, r) => `how long ${n} dollars at ${r}% take to earn ${z}`,
  ),
  said(
    "much money earns NUM dollars of simple interest in NUM years at NUM ?%",
    "interest_money",
    (z, y, r) => `what earns ${z} dollars in ${y} years at ${r}%`,
  ),
  said(
    "borrows NUM dollars for NUM years? at NUM ?% simple interest.*equal monthly payments",
    "loan_payment",
    (n, y, r) => `the monthly payment for ${n} dollars at ${r}% for ${y} years`,
  ),
  said(
    "borrows NUM dollars and pays back NUM dollars a month for NUM months",
    "loan_cost",
    (n, pay, k) => `the interest on ${n} dollars, paid back with ${k} times ${pay}`,
  ),
  [
    /\b(\d+) dollars .*?(\d+) ?% interest a year, compounded (yearly|twice a year)\. how many dollars (are in|of interest).* (\d+) years?$/,
    (_, m) =>
      m[3] !== "yearly"
        ? m[4] === "are in" && m[5] === "1"
          ? ["compound_twice", [m[1], m[2]], `${m[1]} dollars at ${m[2]}%, compounded twice a year`]
          : null
        : [
          m[4] === "are in" ? "compound_total" : "compound_interest",
          [m[1], m[2], m[5]],
          `${m[1]} dollars at ${m[2]}% compound interest for ${m[5]} years`,
        ],
  ],
  said(
    "NUM dollars are saved for 2 years at NUM ?% a year\\. .* more .* compounded yearly than with simple interest",
    "compound_more",
    (n, r) => `compound and simple interest on ${n} dollars at ${r}%`,
  ),
  [
    /earns (\d+) ?% interest a year, compounded (twice a year|every three months|every month)\. what % does it earn each/,
    (_, m) => ["compound_each", [m[1], TIMES_A_YEAR[m[2]]], `${m[1]}% a year, ${m[2]}`],
  ],
  [
    /interest is compounded (twice a year|every three months|every month)\. how many .* in (\d+) years/,
    (_, m) => ["compound_times", [TIMES_A_YEAR[m[1]], m[2]], `interest ${m[1]} for ${m[2]} years`],
  ],
  said("rule of 72\\b.* at NUM ?%", "rule_of_72", (r) => `how long money takes to double at ${r}%`),
];
