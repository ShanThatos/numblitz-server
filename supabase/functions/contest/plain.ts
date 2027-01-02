// Works out the questions that no trick's code solves: a test's warm-ups, and all estimates.
// The steps look like those of a trick, which `steps.ts` of the function `problems` makes.

import { type Methods, type Solution, type Solved, type Step, type Test, trySolve } from "../problems/steps.ts";
import type { Question } from "./build.ts";
import { AMOUNTS, isGoodEstimate, NEAR_PERCENTS, PARTS } from "./estimate.ts";
import { commonDivisor, frac } from "./fractions.ts";

const step = (words: string, ...math: string[]): Step => ({
  do: words,
  math: math.map((line) => `$${line}$`),
});

/** 1324 is 1000, 300, 20 and 4. */
const partsOf = (n: number) =>
  [...String(n)].map((digit, i, { length }) => Number(digit) * 10 ** (length - 1 - i)).filter(
    Boolean,
  );

const zerosOf = (n: number) => /0*$/.exec(String(n))![0].length;

/** "30 and 3" or "200, 80 and 2". */
const list = (items: number[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : `${items[0]}`;

/** The round number just above `n`, if it is close enough to use instead: 2800 for 2789. */
const roundAbove = (n: number) => {
  const [unit, most] = n >= 100 ? [100, 15] : [10, 2];
  const above = Math.ceil(n / unit) * unit;
  return n > 10 && above > n && above - n <= most ? above : null;
};

/** The steps that add `n` to `total`, or take it away. */
const addOrTake = (total: number, sign: "+" | "-", n: number): Step[] => {
  const isSum = sign === "+";
  const apply = (from: number, x: number) => isSum ? from + x : from - x;
  const above = roundAbove(n);
  if (above && (isSum || above <= total)) {
    const [extra, near] = [above - n, apply(total, above)];
    return [
      step(
        `${n} is ${extra} less than ${above}. ${isSum ? "Add" : "Take away"} ${above}.`,
        `${total} ${sign} ${above} = ${near}`,
      ),
      step(
        isSum
          ? `That is ${extra} too much, so take ${extra} away.`
          : `That took away ${extra} too much, so add ${extra} back.`,
        `${near} ${isSum ? "-" : "+"} ${extra} = ${apply(total, n)}`,
      ),
    ];
  }
  // First the hundreds, then the rest. Below 100, first the tens.
  const unit = n >= 100 ? 100 : 10;
  const parts = [n - n % unit, n % unit].filter(Boolean);
  const words = isSum ? `Add ${n}` : `Take away ${n}`;
  let last = total;
  return [step(
    parts.length > 1 ? `${words} in two parts, ${list(parts)}.` : `${words}.`,
    ...parts.map((part) => {
      const line = `${last} ${sign} ${part} = ${apply(last, part)}`;
      last = apply(last, part);
      return line;
    }),
  )];
};

const solveSum = (first: number, rest: ["+" | "-", number][]) => {
  const [[sign, n]] = rest;
  // 3799 + 283 is as easy as 283 + 3799.
  if (rest.length === 1 && sign === "+" && roundAbove(first) && !roundAbove(n)) {
    return addOrTake(n, "+", first);
  }
  let total = first;
  return rest.flatMap(([sign, n]) => {
    const steps = addOrTake(total, sign, n);
    total = sign === "+" ? total + n : total - n;
    return steps;
  });
};

const solveProduct = (a: number, b: number): Step[] => {
  const product = a * b;
  if ((a === 50 || b === 50) && product % 100 === 0) {
    const other = product / 50;
    return [
      step(`50 is half of 100, so take half of ${other}.`, `${other} \\div 2 = ${other / 2}`),
      step("Multiply by 100.", `${other / 2} \\times 100 = ${product}`),
    ];
  }
  const zeros = zerosOf(a) + zerosOf(b);
  if (zeros) {
    const [x, y] = [a, b].map((n) => n / 10 ** zerosOf(n));
    const isOne = zeros === 1;
    const steps = x === 1 || y === 1 ? [] : solveProduct(x, y);
    const rest = `${isOne ? "Write the zero" : `Write the ${zeros} zeros`} at the end.`;
    if (!steps.length) return [step(rest, `${a} \\times ${b} = ${product}`)];
    const [{ do: words, math }, ...others] = steps;
    const start = words === "Multiply."
      ? `Leave out the zero${isOne ? "" : "s"} and multiply.`
      : `Leave out the zero${isOne ? "" : "s"}. ${words}`;
    return [{ do: start, math }, ...others, step(rest, `${a} \\times ${b} = ${product}`)];
  }
  const [large, small] = a > b ? [a, b] : [b, a];
  if (large < 10) return [step("Multiply.", `${a} \\times ${b} = ${product}`)];
  if (small === 2) return [step(`Double ${large}.`, `${large} \\times 2 = ${product}`)];
  if (small === 5) {
    return large % 2
      ? [
        step("5 is half of 10, so multiply by 10.", `${large} \\times 10 = ${large * 10}`),
        step("Take half.", `${large * 10} \\div 2 = ${product}`),
      ]
      : [
        step(`5 is half of 10, so take half of ${large}.`, `${large} \\div 2 = ${large / 2}`),
        step("Multiply by 10.", `${large / 2} \\times 10 = ${product}`),
      ];
  }
  const other = product / 25;
  if (other === 4 && (a === 25 || b === 25)) {
    return [step("Four 25s are 100, like four quarters.", `${a} \\times ${b} = 100`)];
  }
  if ((a === 25 || b === 25) && (other > 10 || other % 4 === 0)) {
    const quarter = `${Math.floor(other / 4) || ""}${
      other % 4 ? other % 4 === 2 ? frac(1, 2) : frac(other % 4, 4) : ""
    }`;
    return [
      step(`25 is 100 ÷ 4, so divide ${other} by 4.`, `${other} \\div 4 = ${quarter}`),
      step("Multiply by 100.", `${quarter} \\times 100 = ${product}`),
    ];
  }
  // 19 is 20 - 1, and 31 is 30 + 1. The smaller one first, as long as 9 is the smallest.
  for (const [x, y] of [[small, large], [large, small]]) {
    const above = x === 9 || x < 100 && x % 10 === 9 || x % 100 === 99;
    if (above) {
      return [
        step(
          `${x} is 1 less than ${x + 1}, so multiply by ${x + 1}.`,
          `${y} \\times ${x + 1} = ${y * (x + 1)}`,
        ),
        step(`Take one ${y} away.`, `${y * (x + 1)} - ${y} = ${product}`),
      ];
    }
    if (x > 10 && x % 10 === 1 && y > 10) {
      return [
        step(
          `${x} is 1 more than ${x - 1}, so multiply by ${x - 1}.`,
          `${y} \\times ${x - 1} = ${y * (x - 1)}`,
        ),
        step(`Add one more ${y}.`, `${y * (x - 1)} + ${y} = ${product}`),
      ];
    }
  }
  // With a single digit, the larger one is split.
  const [split, whole] = small < 10 ? [large, small] : [small, large];
  const parts = partsOf(split);
  return [
    step(
      small < 10
        ? `Split ${split} into ${list(parts)}, and multiply each part by ${whole}.`
        : `Split ${split} into ${list(parts)}, and multiply ${whole} by each part.`,
      ...parts.map((part) =>
        `${small < 10 ? `${part} \\times ${whole}` : `${whole} \\times ${part}`} = ${part * whole}`
      ),
    ),
    step("Add them.", `${parts.map((part) => part * whole).join(" + ")} = ${product}`),
  ];
};

/** Divides by the first number and then by the second, instead of by both at once. */
const IN_TWO: Record<number, [number, number]> = {
  12: [2, 6],
  14: [2, 7],
  16: [2, 8],
  18: [2, 9],
  24: [4, 6],
  28: [4, 7],
  32: [4, 8],
  36: [4, 9],
  42: [6, 7],
  48: [6, 8],
};

const solveQuotient = (a: number, b: number): Step[] => {
  const answer = a / b;
  const parts = partsOf(answer);
  if (parts.length === 1) {
    return [step(`What times ${b} is ${a}?`, `${answer} \\times ${b} = ${a}`)];
  }
  if (b === 5) {
    return [
      step(`5 is half of 10, so double ${a}.`, `${a} \\times 2 = ${a * 2}`),
      step("Divide by 10.", `${a * 2} \\div 10 = ${answer}`),
    ];
  }
  if (b === 25) {
    return [
      step(`25 is 100 ÷ 4, so multiply by 4.`, `${a} \\times 4 = ${a * 4}`),
      step("Divide by 100.", `${a * 4} \\div 100 = ${answer}`),
    ];
  }
  if (b === 15 || b === 35 || b === 45) {
    return [
      step(
        "Double both numbers. The answer stays the same.",
        `${a} \\times 2 = ${a * 2}`,
        `${b} \\times 2 = ${b * 2}`,
      ),
      step("Leave out a zero from both, and divide.", `${a / 5} \\div ${b / 5} = ${answer}`),
    ];
  }
  const above = roundAbove(answer);
  if (above && answer > 37 && above - answer <= 2) {
    const extra = above - answer;
    return [
      step(
        `Find a round number of ${b}s that is close to ${a}.`,
        `${above} \\times ${b} = ${above * b}`,
      ),
      step(`See how much too big that is.`, `${above * b} - ${a} = ${extra * b}`),
      step(
        `That is ${extra === 1 ? `one ${b}` : `two ${b}s`} too many, so take ${extra} away.`,
        `${above} - ${extra} = ${answer}`,
      ),
    ];
  }
  if (b in IN_TWO) {
    const [first, second] = IN_TWO[b];
    return [
      step(
        `${b} is ${first} × ${second}, so divide by ${first} first.`,
        `${a} \\div ${first} = ${a / first}`,
      ),
      step(`Then divide by ${second}.`, `${a / first} \\div ${second} = ${answer}`),
    ];
  }
  return [
    step(
      `Split ${a} into parts that ${b} goes into.`,
      `${a} = ${parts.map((part) => part * b).join(" + ")}`,
    ),
    step("Divide each part.", ...parts.map((part) => `${part * b} \\div ${b} = ${part}`)),
    step("Add them.", `${parts.join(" + ")} = ${answer}`),
  ];
};

const solveDecimals = (a: string, sign: string, b: string) => {
  const placesOf = (text: string) => text.length - 1 - text.indexOf(".");
  /** Without the zeros at the end, and after "=" when there were any. */
  const written = (amount: number, places: number) => {
    const all = amount.toFixed(places).replace(/^0\./, ".");
    const short = all.replace(/\.?0+$/, "");
    return short === all ? all : `${all} = ${short}`;
  };
  if (sign === "\\times") {
    const [x, y] = [a, b].map((text) => Number(text.replace(".", "")));
    const places = placesOf(a) + placesOf(b);
    const [{ do: words, math }, ...rest] = solveProduct(x, y);
    return [
      {
        do: words === "Multiply."
          ? "Leave out the decimal points and multiply."
          : `Leave out the decimal points. ${words}`,
        math,
      },
      ...rest,
      step(
        `The two numbers have ${places} decimal places in all, so the answer has ${places} too.`,
        `${a} \\times ${b} = ${written(x * y / 10 ** places, places)}`,
      ),
    ];
  }
  const most = Math.max(placesOf(a), placesOf(b));
  const [x, y] = [a, b].map((text) => text + "0".repeat(most - placesOf(text)));
  const total = sign === "+" ? Number(a) + Number(b) : Number(a) - Number(b);
  const [padded, before] = x === a ? [y, b] : [x, a];
  const isPadded = padded !== before;
  const verb = sign === "+" ? "add" : "subtract";
  return [
    ...(isPadded
      ? [step(
        `Give both numbers ${most} decimal places, so that the points line up.`,
        `${before} = ${padded}`,
      )]
      : []),
    step(
      isPadded ? `${verb[0].toUpperCase()}${verb.slice(1)}.` : `Line up the points, and ${verb}.`,
      `${x} ${sign} ${y} = ${written(total, most)}`,
    ),
  ];
};

const multiplyFractions = (a: number, b: number, c: number, d: number) => {
  // One top and the other bottom, divided by what goes into both.
  const [first, second] = [commonDivisor(a, d), commonDivisor(b, c)];
  const [w, x, y, z] = [a / first, b / second, c / second, d / first];
  const answer = x * z === 1 ? `${w * y}` : frac(w * y, x * z);
  const pair = (top: number, bottom: number, by: number) =>
    by === 1
      ? []
      : [`${top === bottom ? `both ${top}s` : `the ${top} and the ${bottom}`} by ${by}`];
  const cancels = [...pair(a, d, first), ...pair(c, b, second)];
  return [
    ...(cancels.length
      ? [step(
        `Cancel: divide ${cancels.join(", and ")}.`,
        `${frac(a, b)} \\times ${frac(c, d)} = ${frac(w, x)} \\times ${frac(y, z)}`,
      )]
      : []),
    step(
      "Multiply the tops, then the bottoms.",
      `\\frac{${w} \\times ${y}}{${x} \\times ${z}} = ${answer}`,
    ),
  ];
};

const addLikeFractions = (a: number, sign: "+" | "-", c: number, bottom: number) => {
  const isSum = sign === "+";
  const top = isSum ? a + c : a - c;
  const common = commonDivisor(top, bottom);
  const [x, y] = [top / common, bottom / common];
  const wholes = Math.floor(x / y);
  return [
    step(
      `The bottoms are the same, so only ${isSum ? "add" : "subtract"} the tops.`,
      `${frac(a, bottom)} ${sign} ${frac(c, bottom)} = ${frac(top, bottom)}`,
    ),
    ...(y === 1
      ? [step(`Divide the top by the bottom.`, `${top} \\div ${bottom} = ${x}`)]
      : common > 1
      ? [
        step(`Divide the top and the bottom by ${common}.`, `${frac(top, bottom)} = ${frac(x, y)}`),
      ]
      : []),
    ...(y > 1 && x > y
      ? [step(
        `${y} goes into ${x} ${
          wholes === 1 ? "once" : wholes === 2 ? "twice" : `${wholes} times`
        }, and ${x % y} is left over.`,
        `${frac(x, y)} = ${wholes}${frac(x % y, y)}`,
      )]
      : []),
  ];
};

/** The questions of fractions.ts. `null` for another one. */
const solveFractions = (question: string) => {
  const fraction = String.raw`\\frac\{(\d+)\}\{(\d+)\}`;
  const match = (pattern: string) => new RegExp(`^${pattern}$`).exec(question)?.slice(1);
  const two = match(`${fraction} (\\\\times|\\\\div) ${fraction}`);
  if (two) {
    const [a, b, c, d] = [two[0], two[1], two[3], two[4]].map(Number);
    if (two[2] === "\\times") return multiplyFractions(a, b, c, d);
    return [
      step(
        "Flip the second fraction, and multiply.",
        `${frac(a, b)} \\div ${frac(c, d)} = ${frac(a, b)} \\times ${frac(d, c)}`,
      ),
      ...multiplyFractions(a, b, d, c),
    ];
  }
  const alike = match(`${fraction} ([+-]) ${fraction}`);
  if (alike) return addLikeFractions(+alike[0], alike[2] as "+" | "-", +alike[3], +alike[1]);
  const part = match(`(\\d+) \\\\times ${fraction}`)?.map(Number);
  if (part) {
    const [n, top, bottom] = part;
    return [
      step(`Divide by the bottom, ${bottom}.`, `${n} \\div ${bottom} = ${n / bottom}`),
      step(`Multiply by the top, ${top}.`, `${n / bottom} \\times ${top} = ${n / bottom * top}`),
    ];
  }
  const halves = match(String.raw`(\d+) \\div (\d+\.5)`)?.map(Number);
  if (halves) {
    const [n, divisor] = halves;
    return [
      step(
        "Double both numbers. The answer stays the same.",
        `${n} \\times 2 = ${n * 2}`,
        `${divisor} \\times 2 = ${divisor * 2}`,
      ),
      step("Divide.", `${n * 2} \\div ${divisor * 2} = ${n / divisor}`),
    ];
  }
  const [n, divisor] = match(String.raw`(\d+) \\div (\d+)`)?.map(Number) ?? [];
  if (!divisor || n % divisor === 0) return null;
  const [answer, rest] = [Math.floor(n / divisor), n % divisor];
  const parts = partsOf(answer);
  const last = parts.length - 1;
  // What is left over stays with the last part.
  const amounts = parts.map((part, i) => part * divisor + (i === last ? rest : 0));
  const steps = parts.map((part, i) =>
    `${amounts[i]} \\div ${divisor} = ${part}${i === last ? `\\text{ R}${rest}` : ""}`
  );
  const mixed = `${n} \\div ${divisor} = ${answer}${frac(rest, divisor)}`;
  if (!last) {
    return [step("Divide.", ...steps), step(`Write the remainder over ${divisor}.`, mixed)];
  }
  return [
    step(`Split ${n} into easy parts.`, `${n} = ${amounts.join(" + ")}`),
    step(`Divide each part by ${divisor}.`, ...steps),
    step(
      `Add them, and write the remainder over ${divisor}.`,
      `${parts.join(" + ")} = ${answer}`,
      mixed,
    ),
  ];
};

/** The signs and numbers after the first one. */
type Rest = ["+" | "-", number][];
const readChain = (question: string): [first: number, rest: Rest] | null => {
  if (!/^\d+( [+-] \d+)+$/.test(question)) return null;
  const [first, ...rest] = question.split(/ (?=[+-])/);
  return [+first, rest.map((x) => [x[0] as "+" | "-", Number(x.slice(2))])];
};

/** 1867 - 1219 - 21, where the last two make a round number. */
const isTakenTogether = (rest: Rest) =>
  rest.length === 2 && rest.every(([sign]) => sign === "-") &&
  (rest[0][1] + rest[1][1]) % 100 === 0;

const solveChain = (first: number, rest: Rest): Step[] => {
  if (isTakenTogether(rest)) {
    const [[, b], [, c]] = rest;
    return [
      step(
        "Take both away at once, because together they are a round number.",
        `${b} + ${c} = ${b + c}`,
      ),
      step("Subtract.", `${first} - ${b + c} = ${first - b - c}`),
    ];
  }
  const [[sign, n]] = rest;
  if (rest.length === 1 && sign === "-" && n > first) {
    return [
      step(
        `${n} is larger than ${first}, so subtract the other way.`,
        `${n} - ${first} = ${n - first}`,
      ),
      step(
        `You take away more than there is, so the answer is below zero.`,
        `${first} - ${n} = ${first - n}`,
      ),
    ];
  }
  if (rest.length < 3) return solveSum(first, rest);
  let last = first;
  return [step(
    rest.every(([sign]) => sign === "+")
      ? "Add one number after the other."
      : "Go from left to right.",
    ...rest.map(([sign, n]) => {
      const line = `${last} ${sign} ${n} = ${sign === "+" ? last + n : last - n}`;
      last = sign === "+" ? last + n : last - n;
      return line;
    }),
  )];
};

/** 6 × 9 + 14 - 4 × 7 */
const solveInOrder = (question: string): Step[] | null => {
  const brackets = /\((\d+) ([+-]) (\d+)\)/.exec(question);
  if (brackets) {
    const [group, a, sign, b] = brackets;
    const inside = sign === "+" ? +a + +b : +a - +b;
    const rest = solveInOrder(question.replace(group, `${inside}`));
    return rest && [step("Start with the brackets.", `${a} ${sign} ${b} = ${inside}`), ...rest];
  }
  if (!/^\d+( (\+|-|\\times) \d+)*$/.test(question)) return null;
  const terms = question.split(/ (?:\+|-) /);
  const signs: string[] = question.match(/(?<= )[+-](?= )/g) ?? [];
  const values = terms.map((term) => term.split(" \\times ").reduce((a, b) => a * +b, 1));
  const lines = terms.flatMap((term, i) => /\D/.test(term) ? [`${term} = ${values[i]}`] : []);
  const total = values.reduce((sum, n, i) => signs[i - 1] === "-" ? sum - n : sum + n);
  return [
    step("Multiply first.", ...lines),
    step(
      signs.includes("-")
        ? signs.includes("+") ? "Then add and subtract." : "Then subtract."
        : "Then add.",
      `${values.map((n, i) => `${i ? `${signs[i - 1]} ` : ""}${n}`).join(" ")} = ${total}`,
    ),
  ];
};

/** The two that are easiest to multiply first. */
const solveThreeFactors = (factors: number[]): Step[] => {
  const [[x, y, z]] = [[0, 1, 2], [0, 2, 1], [1, 2, 0]].map((order) => order.map((i) => factors[i]))
    .sort(([a, b], [c, d]) => Number(c * d % 10 === 0) - Number(a * b % 10 === 0) || a * b - c * d);
  return [
    step(
      `Multiply two of them first. ${x} × ${y} is ${x * y % 10 ? "small" : "a round number"}.`,
      `${x} \\times ${y} = ${x * y}`,
    ),
    step("Multiply by the third.", `${x * y} \\times ${z} = ${x * y * z}`),
  ];
};

/** `null` for a kind that isn't known here. */
const solveWarmup = (question: string): Step[] | null => {
  const withFractions = solveFractions(question);
  if (withFractions) return withFractions;
  const [, c, middle, d] = /^(\d*\.\d+) (\+|-|\\times) (\d*\.\d+)$/.exec(question) ?? [];
  if (c) return solveDecimals(c, middle, d);
  const [, a, sign, b] = /^(\d+) (\\times|\\div) (\d+)$/.exec(question) ?? [];
  if (a) return sign === "\\div" ? solveQuotient(+a, +b) : solveProduct(+a, +b);
  const chain = readChain(question);
  if (chain) return solveChain(...chain);
  const factors = /^\d+ \\times \d+ \\times \d+$/.test(question) &&
    question.split(" \\times ").map(Number);
  return factors ? solveThreeFactors(factors) : solveInOrder(question);
};

/** How close an estimate here must be: a little closer than contests ask. */
const CLOSE = 0.045;

const roundTo = (n: number, unit: number) => Math.round(n / unit) * unit;

/** `n` with only its first `digits` digits: 838 is 800 or 840. */
const shorten = (n: number, digits: number) =>
  roundTo(n, 10 ** Math.max(0, String(Math.round(n)).length - digits));

const digitsOf = (n: number) => String(n).length - zerosOf(n);

const isClose = (near: number, exact: number) => Math.abs(near - exact) <= exact * CLOSE;

/** How far the numbers moved, so that they stay as near as they can. */
const moved = (factors: number[], near: number[]) =>
  near.reduce((sum, x, i) => sum + Math.abs(x - factors[i]) / factors[i], 0);

/** `texts` are the factors as the question shows them, such as 12 5/6 or π. */
const roundingStep = (factors: number[], near: number[], texts = factors.map(String)) => {
  const isMixed = near.some((x, i) => x > factors[i]) && near.some((x, i) => x < factors[i]);
  const words = !isMixed
    ? "Round to easy numbers."
    : factors.length === 2
    ? "Round one up and one down, to keep the answer close."
    : "Round some up and some down, to keep the answer close.";
  const isPower = new Set(factors).size === 1;
  const written = texts.join(" \\times ");
  return step(
    words,
    ...(isPower ? [`${factors[0]}^${factors.length} = ${written}`] : []),
    `${written} ≈ ${near.join(" \\times ")}`,
  );
};

/** 349² is about 350², because 35² is worth knowing, like the squares up to 25². */
const estimateSquare = (n: number): [Step[], number] | null => {
  const near = [100, 50, 10].map((unit) => roundTo(n, unit)).find((x) =>
    (x < 260 || x % 50 === 0) && Math.abs(x * x / (n * n) - 1) < 0.036
  );
  if (!near) return null;
  const zeros = zerosOf(near);
  const root = near / 10 ** zeros;
  const total = near * near;
  return [
    [
      ...(near === n
        ? []
        : [step("Round to a number whose square is easy.", `${n}^2 ≈ ${near}^2`)]),
      step(
        `${near === n ? `Square ${root}` : `The square of ${root} is ${root * root}`}, and write ${
          zeros * 2
        } zeros.`,
        ...(near === n ? [`${root}^2 = ${root * root}`] : []),
        `${near}^2 = ${total}`,
      ),
    ],
    total,
  ];
};

/** What a number that isn't its own rounding costs: nobody thinks of 1700 for 1519. */
const UNEXPECTED = 2.5;
/** `n` rounded down and up with `digits` digits, and to a 5 at the end: 24 is about 25. */
const roundings = (n: number, digits: number) => {
  const unit = 10 ** Math.max(0, String(Math.round(n)).length - digits);
  return [unit, unit / 2].flatMap((x) => [Math.floor(n / x) * x, Math.ceil(n / x) * x]);
};
/** Whether `n` rounds to `near`, up or down: 1519 to 1500, 1600, 1000 or 2000. */
const isRounding = (n: number, near: number) =>
  near === n || [1, 2, digitsOf(near)].some((digits) => roundings(n, digits).includes(near));

/** Two round numbers with about the same product: 540 × 84 is about 500 × 90. */
const roundTwo = (factors: number[], exact: number) => {
  const [a, b] = factors;
  // One is rounded. The other is rounded too, or makes up for it.
  const pairs = [[a, b], [b, a]].flatMap(([x, y], i) =>
    [1, 2].flatMap((digits) => {
      const round = shorten(x, digits);
      const other = exact / round;
      return [y, ...roundings(y, 1), ...roundings(y, 2), shorten(other, 1), shorten(other, 2)]
        .map((other) => i ? [other, round] : [round, other]);
    })
  ).filter((pair) => pair.every((n) => n > 0 && Number.isInteger(n)));
  // Few digits are easy to multiply, and a number that moves little is easy to find.
  const costOf = (near: number[]) =>
    1.5 * digitsOf(near[0]) * digitsOf(near[1]) + 14 * moved(factors, near) +
    15 * Math.abs(near[0] * near[1] / exact - 1) +
    UNEXPECTED * near.filter((x, i) => !isRounding(factors[i], x)).length;
  const error = ([x, y]: number[]) => Math.abs(x * y - exact);
  return pairs.filter(([x, y]) => isClose(x * y, exact)).sort((x, y) => costOf(x) - costOf(y))[0] ??
    pairs.sort((x, y) => error(x) - error(y))[0];
};

/**
 * `exact` is given where the factors are rounded already, so that the answer stays close to the
 * right one, and `texts` as for roundingStep.
 */
const estimateTwo = (
  factors: number[],
  exact = factors[0] * factors[1],
  texts?: string[],
): [Step[], number] => {
  const [a, b] = factors;
  const isWhole = exact === a * b && !texts;
  const square = a === b && a !== 25 && isWhole ? estimateSquare(a) : null;
  if (square) return square;
  if (isWhole && factors.every(Number.isInteger) && factors.includes(25)) {
    const other = exact / 25;
    const near = [40, 4].map((unit) => roundTo(other, unit)).find((x) => isClose(x, other))!;
    return [
      [
        step(
          `25 is 100 ÷ 4, so divide ${other} by 4.${near === other ? "" : " Round it first."}`,
          ...(near === other ? [] : [`${other} ≈ ${near}`]),
          `${near} \\div 4 = ${near / 4}`,
        ),
        step("Multiply by 100.", `${near / 4} \\times 100 = ${near * 25}`),
      ],
      near * 25,
    ];
  }
  const near = roundTwo(factors, exact);
  const total = near[0] * near[1];
  if (!moved(factors, near)) {
    return [
      isWhole ? solveProduct(a, b) : [step("Multiply.", `${a} \\times ${b} = ${total}`)],
      total,
    ];
  }
  return [
    [roundingStep(factors, near, texts), step("Multiply.", `${near.join(" \\times ")} = ${total}`)],
    total,
  ];
};

const estimateThree = (factors: number[]): [Step[], number] => {
  const exact = factors.reduce((a, b) => a * b);
  const [first] = factors;
  if (first % 10 === 0 && first < 100 && factors.every((n) => n === first)) {
    const digit = first / 10;
    return [
      [
        step(
          `Work out ${digit} × ${digit} × ${digit}, and write 3 zeros.`,
          `${digit}^3 = ${digit ** 3}`,
          `${first}^3 = ${exact}`,
        ),
      ],
      exact,
    ];
  }
  const tens = (n: number) =>
    n === 25 ? [25, 20, 30] : [...new Set([Math.floor(n / 10) * 10, Math.ceil(n / 10) * 10])];
  // Two round numbers first, and then the last one, which can make up for them.
  const choices = [[0, 1, 2], [0, 2, 1], [1, 2, 0]].flatMap(([i, j, last]) =>
    tens(factors[i]).flatMap((x) =>
      tens(factors[j]).flatMap((y) => {
        const product = x * y;
        const short = shorten(product, 1);
        const easy = Math.abs(short - product) <= product * 0.03 ? short : product;
        return [factors[last], roundTo(factors[last], 10), Math.round(exact / easy)].map((z) => {
          const near = [...factors];
          [near[i], near[j], near[last]] = [x, y, z];
          const total = easy * z;
          const hard = digitsOf(easy) * digitsOf(z);
          return {
            near,
            total,
            lines: [
              `${x} \\times ${y} = ${product}${easy === product ? "" : ` ≈ ${easy}`}`,
              `${easy} \\times ${z} = ${total}`,
            ],
            // 37 × 37 × 37 is not close to 30 × 30 × 57.
            cost: hard + 3 * moved(factors, near) + (easy === product ? 0 : 0.5) +
              (near.some((n, k) => Math.abs(n - factors[k]) > factors[k] * 0.2) ? 10 : 0),
          };
        });
      })
    )
  );
  const { near, total, lines } = choices.filter((x) => isClose(x.total, exact))
    .sort((a, b) => a.cost - b.cost)[0];
  return [
    [
      ...(moved(factors, near) ? [roundingStep(factors, near)] : []),
      step("Multiply the round numbers first.", ...lines),
    ],
    total,
  ];
};

const estimateProduct = (factors: number[]) =>
  factors.length === 2 ? estimateTwo(factors) : estimateThree(factors);

const estimateQuotient = (a: number, b: number): [Step[], number] => {
  const exact = a / b;
  if (b === 25) {
    const near = Math.round(a / 100);
    return [
      [
        step("25 is 100 ÷ 4, so divide by 100 first, and round.", `${a} \\div 100 ≈ ${near}`),
        step("Multiply by 4.", `${near} \\times 4 = ${near * 4}`),
      ],
      near * 4,
    ];
  }
  const divisors = [...new Set([...[10, 5].flatMap((x) => [Math.floor(b / x) * x, Math.ceil(b / x) * x]), b])];
  const choices = divisors.filter((x) => x && Number.isInteger(x)).flatMap((divisor) =>
    [a / divisor, exact].flatMap((quotient) =>
      [shorten(quotient, 1), shorten(quotient, 2), roundTo(quotient, 50)].map((answer) => {
        const near = answer * divisor;
        const digits = digitsOf(answer);
        // 14000 ÷ 28 is easy, and 16650 ÷ 37 is not. Doubling both helps with a 5 at the end.
        const isHard = divisor % 10 === 0 ? 0 : divisor % 5 === 0 ? 1.5 : digits === 1 ? 0 : 5;
        return {
          divisor,
          answer,
          near,
          cost: [0, 0, 0.6, 2][Math.min(digits, 3)] + isHard + 15 * moved([a, b], [near, divisor]) +
            25 * Math.abs(answer / exact - 1),
        };
      })
    )
  );
  const { divisor, answer, near } = choices.filter((x) => isClose(x.answer, exact))
    .sort((x, y) => x.cost - y.cost)[0];
  const way = near > a && divisor > b ? "both up" : near < a && divisor < b ? "both down" : "";
  const isDoubled = divisor % 10 === 5 && digitsOf(answer) > 1;
  return [
    [
      ...(near === a && divisor === b ? [] : [step(
        divisor === b
          ? `${a} is close to ${near}, and ${b} goes into that evenly.`
          : `Round ${way ? `${way}, ` : ""}to numbers that divide easily.`,
        `${a} \\div ${b} ≈ ${near} \\div ${divisor}`,
      )]),
      ...(isDoubled
        ? [step(
          "Double both numbers. The answer stays the same.",
          `${near} \\div ${divisor} = ${near * 2} \\div ${divisor * 2}`,
        )]
        : []),
      step(
        "Divide.",
        isDoubled
          ? `${near * 2} \\div ${divisor * 2} = ${answer}`
          : `${near} \\div ${divisor} = ${answer}`,
      ),
    ],
    answer,
  ];
};

/** Between which two powers a number is, and about how far from the first to the second. */
const betweenPowers = (n: number, exponent: 2 | 3) => {
  const low = Math.floor(n ** (1 / exponent) + 1e-9);
  const [below, above] = [low ** exponent, (low + 1) ** exponent];
  const part = Math.round((n - below) / (above - below) * 10);
  return { low, below, above, part };
};

/** The root of a number from 1500 to 10000, or the cube root of one from 27000 to a million. */
const estimateBetween = (n: number, exponent: 2 | 3): [Step[], number] => {
  const isCube = exponent === 3;
  const unit = 10 ** exponent;
  const name = isCube ? "cube root" : "root";
  const short = Math.round(n / unit);
  const { low, below, above, part } = betweenPowers(short, exponent);
  const near = low * 10 + part;
  const root = part === 10 ? `${low + 1}` : part ? `${low}.${part}` : `${low}`;
  return [
    [
      step(
        `Split off a ${unit}, because its ${name} is 10.`,
        `${n} ≈ ${short} \\times ${unit}`,
      ),
      step(
        `Find the ${isCube ? "cubes" : "squares"} around ${short}.`,
        `${low}^${exponent} = ${below}`,
        `${low + 1}^${exponent} = ${above}`,
      ),
      ...(part % 10
        ? [step(
          `See how far ${short} is on the way from ${below} to ${above}.`,
          `${short} - ${below} = ${short - below}`,
          `${above} - ${below} = ${above - below}`,
          `${short - below} \\div ${above - below} ≈ .${part}`,
        )]
        : []),
      step(
        `So the ${name} of ${short} is about ${root}. Multiply by 10.`,
        `${root} \\times 10 = ${near}`,
      ),
    ],
    near,
  ];
};

const estimateRoot = (n: number): [Step[], number] => {
  if (n < 10_000) return estimateBetween(n, 2);
  const exact = Math.sqrt(n);
  // Roots leave no work after them, so a closer one costs nothing.
  const isNear = (root: number) => Math.abs(root - exact) <= exact * 0.025;
  const round = roundTo(exact, 100);
  if (isNear(round)) {
    return [
      [
        step("Find an easy square close to the number.", `${round}^2 = ${round * round} ≈ ${n}`),
        step("Take its root.", `\\sqrt{${round * round}} = ${round}`),
      ],
      round,
    ];
  }
  if (exact > 1000) {
    const [below, above] = [Math.floor(exact / 100) * 100, Math.ceil(exact / 100) * 100];
    return [
      [
        step(
          "Find the squares around the number.",
          `${below}^2 = ${below * below}`,
          `${above}^2 = ${above * above}`,
        ),
        step(
          `${n} is about in the middle, so take the number between ${below} and ${above}.`,
          `\\sqrt{${n}} ≈ ${below + 50}`,
        ),
      ],
      below + 50,
    ];
  }
  // The squares up to 25, and those of 35, 45 and so on, are easy too.
  const five = roundTo(exact / 10, 5);
  const root = exact > 255 && isNear(five * 10) ? five : Math.round(exact / 10);
  const short = Math.round(n / 100);
  return [
    [
      step("Split off a 100, because its root is easy.", `${n} ≈ ${short} \\times 100`),
      step(`Find an easy square close to ${short}.`, `${root}^2 = ${root * root}`),
      step(
        `So the root of ${short} is about ${root}. The root of 100 is 10, so multiply by 10.`,
        `${root} \\times 10 = ${root * 10}`,
      ),
    ],
    root * 10,
  ];
};

const estimateSum = (first: number, rest: ["+" | "-", number][]): [Step[], number] => {
  const rounded = (unit: number) => {
    const near = rest.map(([sign, n]) => [sign, roundTo(n, unit)] as const);
    const start = roundTo(first, unit);
    return {
      unit,
      text: [start, ...near.map(([sign, n]) => `${sign} ${n}`)].join(" "),
      total: near.reduce((sum, [sign, n]) => sign === "+" ? sum + n : sum - n, start),
    };
  };
  const exact = rounded(1).total;
  const hundreds = rounded(100);
  // Small numbers need tens.
  const { unit, text, total } = isClose(hundreds.total, exact) ? hundreds : rounded(10);
  const small = [first, ...rest.map(([, n]) => n)].filter((n) => !roundTo(n, unit));
  const note = !small.length
    ? ""
    : ` ${list(small)} ${small.length > 1 ? "are so small that they round" : "is so small that it rounds"} to 0.`;
  return [
    [
      step(`Round each number to the nearest ${unit === 100 ? "hundred" : "ten"}.${note}`, `${rounded(1).text} ≈ ${text}`),
      step(rest.some(([sign]) => sign === "-") ? "Add and subtract." : "Add.", `${text} = ${total}`),
    ],
    total,
  ];
};

/** √435 × √560: the average is only a little more. */
const estimateTwoRoots = (a: number, b: number): [Step[], number] => {
  const average = (a + b) / 2;
  const near = Number.isInteger(average) ? average : roundTo(average, 10);
  return [
    [
      step(
        "If both numbers were the same, the answer would be that number. They are close together, so take their average.",
        `\\frac{${a} + ${b}}{2} = ${average}`,
      ),
      ...(average === near ? [] : [step("Round it.", `${average} ≈ ${near}`)]),
    ],
    near,
  ];
};

/** The cube root of a number times its square root. */
const estimateRootTimesCubeRoot = (n: number): [Step[], number] => {
  const exact = Math.cbrt(n) * Math.sqrt(n);
  const around = (root: number) => [-2, -1, 0, 1, 2].map((x) => Math.round(root) + x);
  const costOf = ([x, y]: number[]) =>
    (digitsOf(x) - 1) * (digitsOf(y) - 1) * .02 + moved([Math.cbrt(n), Math.sqrt(n)], [x, y]);
  const [cubeRoot, root] =
    around(Math.cbrt(n)).flatMap((x) => around(Math.sqrt(n)).map((y) => [x, y]))
      .filter(([x, y]) =>
        isClose(x * y, exact) && Math.abs(x / Math.cbrt(n) - 1) < .06 &&
        Math.abs(y / Math.sqrt(n) - 1) < .06
      )
      .sort((x, y) => costOf(x) - costOf(y))[0];
  const total = cubeRoot * root;
  return [
    [
      step(`Find a cube close to ${n}.`, `${cubeRoot}^3 = ${cubeRoot ** 3}`),
      step(`Find a square close to ${n}.`, `${root}^2 = ${root ** 2}`),
      step(
        `So the roots are about ${cubeRoot} and ${root}. Multiply them.`,
        `${cubeRoot} \\times ${root} = ${total}`,
      ),
    ],
    total,
  ];
};

/** The same steps, with some words before the first one. */
const after = (words: string, [first, ...others]: Step[]) => [
  { ...first, do: `${words} ${first.do}` },
  ...others,
];

/** π × 576 is about 3 × 600. */
const estimateWithPi = (n: number, exact: number): [Step[], number] => {
  const choices = [1, 2].map((digits) => shorten(exact / 3, digits));
  const near = choices.find((x) => Math.abs(3 * x / exact - 1) < 0.02) ?? choices[1];
  return [
    [
      step(
        near > n
          ? `3 is about 5% less than π, so round ${n} up by about 5%.`
          : `π is about 3. That is a little too small, but ${n} was rounded up already.`,
        `\\pi \\times ${n} ≈ 3 \\times ${near}`,
      ),
      step("Multiply.", `3 \\times ${near} = ${3 * near}`),
    ],
    3 * near,
  ];
};

/** √3 × 909 is about 900 and three quarters of it. */
const estimateWithRootOf3 = (n: number, exact: number): [Step[], number] => {
  const isNear = (x: number) => Math.abs(x * 1.75 / exact - 1) < 0.03;
  const choices = [...(n % 100 ? [] : [4]), 400, 200, 100, 40, 20, 4]
    .map((unit) => roundTo(n, unit));
  const near = choices.find(isNear) ?? choices.find((x) => isClose(x * 1.75, exact))!;
  return [
    [
      step(
        `√3 is about 1.73, almost 1 and three quarters. Find three quarters${
          near === n ? "" : " of a round number"
        }.`,
        ...(near === n ? [] : [`${n} ≈ ${near}`]),
        `${near} \\div 4 \\times 3 = ${near / 4 * 3}`,
      ),
      step(`Add that to ${near}.`, `${near} + ${near / 4 * 3} = ${near * 1.75}`),
    ],
    near * 1.75,
  ];
};

/** 1681 for 41, but 6400 for 79. Next to a 3 for π, the radius must not get smaller. */
const nearSquare = (n: number, isForPi = false) => {
  const round = roundTo(n, 10);
  const near = n <= 50 || n % 5 === 0 || isForPi && round < n ? n : round;
  return {
    square: near * near,
    line: near === n ? `${n}^2 = ${n * n}` : `${n}^2 ≈ ${near}^2 = ${near * near}`,
  };
};

/** 23π is about 72. */
const timesPi = (times: number) => {
  const near = Math.round(times * Math.PI);
  const small = Math.round(times * 1.4) / 10;
  const total = (times * 30 + small * 10) / 10;
  return times % 7
    ? step(
      `π is about 3.14, so multiply ${times} by 3 and by .14, and add.`,
      `${times} \\times 3 = ${times * 3}`,
      `${times} \\times .14 ≈ ${small}`,
      `${times * 3} + ${small} ${total === near ? "=" : `= ${total} ≈`} ${near}`,
    )
    : step(
      `π is about 22/7, and 7 goes into ${times}.`,
      `${times} \\times ${frac(22, 7)} = ${near}`,
    );
};

const POWERS_OF_E: Record<number, [near: number, words: string]> = {
  2: [7.4, "The number e is about 2.7, and its square is about 7.4."],
  3: [20, "The number e is about 2.7, and its cube is about 20."],
  4: [55, "The number e is about 2.7, and its square is about 7.4. Square that again."],
};

/** π³ is about 31, and π² is almost 10. */
const PI_POWERS: Record<number, [factors: string, work: string[], near: number]> = {
  2: ["\\pi^2 ≈ 9.9", [], 9.9],
  3: ["\\pi^3 ≈ 31", [], 31],
  4: ["\\pi^4 = \\pi^2 \\times \\pi^2 ≈ 9.9 \\times 9.9", ["9.9 \\times 9.9 ≈ 98"], 98],
  5: ["\\pi^5 = \\pi^3 \\times \\pi^2 ≈ 31 \\times 9.9", ["31 \\times 9.9 ≈ 307"], 307],
  6: ["\\pi^6 = \\pi^3 \\times \\pi^3 ≈ 31 \\times 31", ["31 \\times 31 = 961"], 961],
  7: ["\\pi^7 = \\pi^6 \\times \\pi ≈ 31 \\times 31 \\times 3.14", [
    "31 \\times 31 = 961 ≈ 960",
    "960 \\times 3.14 ≈ 3000",
  ], 3000],
  8: ["\\pi^8 = \\pi^6 \\times \\pi^2 ≈ 31 \\times 31 \\times 9.9", [
    "31 \\times 31 = 961 ≈ 960",
    "960 \\times 9.9 ≈ 9500",
  ], 9500],
  9: ["\\pi^9 = \\pi^6 \\times \\pi^3 ≈ 31 \\times 31 \\times 31", [
    "31 \\times 31 = 961 ≈ 960",
    "960 \\times 31 = 29760",
  ], 29760],
};

const estimatePowerOfPi = (exponents: number[]): [Step[], number] => {
  const first = "π³ is about 31, and π² is almost 10, about 9.9.";
  const total = exponents.reduce((sum, x) => sum + PI_POWERS[x][2], 0);
  if (exponents.length === 1) {
    const [factors, work] = PI_POWERS[exponents[0]];
    return [
      [step(`${first} Split the power into those.`, factors), step("Multiply.", ...work)],
      total,
    ];
  }
  return [
    [
      ...exponents.map((x, i) => {
        const [factors, work] = PI_POWERS[x];
        return step(
          i
            ? work.length ? "Do the same with the other power." : "The other power is one of those."
            : `${first} Split the power into those.`,
          factors,
          ...work,
        );
      }),
      step("Add them.", `${exponents.map((x) => PI_POWERS[x][2]).join(" + ")} = ${total}`),
    ],
    total,
  ];
};

/** What the percents that are easy to take do with a number. */
const EASY_PERCENTS = [10, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90];
const estimatePercent = (percent: number, n: number): [Step[], number] => {
  const exact = percent * n / 100;
  const choices = EASY_PERCENTS.flatMap((p) =>
    [shorten(n, 1), shorten(n, 2), shorten(exact / p * 100, 1), shorten(exact / p * 100, 2)]
      .filter((x) => p % 10 ? x % 4 === 0 : x % 10 === 0)
      .map((x) => {
        const effort = p === 50 || p === 10 ? 0 : p === 25 || p === 20 ? 0.5 : 1;
        return {
          p,
          x,
          near: p * x / 100,
          cost: effort + 2 * digitsOf(x) + 10 * moved([percent, n], [p, x]) +
            40 * Math.abs(p * x / 100 / exact - 1),
        };
      })
  ).filter(({ near }) => isClose(near, exact));
  const { p, x, near } = choices.sort((a, b) => a.cost - b.cost)[0];
  // 16% of 3488 is hard to find as 20% of 2800, so take 1% first.
  const one = Math.round(n / 100);
  if (Math.abs(x - n) > n * 0.15 && isClose(percent * one, exact)) {
    return [
      [
        step("Find 1%: divide by 100, and round.", `${n} \\div 100 ≈ ${one}`),
        step(`Multiply by ${percent}.`, `${one} \\times ${percent} = ${one * percent}`),
      ],
      one * percent,
    ];
  }
  const isMixed = (p > percent) !== (x > n) && p !== percent && Math.abs(x - n) > n * 0.02;
  const of = (part: number, whole: number) => `${part}\\%\\text{ of }${whole}`;
  const round = step(
    isMixed ? "Round one up and one down, to keep the answer close." : "Round to easy numbers.",
    `${of(percent, n)} ≈ ${of(p, x)}`,
  );
  const easy = p === 50
    ? step("50% is half.", `${x} \\div 2 = ${near}`)
    : p === 25
    ? step("25% is a quarter, so divide by 4.", `${x} \\div 4 = ${near}`)
    : p === 75
    ? step(
      "75% is three quarters. Divide by 4, then multiply by 3.",
      `${x} \\div 4 = ${x / 4}`,
      `${x / 4} \\times 3 = ${near}`,
    )
    : p === 10
    ? step("10% is a tenth, so divide by 10.", `${x} \\div 10 = ${near}`)
    : step(
      p === 20 ? "Find 10%, then double it." : `Find 10%, then multiply by ${p / 10}.`,
      `${x} \\div 10 = ${x / 10}`,
      `${x / 10} \\times ${p / 10} = ${near}`,
    );
  return [[round, easy], near];
};

/** 14.2857 × 630 is about 630 ÷ 7 × 100, and 428571 × 63 is about 63 ÷ 7 × 3 × 1000000. */
const estimatePart = (text: string, n: number): [Step[], number] | null => {
  const { top, bottom, whole } = PARTS[text];
  const round = roundTo(n, 10 * bottom);
  const near = n % bottom === 0
    ? n
    : Math.abs(round - n) <= n * 0.02
    ? round
    : roundTo(n, bottom);
  const each = near / bottom;
  const total = each * top * whole;
  if (!isClose(total, +text * n)) return null;
  const isExact = whole * top / bottom === +text;
  const part = top === 1 ? `${whole} ÷ ${bottom}` : `${top}/${bottom} of ${whole}`;
  return [
    [
      step(
        `${text} is ${isExact ? "" : "almost exactly "}${part}, so divide by ${bottom}.` +
          (near === n ? "" : ` Take a number close by that ${bottom} goes into.`),
        ...(near === n ? [] : [`${n} ≈ ${near}`]),
        `${near} \\div ${bottom} = ${each}`,
      ),
      ...(top === 1 ? [] : [step(`Multiply by ${top}.`, `${each} \\times ${top} = ${each * top}`)]),
      step(`Multiply by ${whole}.`, `${each * top} \\times ${whole} = ${total}`),
    ],
    total,
  ];
};

/** One line instead of two steps, where there is more to do. */
const inOneLine = (a: number, b: number, exact = a * b) => {
  const [x, y] = roundTwo([a, b], exact);
  const isSame = x === a && y === b;
  return {
    near: x * y,
    line: `${a} \\times ${b} ${isSame ? "" : `≈ ${x} \\times ${y} `}= ${x * y}`,
  };
};

const estimateAmount = (n: number, small: string, large: string): [Step[], number] | null => {
  const amount = AMOUNTS.find((x) => x.small === small && x.large === large);
  if (!amount) return null;
  const { steps: [first, second], fact } = amount;
  if (!second) {
    const [steps, near] = estimateTwo([n, first]);
    return [after(fact, steps), near];
  }
  const each = first * second;
  const near = each < 4000 ? each : shorten(each, 2);
  const start = step(
    `${fact} Multiply those first.`,
    `${first} \\times ${second} = ${each}${near === each ? "" : ` ≈ ${near}`}`,
  );
  if (n < 10) return [[start, step(`Multiply by ${n}.`, `${n} \\times ${near} = ${n * near}`)], n * near];
  const [steps, total] = estimateTwo([n, near], n * each);
  return [[start, ...steps], total];
};

/** The volume from the radius, which has an easy cube. */
const estimateSphere = (r: number): [Step[], number] => {
  const near = r % 5 ? roundTo(r, 10) : r;
  const cube = near ** 3;
  const exact = 4 / 3 * Math.PI * r ** 3;
  // 4.2 × 350000 is easy: 4 times it, and .2 times it.
  const unit = 10 ** String(cube).length / 20;
  const short = [unit, unit / 5].map((x) => roundTo(cube, x)).find((x) =>
    Math.abs(x * 4.2 / exact - 1) < 0.035
  ) ?? cube;
  const total = Math.round(short * 4.2);
  return [
    [
      step(
        "The volume is 4/3 × π × radius × radius × radius. Find the radius part first.",
        near === r ? `${r}^3 = ${cube}` : `${r}^3 ≈ ${near}^3 = ${cube}`,
        ...(short === cube ? [] : [`${cube} ≈ ${short}`]),
      ),
      step(
        "4/3 × π is about 4.2, so multiply by 4 and by .2, and add.",
        `4 \\times ${short} = ${short * 4}`,
        `.2 \\times ${short} = ${short / 5}`,
        `${short * 4} + ${short / 5} = ${total}`,
      ),
    ],
    total,
  ];
};

const estimateHeight = (side: number): [Step[], number] => {
  const near = [80, 40, 8].map((unit) => roundTo(side, unit)).find((x) =>
    Math.abs(x - side) <= side * 0.02
  ) ?? roundTo(side, 8);
  return [
    [
      step(
        "The height is √3 ÷ 2 times the side, and that is about .87. That is almost 7/8, so an eighth of the side is missing.",
        `1 - ${frac(1, 8)} = ${frac(7, 8)} ≈ .87`,
      ),
      step(
        `Take an eighth of the side${near === side ? "" : ", rounded so that 8 goes into it"}.`,
        ...(near === side ? [] : [`${side} ≈ ${near}`]),
        `${near} \\div 8 = ${near / 8}`,
      ),
      step("Take it away.", `${near} - ${near / 8} = ${near * 7 / 8}`),
    ],
    near * 7 / 8,
  ];
};

const estimateSumOfSquares = (n: number): [Step[], number] => {
  const exact = n * (n + 1) * (2 * n + 1) / 6;
  const first = n * (n + 1) / 6;
  const near = Math.round(first);
  const [steps, total] = estimateTwo([near, 2 * n + 1], exact, [`${near}`, `${2 * n + 1}`]);
  return [
    [
      step(
        "The sum is n × (n + 1) × (2n + 1) ÷ 6, where n is the last number.",
        `\\frac{${n} \\times ${n + 1} \\times ${2 * n + 1}}{6}`,
      ),
      step(
        `Divide ${n} × ${n + 1} by 6 first.`,
        `${n * (n + 1)} \\div 6 ${near === first ? "=" : "≈"} ${near}`,
      ),
      ...steps,
    ],
    total,
  ];
};

/** The questions with words, and how to work out each one. Their numbers stand in $…$. */
const estimateNearPercent = (percent: string, n: number): [Step[], number] | null => {
  const [words, top, bottom] = NEAR_PERCENTS[percent] ?? [];
  if (!words) return null;
  // A round number that the division leaves whole.
  const near = [1, 2, 3, 4, 5]
    .map((digits) => roundTo(n, bottom * 10 ** Math.max(0, String(n).length - digits)))
    .find((x) => isClose(x * top / bottom, +percent * n / 100))!;
  const part = near / bottom;
  return [[
    step(
      `${percent}% is almost ${words}. ${near === n ? "Divide" : "Round, and divide"} by ${bottom}.`,
      `${n} \\div ${bottom} ${near === n ? "" : `≈ ${near} \\div ${bottom} `}= ${part}`,
    ),
    ...(top > 1 ? [step(`Multiply by ${top}.`, `${part} \\times ${top} = ${part * top}`)] : []),
  ], part * top];
};

const IN_WORDS: [RegExp, (...numbers: string[]) => [Step[], number] | null][] = [
  [
    /^What is \$(\d+\.\d+)\\%\$ of \$(\d+)\$\?$/,
    (p, n) => estimateNearPercent(p, +n),
  ],
  [
    /^What is \$(\d+)\\%\$ of \$(\d+)\$\?$/,
    (p, n) => estimatePercent(+p, +n),
  ],
  [/^What is the cube root of \$(\d+)\$\?$/, (n) => estimateBetween(+n, 3)],
  [
    /^What is the cube root of \$(\d+)\$ times the square root of \$\1\$\?$/,
    (n) => estimateRootTimesCubeRoot(+n),
  ],
  [
    /^About how many (.+) are in \$(\d+)\$ (.+)\?$/,
    (small, n, large) => estimateAmount(+n, small, large),
  ],
  [
    /earns \$([\d.]+)\$ dollars an hour.* in \$(\d+)\$ hours\?$/,
    (pay, hours) => estimateTwo([+pay, +hours], +pay * +hours, [pay, hours]),
  ],
  [
    /^(?:A|One) [a-z ]+ \$([\d.]+)\$ [a-z ]+\. About how many [a-z ]+ \$(\d+)\$ [a-z ]+\?$/,
    (each, n) => estimateTwo([+each, +n]),
  ],
  [
    /^What is the area of a circle with a radius of \$(\d+)\$\?$/,
    (r) => {
      const { square, line } = nearSquare(+r, true);
      const [steps, near] = estimateWithPi(square, Math.PI * +r * +r);
      return [[step("The area is π × radius × radius.", line), ...steps], near];
    },
  ],
  [
    /^What is the circumference of a circle with a diameter of \$(\d+)\$\?$/,
    (d) => {
      const [steps, near] = estimateWithPi(+d, Math.PI * +d);
      return [after("The circumference is π × diameter.", steps), near];
    },
  ],
  [
    /^What is the surface area of a sphere with a radius of \$(\d+)\$\?$/,
    (r) => {
      const exact = 4 * Math.PI * +r * +r;
      const rounded = nearSquare(+r);
      const { square, line } = isClose(rounded.square * 12.5, exact)
        ? rounded
        : { square: +r * +r, line: `${r}^2 = ${+r * +r}` };
      const near = [...[1, 2].map((digits) => shorten(square, digits)), roundTo(square, 40), roundTo(square, 8)]
        .find((x) => x % 4 === 0 && isClose(x * 12.5, exact))!;
      return [[
        step("The surface area is 4 × π × radius × radius. Square the radius first.", line),
        step(
          `4 × π is about 12.5, and that is 100 ÷ 8. So divide by 8${near === square ? "" : ", after rounding"}.`,
          ...(near === square ? [] : [`${square} ≈ ${near}`]),
          `${near} \\div 8 = ${near / 8}`,
        ),
        step("Multiply by 100.", `${near / 8} \\times 100 = ${near * 12.5}`),
      ], near * 12.5];
    },
  ],
  [/^What is the volume of a sphere with a radius of \$(\d+)\$\?$/, (r) => estimateSphere(+r)],
  [
    /^What is the volume of a box that is \$(\d+)\$ inches long, \$(\d+)\$ inches wide and \$(\d+)\$ inches high\?$/,
    (...edges) => {
      const [steps, near] = estimateThree(edges.map(Number));
      const [first, ...others] = steps;
      return [
        [{ ...first, do: `The volume is length × width × height. ${first.do}` }, ...others],
        near,
      ];
    },
  ],
  [
    /^What is the surface area of a regular tetrahedron with edges of \$(\d+)\$\?$/,
    (edge) => {
      const { square, line } = nearSquare(+edge);
      const [steps, near] = estimateWithRootOf3(square, Math.sqrt(3) * +edge * +edge);
      return [[
        step("It has 4 equilateral triangles. Together they are √3 × edge × edge.", line),
        ...steps,
      ], near];
    },
  ],
  [
    /^How long is the inner diagonal of a cube with edges of \$(\d+)\$\?$/,
    (edge) => {
      const [steps, near] = estimateWithRootOf3(+edge, Math.sqrt(3) * +edge);
      return [after("The inner diagonal is √3 × edge.", steps), near];
    },
  ],
  [
    /^What is the height of an equilateral triangle with sides of \$(\d+)\$\?$/,
    (side) => estimateHeight(+side),
  ],
  [
    /^What is the area of a square with a diagonal of \$(\d+)\$\?$/,
    (d) => {
      const [steps, near] = estimateTwo([+d, +d]);
      return [[
        ...after("The area is half of diagonal × diagonal.", steps),
        step("Take half.", `${near} \\div 2 = ${near / 2}`),
      ], near / 2];
    },
  ],
];

const formulaOf = (question: string) => /^\$([^$]+)\$$/.exec(question)?.[1];

const MIXED = String.raw`(\d+)\\frac\{(\d+)\}\{(\d+)\}`;

/** The formulas that not only join whole numbers. */
const estimateFormula = (formula: string): [Step[], number] | null => {
  const match = (pattern: string) => new RegExp(`^${pattern}$`).exec(formula)?.slice(1);
  const parts = match(String.raw`([\d.]+) \\times ([\d.]+)`);
  if (parts) {
    const at = parts.findIndex((x) => x in PARTS);
    const byPart = at < 0 ? null : estimatePart(parts[at], +parts[1 - at]);
    if (byPart) return byPart;
    if (parts.some((x) => x.includes("."))) return estimateTwo(parts.map(Number));
  }
  const byDecimal = match(String.raw`(\d+) \\div (\d+\.\d)`);
  if (byDecimal) return estimateQuotient(+byDecimal[0], +byDecimal[1]);
  for (
    const [pattern, isFirst] of [[`${MIXED} \\\\times (\\d+)`, true], [
      `(\\d+) \\\\times ${MIXED}`,
      false,
    ]] as const
  ) {
    const numbers = match(pattern)?.map(Number);
    if (!numbers) continue;
    const [whole, top, bottom] = isFirst ? numbers : numbers.slice(1);
    const n = isFirst ? numbers[3] : numbers[0];
    const mixed = `${whole}${frac(top, bottom)}`;
    const factors = [whole + top / bottom, n];
    const texts = [mixed, `${n}`];
    if (!isFirst) [factors, texts].forEach((x) => x.reverse());
    return estimateTwo(factors, factors[0] * factors[1], texts);
  }
  const both = match(String.raw`\\sqrt\[3\]\{(\d+)\} \\times \\sqrt\{\1\}`);
  if (both) return estimateRootTimesCubeRoot(+both[0]);
  const roots = match(String.raw`\\sqrt\{(\d+)\} \\times \\sqrt\{(\d+)\}`)?.map(Number);
  if (roots) return estimateTwoRoots(roots[0], roots[1]);
  const timesRoot = match(String.raw`(\d+) \\times \\sqrt\{(\d+)\}`)?.map(
    Number,
  );
  if (timesRoot) {
    const [n, square] = timesRoot;
    const root = Math.sqrt(square);
    const near = roundTo(n, 100);
    return [[
      step("The root is a whole number.", `\\sqrt{${square}} = ${root}`),
      step(
        "Round the other number, and multiply.",
        `${n} \\times ${root} ≈ ${near} \\times ${root} = ${near * root}`,
      ),
    ], near * root];
  }
  const cubeBySquare = match(String.raw`(\d+)\^3 \\div (\d+)\^2`)?.map(Number);
  if (cubeBySquare) {
    const [n, other] = cubeBySquare;
    if (n % other === 0) {
      const times = n / other;
      const [steps, near] = estimateTwo([times * times, n]);
      return [[
        step(
          `${n} is ${times} times ${other}, so dividing by ${other} twice leaves ${times} twice.`,
          `${n}^3 \\div ${other}^2 = ${times}^2 \\times ${n}`,
        ),
        ...steps,
      ], near];
    }
    return [[
      step(
        `${n} and ${other} are almost the same, so two of the three factors almost cancel.`,
        `${n}^3 \\div ${other}^2 ≈ ${n}^3 \\div ${n}^2 = ${n}`,
      ),
    ], n];
  }
  const fourth = match(String.raw`(\d+)\^4`)?.map(Number);
  if (fourth) {
    const [n] = fourth;
    const [steps, near] = estimateTwo([n * n, n * n]);
    return [[
      step("A fourth power is a square that is squared again.", `${n}^2 = ${n * n}`),
      ...steps,
    ], near];
  }
  const squares = match(String.raw`1\^2 \+ 2\^2 \+ 3\^2 \+ \\dots \+ (\d+)\^2`);
  if (squares) return estimateSumOfSquares(+squares[0]);
  const pi = match(String.raw`(\d+)\\pi \\times (\d+)`)?.map(Number);
  if (pi) {
    const [times, n] = pi;
    const near = Math.round(times * Math.PI);
    const [steps, total] = estimateTwo([near, n], times * Math.PI * n, [`${near}`, `${n}`]);
    return [[timesPi(times), ...steps], total];
  }
  const powers = match(String.raw`\\pi\^(\d)(?: \+ \\pi\^(\d))?`)?.filter(Boolean).map(Number);
  if (powers) return estimatePowerOfPi(powers);
  const [first, exponent] = match(String.raw`(\d+|\\pi\^\d) \\times e\^(\d)`) ?? [];
  if (first) {
    const [near, words] = POWERS_OF_E[+exponent];
    const power = /\^(\d)/.exec(first)?.[1];
    const times = power ? PI_POWERS[+power][2] : +first;
    const exact = (power ? Math.PI ** +power : times) * Math.E ** +exponent;
    // 7.4 is short enough to multiply by.
    const round = [10, 5, 1].map((unit) => roundTo(times, unit)).find((x) => isClose(x * near, exact))!;
    const product = Math.round(round * near);
    const [steps, total] = power || exponent !== "2"
      ? estimateTwo([times, near], exact, [`${times}`, `${near}`])
      : [[step(
        round === times ? "Multiply." : `Round ${times}, and multiply.`,
        ...(round === times ? [] : [`${times} \\times 7.4 ≈ ${round} \\times 7.4`]),
        `${round} \\times 7.4 ${product === round * near ? "=" : "≈"} ${product}`,
      )], product] as [Step[], number];
    return [
      [
        step(
          words,
          exponent === "4" ? `7.4 \\times 7.4 ≈ ${near}` : `e^${exponent} ≈ ${near}`,
        ),
        ...(power
          ? [
            step(
              power === "2" ? "π² is almost 10, about 9.9." : "π³ is about 31.",
              PI_POWERS[+power][0],
            ),
          ]
          : []),
        ...steps,
      ],
      total,
    ];
  }
  const [a, b, c, d] = match(String.raw`(\d+) \\times (\d+) \+ (\d+) \\times (\d+)`)?.map(Number) ??
    [];
  if (a) {
    const same = [a, b].find((x) => x === c || x === d);
    if (same) {
      const others = [a === same ? b : a, c === same ? d : c];
      const total = others[0] + others[1];
      const [steps, near] = estimateTwo([total, same]);
      return [[
        step(
          `Both products have the ${same}, so add the other numbers first.`,
          `${others.join(" + ")} = ${total}`,
        ),
        ...steps,
      ], near];
    }
    const [first, second] = [inOneLine(a, b), inOneLine(c, d)];
    return [[
      step("Round to easy numbers, and multiply.", first.line, second.line),
      step("Add them.", `${first.near} + ${second.near} = ${first.near + second.near}`),
    ], first.near + second.near];
  }
  const [x, y, z] = match(String.raw`(\d+) \\times (\d+) \\div (\d+)`)?.map(Number) ?? [];
  if (!x) return null;
  const times = Math.round(y / z);
  const { near, line } = inOneLine(x, times, x * y / z);
  return [[
    step(
      `Look at ${y} ÷ ${z} first, because it is almost a whole number.`,
      `${y} \\div ${z} ≈ ${times}`,
    ),
    step("Multiply.", line),
  ], near];
};

const estimate = (text: string): [Step[], number] | null => {
  const question = formulaOf(text);
  if (question === undefined) {
    for (const [pattern, solve] of IN_WORDS) {
      const numbers = pattern.exec(text)?.slice(1);
      if (numbers) return solve(...numbers);
    }
    return null;
  }
  const other = estimateFormula(question);
  if (other) return other;
  const [, power, exponent] = /^(\d+)\^([23])$/.exec(question) ?? [];
  if (power) return estimateProduct(Array(+exponent).fill(+power));
  const [, square] = /^\\sqrt\{(\d+)\}$/.exec(question) ?? [];
  if (square) return estimateRoot(+square);
  const [, a, b] = /^(\d+) \\div (\d+)$/.exec(question) ?? [];
  if (a) return estimateQuotient(+a, +b);
  if (/^\d+( \\times \d+)+$/.test(question)) {
    return estimateProduct(question.split(" \\times ").map(Number));
  }
  const [, x, y, z] = /^(\d+) \\times (\d+) \+ (\d+)$/.exec(question) ?? [];
  if (x) {
    const [steps, product] = estimateProduct([+x, +y]);
    // Next to a small product, a hundred can be too rough.
    const isRough = !isGoodEstimate(product + roundTo(+z, 100), +x * +y + +z);
    const near = roundTo(+z, isRough ? 10 : 100);
    const total = product + near;
    return [[
      ...steps,
      step(
        `Add ${z}, rounded to the nearest ${isRough ? "ten" : "hundred"}.`,
        `${product} + ${near} = ${total}`,
      ),
    ], total];
  }
  if (!/^\d+( [+-] \d+)+$/.test(question)) return null;
  const [first, ...rest] = question.split(/ (?=[+-])/);
  return estimateSum(+first, rest.map((n) => [n[0] as "+" | "-", Number(n.slice(2))]));
};

const isCarried = (x: number, sign: string, y: number) =>
  Array.from(String(Math.max(x, y)), (_, place) => 10 ** place).some((unit) => {
    const [a, b] = [x, y].map((n) => Math.floor(n / unit) % 10);
    return sign === "-" ? b > a : a + b > 9;
  });

/** Warm-ups with a shortcut, such as 34 × 25, 735 ÷ 15, 60 ÷ 2.5, or 57 + 98, which is 57 + 100 - 2. */
const hasShortcut = (formula: string) => {
  const alike = /^\\frac\{(\d+)\}\{(\d+)\} ([+-]) \\frac\{(\d+)\}\{\2\}$/.exec(formula);
  if (alike) {
    // 2/7 + 3/7 needs none.
    const [first, bottom, second] = [alike[1], alike[2], alike[4]].map(Number);
    const top = alike[3] === "+" ? first + second : first - second;
    return top > bottom || commonDivisor(top, bottom) > 1;
  }
  // 60 ÷ 2.5
  if (/^\d+ \\div \d+\.5$/.test(formula)) return true;
  const chain = readChain(formula);
  if (chain && isTakenTogether(chain[1])) return true;
  const [, a, sign, b] = /^(\d+) (\+|-|\\times|\\div) (\d+)$/.exec(formula) ?? [];
  if (!a) return false;
  const [x, y] = [+a, +b];
  if (sign === "\\div") {
    return x % y === 0 && x / y > 10 && partsOf(x / y).length > 1 &&
      [5, 15, 25, 35, 45].includes(y);
  }
  if (sign === "\\times") {
    return [[x, y], [y, x]].some(([n, other]) =>
      n === 5 && other > 10 && (other % 10 || other > 100 && other % 100) ||
      n === 25 && (other > 10 || other === 8) ||
      n === 50 && other % 2 === 0
    );
  }
  if (sign === "-" && y > x) return true;
  // Without carrying or borrowing, as in 79 - 38, the ordinary way is easier.
  if (!isCarried(x, sign, y)) return false;
  return roundAbove(y) !== null && (sign === "+" || roundAbove(y)! <= x) ||
    sign === "+" && roundAbove(x) !== null;
};

/** The steps for an estimate, or `null` if they don't lead close to the exact answer. */
const solveEstimate = (question: string, exact: number): Step[] | null => {
  const [steps, near] = estimate(question) ?? [];
  return steps && isGoodEstimate(near!, exact) ? steps : null;
};

/**
 * The same for a problem of a quiz. Its page teaches rounding, so sums have steps too. `title` is the
 * page's.
 */
export const solveQuizEstimate = (
  { question, answer }: Pick<Solved, "question" | "answer">,
  title?: string,
): Solution[] | null => {
  const [, rounded] = /^\$(\d+)\$$/.exec(answer) ?? [];
  const steps = rounded ? solveEstimate(question, Number(rounded)) : null;
  return steps && [{ ...(title && { name: title }), steps }];
};

/**
 * The steps for a warm-up or an estimate. `null` for another question, and for plain schoolwork,
 * such as 57 + 62, 3/4 × 8/9 or a sum to round. On paper every warm-up is plain.
 */
export const solvePlain = (
  { name, question, exact }: Pick<Question, "name" | "question" | "exact">,
  test: Test = "number sense",
) => {
  const formula = formulaOf(question) ?? "";
  if (name === "warmup") {
    const isShown = test === "choices" || test === "number sense" && hasShortcut(formula);
    return isShown ? solveWarmup(formula) : null;
  }
  if (exact === undefined) return null;
  if (test === "number sense" && /^\d+( [+-] \d+)+$/.test(formula)) return null;
  return solveEstimate(question, exact);
};

/** How to work out any question of a test, or `null` where only the answer helps. */
export const solutionsFor = (
  methods: Map<string, Methods>,
  question: Question,
  test?: Test,
): Solution[] | null => {
  const { written } = question;
  const asked = written ? { ...question, choices: null, answer: written } : question;
  // Only general math has choices beside an answer that is written out.
  const where = test ?? (written ? "general math" : "number sense");
  // Its maker has the solution, also where only tests ask it: then it isn't a part of its trick, or it
  // has no trick at all.
  const own = asked.made && methods.get(asked.made.by);
  if (own?.parts.length) {
    return trySolve({ ...own, title: methods.get(asked.name)?.title }, asked, where);
  }
  const steps = solvePlain(asked, where);
  // The page of an estimate. A warm-up has none.
  const title = methods.get(asked.name)?.title;
  return steps
    ? [{ ...(title && { name: title }), steps }]
    : trySolve(methods.get(asked.name), asked, where);
};
