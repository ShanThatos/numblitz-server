// Works out the questions of a test that belong to no trick: the warm-ups and the estimates.
// The steps look like those of a trick, which `steps.ts` of the function `problems` makes.

import { type Methods, type Solution, type Step, type Test, trySolve } from "../problems/steps.ts";
import type { Question } from "./build.ts";
import { isGoodEstimate } from "./estimate.ts";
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
  if (parts.length === 1) return [step(`What times ${b} is ${a}?`, `${answer} \\times ${b} = ${a}`)];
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
      step(`${b} is ${first} × ${second}, so divide by ${first} first.`, `${a} \\div ${first} = ${a / first}`),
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
    by === 1 ? [] : [`${top === bottom ? `both ${top}s` : `the ${top} and the ${bottom}`} by ${by}`];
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
  if (!last) return [step("Divide.", ...steps), step(`Write the remainder over ${divisor}.`, mixed)];
  return [
    step(`Split ${n} into easy parts.`, `${n} = ${amounts.join(" + ")}`),
    step(`Divide each part by ${divisor}.`, ...steps),
    step(`Add them, and write the remainder over ${divisor}.`, `${parts.join(" + ")} = ${answer}`, mixed),
  ];
};

/** `null` for a kind that isn't known here. */
const solveWarmup = (question: string) => {
  const withFractions = solveFractions(question);
  if (withFractions) return withFractions;
  const [, c, middle, d] = /^(\d*\.\d+) (\+|-|\\times) (\d*\.\d+)$/.exec(question) ?? [];
  if (c) return solveDecimals(c, middle, d);
  const [, a, sign, b] = /^(\d+) (\\times|\\div) (\d+)$/.exec(question) ?? [];
  if (a) return sign === "\\div" ? solveQuotient(+a, +b) : solveProduct(+a, +b);
  if (!/^\d+( [+-] \d+)+$/.test(question)) return null;
  const [first, ...rest] = question.split(/ (?=[+-])/);
  return solveSum(+first, rest.map((x) => [x[0] as "+" | "-", Number(x.slice(2))]));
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

const roundingStep = (factors: number[], near: number[]) => {
  const isMixed = near.some((x, i) => x > factors[i]) && near.some((x, i) => x < factors[i]);
  const words = !isMixed
    ? "Round to easy numbers."
    : factors.length === 2
    ? "Round one up and one down, to keep the answer close."
    : "Round some up and some down, to keep the answer close.";
  const isPower = new Set(factors).size === 1;
  const written = factors.join(" \\times ");
  return step(
    words,
    ...(isPower ? [`${factors[0]}^${factors.length} = ${written}`] : []),
    `${written} ≈ ${near.join(" \\times ")}`,
  );
};

/** 349² is about 350², because 35² is worth knowing, like the squares up to 25². */
const estimateSquare = (n: number): [Step[], number] | null => {
  const near = [100, 50, 10].map((unit) => roundTo(n, unit)).find((x) =>
    (x < 260 || x % 50 === 0) && isClose(x * x, n * n)
  );
  if (!near) return null;
  const zeros = zerosOf(near);
  const root = near / 10 ** zeros;
  const total = near * near;
  return [
    [
      ...(near === n ? [] : [step("Round to a number whose square is easy.", `${n}^2 ≈ ${near}^2`)]),
      step(
        `${near === n ? `Square ${root}` : `The square of ${root} is ${root * root}`}, and write ${zeros * 2} zeros.`,
        ...(near === n ? [`${root}^2 = ${root * root}`] : []),
        `${near}^2 = ${total}`,
      ),
    ],
    total,
  ];
};

const estimateTwo = (factors: number[]): [Step[], number] => {
  const [a, b] = factors;
  const exact = a * b;
  const square = a === b && a !== 25 ? estimateSquare(a) : null;
  if (square) return square;
  if (a === 25 || b === 25) {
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
  // One gets a single digit and zeros. The other makes up for it where that helps.
  const pairs = [[a, b], [b, a]].flatMap(([x, y], i) => {
    const round = shorten(x, 1);
    return [y, shorten(y, 1), shorten(y, 2), shorten(exact / round, 2)]
      .map((other) => i ? [other, round] : [round, other]);
  });
  const costOf = (near: number[]) =>
    2 * Math.max(...near.map(digitsOf)) + 10 * moved(factors, near);
  const near = pairs.filter(([x, y]) => isClose(x * y, exact))
    .sort((x, y) => costOf(x) - costOf(y))[0];
  const total = near[0] * near[1];
  if (!moved(factors, near)) return [solveProduct(a, b), total];
  return [
    [roundingStep(factors, near), step("Multiply.", `${near.join(" \\times ")} = ${total}`)],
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
            cost: hard + 3 * moved(factors, near) + (easy === product ? 0 : 0.5),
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
  const divisors = [...new Set([Math.floor(b / 10) * 10, Math.ceil(b / 10) * 10, b])];
  const choices = divisors.filter(Boolean).flatMap((divisor) =>
    [100, 50, 10].flatMap((unit, effort) => [a / divisor, exact].map((quotient) => {
      const answer = roundTo(quotient, unit);
      const near = answer * divisor;
      // 14000 ÷ 28 is easy, and 16650 ÷ 37 is not.
      const isHard = divisor % 10 === 0 ? 0 : unit === 100 ? 2.5 : 5;
      return { divisor, answer, near, cost: effort + isHard + 10 * moved([a, b], [near, divisor]) };
    }))
  );
  const { divisor, answer, near } = choices.filter((x) => isClose(x.answer, exact))
    .sort((x, y) => x.cost - y.cost)[0];
  const way = near > a && divisor > b ? "both up" : near < a && divisor < b ? "both down" : "";
  return [
    [
      step(
        divisor === b
          ? `${a} is close to ${near}, and ${b} goes into that evenly.`
          : `Round ${way ? `${way}, ` : ""}to numbers that divide easily.`,
        `${a} \\div ${b} ≈ ${near} \\div ${divisor}`,
      ),
      step("Divide.", `${near} \\div ${divisor} = ${answer}`),
    ],
    answer,
  ];
};

const estimateRoot = (n: number): [Step[], number] => {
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
  const near = rest.map(([sign, n]) => [sign, roundTo(n, 100)] as const);
  const start = roundTo(first, 100);
  const total = near.reduce((sum, [sign, n]) => sign === "+" ? sum + n : sum - n, start);
  const text = [start, ...near.map(([sign, n]) => `${sign} ${n}`)].join(" ");
  const small = rest.map(([, n]) => n).filter((n) => !roundTo(n, 100));
  const note = small.length ? ` ${list(small)} is so small that it rounds to 0.` : "";
  return [[step(`Round each number to the nearest hundred.${note}`, `${text} = ${total}`)], total];
};

const estimate = (question: string): [Step[], number] | null => {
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

/** Warm-ups with a shortcut: 34 × 25, 735 ÷ 15, 60 ÷ 2.5, or 57 + 98, which is 57 + 100 - 2. */
const hasShortcut = (formula: string) => {
  const [, a, sign, b] = /^(\d+) (\+|-|\\times|\\div) (\d+(?:\.5)?)$/.exec(formula) ?? [];
  if (!a) return false;
  const [x, y] = [+a, +b];
  if (sign === "\\div") {
    return !Number.isInteger(y) || x % y === 0 && x / y > 10 && [5, 15, 25, 35, 45].includes(y);
  }
  if (sign === "\\times") {
    return [[x, y], [y, x]].some(([n, other]) =>
      n === 5 && other > 10 || n === 25 && (other > 10 || other % 4 === 0) ||
      n === 50 && other % 2 === 0
    );
  }
  return roundAbove(y) !== null && (sign === "+" || roundAbove(y)! <= x) ||
    sign === "+" && roundAbove(x) !== null;
};

/**
 * The steps for a warm-up or an estimate. `null` for another question, and for plain schoolwork,
 * such as 57 + 62, 3/4 × 8/9 or a sum to round. On paper every warm-up is plain.
 */
export const solvePlain = (
  { name, question, exact }: Pick<Question, "name" | "question" | "exact">,
  test: Test = "number sense",
) => {
  const formula = question.replace(/^\$|\$$/g, "");
  if (name === "warmup") {
    const isShown = test === "choices" || test === "number sense" && hasShortcut(formula);
    return isShown ? solveWarmup(formula) : null;
  }
  if (name !== "estimate" || exact === undefined) return null;
  if (test === "number sense" && /^\d+( [+-] \d+)+$/.test(formula)) return null;
  const [steps, near] = estimate(formula) ?? [];
  return steps && isGoodEstimate(near!, exact) ? steps : null;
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
  const steps = solvePlain(asked, where);
  return steps ? [{ steps }] : trySolve(methods.get(asked.name), asked, where);
};
