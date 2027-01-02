import { Num } from "./number.ts";
import type { Step } from "./ways.ts";

const PRICES = {
  timesOne: 0.1,
  timesTwoOrFive: 0.6,
  fact: 1,
  hardFact: 1.4,
  doubleDigit: 0.6,
  addDigit: 0.3,
  carryIntoSum: 0.2,
  carry: 0.9,
  lastCarry: 0.5,
  pairToTen: 0.25,
  movePoint: 0.2,
  guessQuotient: 1,
  copyDigits: 0.5,
  knownFactor: 1.5,
  holdCarry: 0.6,
  seeMidpoint: 0.6,
  largeRoot: 5,
  simplify: 1,
  commonDenominator: 1.5,
  rememberDigit: 0.15,
  spotNumber: 0.3,
  keepPlace: 2,
  nextAction: 0.25,
};

const MEMORIZED_PRODUCTS = new Set([
  "3,37",
  "3,74",
  "27,37",
  "7,143",
  "11,91",
  "7,13",
  "8,125",
  "4,250",
  "9,11",
  "3,333",
  "4,75",
  "13,77",
  "7,286",
  "7,429",
  "7,572",
  "7,715",
]);
const isCountedUp = (few: number, by: number) => few <= 8 && [25, 125].includes(by);
const LAST_MEMORIZED_SQUARE = 25;

export type Shortcut = (question: string, answer: string) => number | null;
const LONG = 3;

type Tree = { value: Num } | { sign: Sign; parts: Tree[] };
type Sign = "+" | "-" | "×" | "÷" | "^" | "√";

const digitsOf = (n: number) => [...String(Math.abs(n))].map(Number);
const withoutZeros = (n: number) => {
  let zeros = 0;
  for (; n && n % 10 === 0; n /= 10) zeros++;
  return { rest: n, zeros };
};
const isPowerOfTen = (n: number) => withoutZeros(Math.abs(n)).rest === 1;
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));

const factPrice = (x: number, y: number) => {
  if (x < 2 || y < 2) return PRICES.timesOne;
  if ([2, 5].includes(x) || [2, 5].includes(y)) return PRICES.timesTwoOrFive;
  return x > 5 && y > 5 && x < 10 && y < 10 ? PRICES.hardFact : PRICES.fact;
};

const isRoundSum = (big: number, small: number) => {
  const { zeros } = withoutZeros(big + small);
  return zeros > 1 && zeros >= digitsOf(big).length - 1 && withoutZeros(small).zeros < zeros;
};

const additionPrice = (a: number, b: number): number => {
  const isMinus = a < 0 !== b < 0;
  const [big, small] = [a, b].map(Math.abs).sort((x, y) => y - x);
  const round = withoutZeros(big);
  if (isMinus && round.rest < 10 && round.zeros && big - small < 10 ** round.zeros) {
    const missing = withoutZeros(small % 10 ** round.zeros).rest;
    return PRICES.pairToTen * digitsOf(missing).length;
  }
  if (!isMinus && isPowerOfTen(big + small)) return PRICES.pairToTen * digitsOf(withoutZeros(small).rest).length;
  if (!isMinus && isRoundSum(big, small)) {
    const ends = withoutZeros(small % 10 ** withoutZeros(big + small).zeros).rest;
    return PRICES.pairToTen * digitsOf(ends).length + PRICES.addDigit;
  }
  const [above, below] = [big, small].map((x) => digitsOf(x).reverse());
  let price = 0;
  let carry = 0;
  above.forEach((digit, i) => {
    const other = below[i] ?? 0;
    if (digit && other) price += PRICES.addDigit + (carry ? PRICES.carryIntoSum : 0);
    const carries = isMinus ? digit - other - carry < 0 : digit + other + carry > 9;
    if (carries && i < above.length - 1) price += below[i + 1] ? PRICES.carry : PRICES.lastCarry;
    carry = carries ? 1 : 0;
  });
  return Math.max(price, 0.1);
};

const columnsPrice = (a: number, b: number) => {
  const [above, below] = [a, b].map((x) => digitsOf(x).reverse());
  let price = above.length > 1 && below.length > 1 ? PRICES.keepPlace : 0;
  let carry = 0;
  for (let column = 0; column < above.length + below.length - 1; column++) {
    let sum = carry;
    let hasTerm = carry > 0;
    above.forEach((digit, i) => {
      const other = below[column - i];
      if (other === undefined) return;
      price += factPrice(digit, other);
      const product = digit * other;
      if (!product) return;
      if (hasTerm) price += additionPrice(sum, product) + PRICES.rememberDigit * digitsOf(sum).length;
      sum += product;
      hasTerm = true;
    });
    carry = Math.floor(sum / 10);
    price += PRICES.nextAction;
  }
  return price;
};

const isCopied = (x: number, by: number) => {
  const [, gap] = /^1(0+)1(?:\1[1])*$/.exec(`${by}`) ?? [];
  return !!gap && `${x}`.length <= gap.length + 1;
};

const timesElevenPrice = (n: number) => {
  const digits = digitsOf(n);
  return digits.slice(1).reduce(
    (price, digit, i) => price + PRICES.addDigit + (digit + digits[i] > 9 ? PRICES.lastCarry : 0),
    PRICES.nextAction,
  );
};

const productPrice = (a: number, b: number): number => {
  const [x, y] = [a, b].map((n) => withoutZeros(Math.abs(n)));
  const [p, q] = [x.rest, y.rest].sort((m, n) => m - n);
  const zeros = x.zeros || y.zeros ? PRICES.movePoint : 0;
  if (p <= 1) return PRICES.movePoint;
  if (isCopied(p, q) || isCopied(q, p)) return zeros + PRICES.copyDigits;
  if (MEMORIZED_PRODUCTS.has(`${p},${q}`) || isCountedUp(p, q)) return zeros + PRICES.fact;
  if (q <= 12) return zeros + factPrice(p, q);
  if (p === 11) return zeros + timesElevenPrice(q);
  if (p === q && p <= LAST_MEMORIZED_SQUARE) return zeros + PRICES.fact;
  if (p === 2) return zeros + Math.min(PRICES.doubleDigit * digitsOf(q).length, additionPrice(q, q));
  return zeros + columnsPrice(p, q);
};

const quotientPrice = (a: number, b: number): number => {
  const [x, y] = [Math.abs(a), Math.abs(b)];
  if (isPowerOfTen(y)) return PRICES.movePoint;
  if (y === 2) return PRICES.addDigit * digitsOf(withoutZeros(x).rest).length;
  if (x <= 144 && y <= 12 && x / y <= 12) {
    return factPrice(y, Math.floor(x / y)) + (x % y ? PRICES.addDigit : 0);
  }
  let price = 0;
  let rest = 0;
  let hasStarted = false;
  for (const digit of digitsOf(x)) {
    const now = rest * 10 + digit;
    const quotient = Math.floor(now / y);
    rest = now % y;
    if (!quotient && !hasStarted) continue;
    hasStarted = true;
    if (!quotient) {
      price += PRICES.timesOne;
      continue;
    }
    price += PRICES.rememberDigit * digitsOf(rest).length;
    price += y <= 12
      ? factPrice(y, quotient) + (rest ? PRICES.addDigit : 0)
      : PRICES.guessQuotient + productPrice(quotient, y) + additionPrice(now, -quotient * y);
  }
  return price;
};

const top = (x: Num) => Number(x.num);
const bottom = (x: Num) => Number(x.den);
const keyOf = (x: Num) => (x.isInteger ? `${x.num}` : `${x.num}/${x.den}`);
const areWhole = (...numbers: Num[]) => numbers.every((x) => x.isInteger);
const placesOf = (x: Num) => {
  for (let places = 0; places < 12; places++) {
    if (x.mul(new Num(10n ** BigInt(places))).isInteger) return places;
  }
  return null;
};
const shifted = (x: Num, places: number) => x.mul(new Num(10n ** BigInt(places)));
const toImproperPrice = (x: Num) =>
  !x.isInteger && Math.abs(top(x)) > bottom(x)
    ? productPrice(Math.floor(Math.abs(top(x)) / bottom(x)), bottom(x)) + PRICES.addDigit
    : 0;

const sumPrice = (a: Num, b: Num) => {
  if (areWhole(a, b)) return additionPrice(top(a), top(b));
  if (a.isInteger || b.isInteger) {
    return additionPrice(Math.trunc(top(a) / bottom(a)), Math.trunc(top(b) / bottom(b))) +
      (top(b) < 0 ? PRICES.fact : 0);
  }
  const common = bottom(a) * bottom(b) / gcd(bottom(a), bottom(b));
  const isSame = bottom(a) === bottom(b);
  return (isSame ? 0 : PRICES.commonDenominator + productPrice(top(a), common / bottom(a)) +
    productPrice(top(b), common / bottom(b))) +
    additionPrice(top(a) * common / bottom(a), top(b) * common / bottom(b)) +
    (bottom(a.add(b)) === common ? 0 : PRICES.simplify);
};

const fractionProductPrice = (a: Num, b: Num) => {
  const [across, other] = [gcd(top(a), bottom(b)), gcd(top(b), bottom(a))];
  return toImproperPrice(a) + toImproperPrice(b) +
    (across > 1 ? PRICES.simplify : 0) + (other > 1 ? PRICES.simplify : 0) +
    productPrice(top(a) / across, top(b) / other) + productPrice(bottom(a) / other, bottom(b) / across);
};

const isProduct = (tree: Tree) => "sign" in tree && tree.sign === "×";

class Work {
  effort = 0;
  private last = { key: "", remembered: 0 };
  private done = new Set<string>();
  private onPage: Set<string>;
  private results = new Set<string>();

  constructor(private question: string, private shortcut?: Shortcut) {
    this.onPage = new Set(question.match(/\d+/g) ?? []);
  }

  copy() {
    const copy = new Work("");
    Object.assign(copy, this);
    copy.done = new Set(this.done);
    copy.onPage = new Set(this.onPage);
    copy.results = new Set(this.results);
    return copy;
  }

  get total() {
    return this.effort - this.last.remembered;
  }

  get hasActions() {
    return this.done.size > 0;
  }

  knows(x: Num) {
    return this.onPage.has(keyOf(x));
  }

  spot(x: Num) {
    this.effort += PRICES.spotNumber;
    this.onPage.add(keyOf(x));
  }

  add(what: string, price: number, result: Num, unchanged: Num[] = []) {
    const key = keyOf(result);
    if (this.done.has(what)) return;
    this.done.add(what);
    if (/^[×^]/.test(what) && key.length > 2 && this.results.has(key)) return;
    this.results.add(key);
    const remembered = this.knows(result) ? 0 : PRICES.rememberDigit * newDigitsOf(result, unchanged);
    this.onPage.add(key);
    this.effort += price + remembered;
    this.last = { key, remembered };
  }

  private short(price: number, [a, b]: [Num, Num], sign: "\\times" | "\\div", result: Num) {
    if (!this.shortcut || price <= LONG || !areWhole(a, b, result)) return price;
    const ask = (x: Num, y: Num) => `$${keyOf(x)} ${sign} ${keyOf(y)}$`;
    const question = ask(a, b);
    if ([question, ask(b, a), `$${keyOf(a)}^2$`].includes(this.question)) return price;
    return Math.min(price, this.shortcut(question, `$${keyOf(result)}$`) ?? price);
  }

  writeZeros(from: Num) {
    if (this.last.key !== keyOf(from)) return;
    this.effort -= this.last.remembered;
    this.last = { key: this.last.key, remembered: 0 };
  }

  run(tree: Tree, hasPoint: boolean): Num {
    if ("value" in tree) return tree.value;
    const [a, b] = tree.parts.map((part) => this.run(part, hasPoint));
    if (hasPoint && ["+", "-", "×"].includes(tree.sign) && !areWhole(a, b)) {
      const [p, q] = [a, b].map(placesOf);
      if (p !== null && q !== null) return this.runWithPoint(tree.sign, [a, p], [b, q]);
    }
    const inAnyOrder = (sign: string) => `${sign} ${[keyOf(a), keyOf(b)].sort().join()}`;
    switch (tree.sign) {
      case "×": {
        const result = a.mul(b);
        if (areWhole(a, b) && isPowerOfTen(top(b))) this.writeZeros(a);
        this.add(
          inAnyOrder("×"),
          areWhole(a, b)
            ? this.short(productPrice(top(a), top(b)), [a, b], "\\times", result)
            : fractionProductPrice(a, b),
          result,
        );
        return result;
      }
      case "÷": {
        const result = a.div(b);
        const price = areWhole(a, b)
          ? this.short(quotientPrice(top(a), top(b)), [a, b], "\\div", result)
          : PRICES.simplify + productPrice(top(a), bottom(b)) + productPrice(bottom(a), top(b));
        this.add(`÷ ${keyOf(a)},${keyOf(b)}`, price, result);
        return result;
      }
      case "+":
      case "-": {
        const added = tree.sign === "+" ? b : b.neg();
        const result = a.add(added);
        const price = sumPrice(a, added) + (tree.parts.every(isProduct) ? PRICES.keepPlace : 0);
        this.add(tree.sign === "+" ? inAnyOrder("+") : `- ${keyOf(a)},${keyOf(b)}`, price, result, [a, b]);
        return result;
      }
      case "^": {
        if (!areWhole(a, b) || top(b) < 1 || top(b) > 12) throw new Error("no price for this power");
        let price = 0;
        for (let i = 1, power = top(a); i < top(b); i++, power *= top(a)) price += productPrice(power, top(a));
        const result = a.pow(b);
        if (top(b) === 2) price = this.short(price, [a, a], "\\times", result);
        this.add(`^ ${keyOf(a)},${keyOf(b)}`, price, result);
        return result;
      }
      case "√": {
        const root = new Num(Math.round(Math.sqrt(top(a))));
        if (!a.isInteger || root.mul(root).cmp(a)) throw new Error("no price for this root");
        this.add(`√ ${keyOf(a)}`, top(root) <= LAST_MEMORIZED_SQUARE ? PRICES.fact : PRICES.largeRoot, root);
        return root;
      }
    }
  }

  private runWithPoint(sign: Sign, [a, p]: [Num, number], [b, q]: [Num, number]) {
    const places = sign === "×" ? p + q : Math.max(p, q);
    const parts = [[a, p], [b, q]].map(([x, own]) => ({
      value: shifted(x as Num, sign === "×" ? own as number : places),
    }));
    const whole = this.run({ sign, parts }, false);
    const result = whole.div(new Num(10n ** BigInt(places)));
    this.add(`point ${keyOf(result)}`, PRICES.movePoint, result);
    return result;
  }
}

const newDigitsOf = (result: Num, unchanged: Num[]) => {
  if (!result.isInteger) return digitsOf(top(result)).length + digitsOf(bottom(result)).length;
  const digits = digitsOf(top(result)).reverse();
  const same = unchanged.filter((x) => x.isInteger).map((x) => {
    const others = digitsOf(top(x)).reverse();
    const first = digits.findIndex((digit, i) => digit !== others[i]);
    return first < 0 ? digits.length : first;
  });
  return digits.length - Math.max(withoutZeros(top(result)).zeros, 0, ...same);
};

const readFormula = (tex: string): Tree => {
  const source = tex
    .replaceAll("\\dfrac", "\\frac")
    .replace(/\s/g, "")
    .replace(/\\underline\{([^}]*)\}|\\boxed\{(\d+)\}/g, "$1$2")
    .replace(/\^\{?\\circ\}?|°|\\left|\\right|\\,|\\(?![a-z])|\\text\{R\}\d+/g, "");
  let at = 0;
  const take = (text: string) => source.startsWith(text, at) && (at += text.length, true);
  const fail = (): never => {
    throw new Error(`cannot read ${tex}`);
  };
  const group = () => {
    if (!take("{")) return source[at++] ?? fail();
    const start = at;
    for (let depth = 1; depth; at++) {
      if (at >= source.length) fail();
      if (source[at] === "{") depth++;
      if (source[at] === "}") depth--;
    }
    return source.slice(start, at - 1);
  };
  const valueOf = (tree: Tree) => ("value" in tree ? tree.value : fail());
  const fraction = (): Tree => {
    const parts = [readFormula(group()), readFormula(group())];
    return parts.every((part) => "value" in part)
      ? { value: valueOf(parts[0]).div(valueOf(parts[1])) }
      : { sign: "÷", parts };
  };
  const number = (): Tree => {
    const [text] = /^(\d*\.\d+|\d+)/.exec(source.slice(at)) ?? fail();
    at += text.length;
    const [whole, decimals = ""] = text.split(".");
    const value = new Num(BigInt(whole + decimals), 10n ** BigInt(decimals.length));
    return { value: take("\\frac") ? value.add(valueOf(fraction())) : value };
  };
  const single = (): Tree => {
    let tree: Tree;
    if (take("(")) {
      tree = sum();
      if (!take(")")) fail();
    } else if (take("-")) return { value: valueOf(single()).neg() };
    else if (take("\\sqrt")) tree = { sign: "√", parts: [readFormula(group())] };
    else if (take("\\frac")) tree = fraction();
    else tree = number();
    return take("^") ? { sign: "^", parts: [tree, readFormula(group())] } : tree;
  };
  const product = (): Tree => {
    let tree = single();
    for (;;) {
      if (take("\\times")) tree = { sign: "×", parts: [tree, single()] };
      else if (take("\\div")) tree = { sign: "÷", parts: [tree, single()] };
      else if (source[at] === "(") tree = { sign: "×", parts: [tree, single()] };
      else return tree;
    }
  };
  const sum = (): Tree => {
    let tree = product();
    for (;;) {
      if (take("+")) tree = { sign: "+", parts: [tree, product()] };
      else if (take("-")) tree = { sign: "-", parts: [tree, product()] };
      else return tree;
    }
  };
  const tree = sum();
  return at < source.length ? fail() : tree;
};

const numbersIn = (tree: Tree): Num[] => ("value" in tree ? [tree.value] : tree.parts.flatMap(numbersIn));
const isEasyToSee = (x: Num) => Math.abs(top(x)) <= 12 && bottom(x) <= 12 || x.isInteger && isPowerOfTen(top(x));

/** 429 = 3 × 11 × 13 is found by dividing, and 92 = 90 + 2 is only seen. */
const splitUp = (work: Work, whole: Num, tree: Tree) => {
  if (!("sign" in tree) || tree.sign !== "×") {
    work.effort += PRICES.spotNumber;
    return;
  }
  const factorsOf = (part: Tree): Num[] => {
    if ("value" in part) return [part.value];
    if (part.sign === "×") return part.parts.flatMap(factorsOf);
    const [base, exponent] = part.parts.map((x) => work.copy().run(x, false));
    return part.sign === "^" ? Array.from({ length: top(exponent) }, () => base) : [work.copy().run(part, false)];
  };
  factorsOf(tree).slice(0, -1).reduce<Tree>((rest, factor) => {
    const before = work.effort;
    const value = work.run({ sign: "÷", parts: [rest, { value: factor }] }, false);
    work.effort = Math.min(work.effort, before + PRICES.knownFactor);
    return { value };
  }, { value: whole });
};

const workOut = (work: Work, line: string) => {
  const sides = line.split("=");
  if (sides.length < 2) return;
  const hasPoint = /\.\d/.test(line);
  for (const side of sides.slice(0, -1)) {
    const [, over, under] = /^\s*\\d?frac\{(\d+)\}\{(\d+)\}\s*$/.exec(side) ?? [];
    if (!under) continue;
    const result = new Num(BigInt(over), BigInt(under));
    if (Number(over) > Number(under)) work.add(`÷ ${over},${under}`, quotientPrice(+over, +under), result);
    else work.add(`simplify ${over}/${under}`, PRICES.simplify, result);
  }
  const trees = sides.map(readFormula);
  const [first] = trees;
  if ("value" in first && trees.length > 1 && trees.slice(1).every((tree) => "sign" in tree)) {
    splitUp(work, first.value, trees[1]);
    return;
  }
  const forms = trees.filter((tree) => "sign" in tree);
  if (forms.length === sides.length) {
    work.effort += PRICES.spotNumber;
    return;
  }
  const priced = forms.map((form) => {
    const trial = work.copy();
    trial.run(form, hasPoint);
    return { form, effort: trial.effort };
  });
  if (!priced.length) return;
  const { form } = priced.reduce((best, next) => (next.effort < best.effort ? next : best));
  for (const x of numbersIn(form)) if (!work.knows(x) && !isEasyToSee(x)) work.spot(x);
  work.run(form, hasPoint);
};

const addsItsProducts = (text: string) => {
  const products = [...text.matchAll(/\$\d+ \\times \d+ = (\d+)\$/g)].map(([, result]) => result);
  const sums = [...text.matchAll(/\$(\d+(?: \+ \d+)+)(?: \+ \\boxed\{\d+\})? = \d+\$/g)];
  return sums.some(([, terms]) => terms.split(" + ").every((term) => products.includes(term)));
};

const isCloseMidpoint = (text: string) => {
  const [, a, b, sum, half] = /\$(\d+) \+ (\d+) = (\d+)\$.*?\$(\d+) \\div 2 = \d+\$/.exec(text) ?? [];
  return !!sum && sum === half && Math.abs(Number(a) - Number(b)) <= 6;
};

const carriesHeld = (text: string) => [...text.matchAll(/\$\d+ \\times \d+ \+ \d+ = \d+\$/g)].length;

export const effortOf = (steps: Step[], question: string, shortcut?: Shortcut): number | null => {
  const work = new Work(question, shortcut);
  try {
    for (const { math } of steps) {
      const text = math.join(" ");
      const before = work.effort;
      for (const [, line] of text.matchAll(/\$([^$]*)\$/g)) workOut(work, line);
      if (isCloseMidpoint(text)) work.effort = Math.min(work.effort, before + PRICES.seeMidpoint);
      work.effort += PRICES.holdCarry * carriesHeld(text);
      if (addsItsProducts(text)) work.effort += PRICES.keepPlace;
      if (math.length) work.effort += PRICES.nextAction;
    }
  } catch {
    return null;
  }
  const written = steps.filter(({ soFar }) => soFar).length;
  const notRemembered = Math.max(0, written - 1) * 2 * PRICES.rememberDigit;
  return work.hasActions ? Math.max(work.total - notRemembered, work.total / 2) : null;
};
