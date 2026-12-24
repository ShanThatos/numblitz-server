// Exact numbers. Every number in a trick is a fraction of two whole numbers, so nothing is ever rounded.

const absBig = (x: bigint) => (x < 0n ? -x : x);

export const gcdBig = (a: bigint, b: bigint): bigint => {
  a = absBig(a);
  b = absBig(b);
  while (b) [a, b] = [b, a % b];
  return a;
};

export const lcmBig = (a: bigint, b: bigint): bigint =>
  a && b ? absBig(a * b) / gcdBig(a, b) : 0n;

const floorDiv = (a: bigint, b: bigint) => {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
};

export class Num {
  readonly num: bigint;
  readonly den: bigint;

  constructor(num: bigint | number, den: bigint | number = 1n) {
    let n = BigInt(num);
    let d = BigInt(den);
    if (d === 0n) throw new Error("division by zero");
    if (d < 0n) [n, d] = [-n, -d];
    if (d !== 1n) {
      const g = gcdBig(n, d);
      n /= g;
      d /= g;
    }
    this.num = n;
    this.den = d;
  }

  get isInteger() {
    return this.den === 1n;
  }
  get isProper() {
    return !this.isInteger && absBig(this.num) < this.den;
  }
  get isImproper() {
    return !this.isInteger && !this.isProper;
  }
  get isRepeating() {
    let d = this.den;
    while (d % 2n === 0n) d /= 2n;
    while (d % 5n === 0n) d /= 5n;
    return d !== 1n;
  }

  add(o: Num) {
    return new Num(this.num * o.den + o.num * this.den, this.den * o.den);
  }
  sub(o: Num) {
    return new Num(this.num * o.den - o.num * this.den, this.den * o.den);
  }
  mul(o: Num) {
    return new Num(this.num * o.num, this.den * o.den);
  }
  div(o: Num) {
    return new Num(this.num * o.den, this.den * o.num);
  }
  floorDiv(o: Num) {
    return new Num(this.div(o).floor());
  }
  mod(o: Num) {
    return this.sub(o.mul(this.floorDiv(o)));
  }
  pow(o: Num) {
    if (!o.isInteger) throw new Error("powers must be whole numbers");
    if (absBig(o.num) > 4096n) throw new Error("power is too large");
    return o.num >= 0n
      ? new Num(this.num ** o.num, this.den ** o.num)
      : new Num(this.den ** -o.num, this.num ** -o.num);
  }
  neg() {
    return new Num(-this.num, this.den);
  }
  abs() {
    return this.num < 0n ? this.neg() : this;
  }
  floor() {
    return floorDiv(this.num, this.den);
  }
  cmp(o: Num) {
    const d = this.num * o.den - o.num * this.den;
    return d < 0n ? -1 : d > 0n ? 1 : 0;
  }

  toInt() {
    if (!this.isInteger) throw new Error("expected a whole number");
    return Number(this.num);
  }

  /** `spec` is what follows the colon in a trick: fraction, mixed, integer, all, decimal, decimal:r or decimal:3. */
  format(spec = ""): string {
    const colon = spec.indexOf(":");
    const kind = colon < 0 ? spec : spec.slice(0, colon);
    const options = colon < 0 ? "" : spec.slice(colon + 1);

    if (kind === "decimal") {
      const digits = options.replace(/\D/g, "");
      return this.toDecimal(digits ? Number(digits) : 10, options.includes("r"));
    }

    const style =
      kind || (this.isInteger ? "integer" : this.isImproper ? "mixed" : "fraction");
    const sign = this.num < 0n ? "-" : "";
    const n = absBig(this.num);
    const d = this.den;
    const all = style === "all";
    const out: string[] = [];
    if (this.isInteger && (all || style === "integer")) out.push(`${sign}${n}`);
    if (!this.isInteger && (all || style === "fraction"))
      out.push(`${sign}\\frac{${n}}{${d}}`);
    if (this.isImproper && (all || style === "mixed"))
      out.push(`${sign}${n / d}\\frac{${n % d}}{${d}}`);
    if (!out.length)
      throw new Error(`cannot show ${this.num}/${this.den} as "${style}"`);
    return out.join(",");
  }

  toDecimal(maxDecimals = 10, repeating = false): string {
    if (this.num === 0n) return "0";
    const sign = this.num < 0n ? "-" : "";
    const n = absBig(this.num);
    const d = this.den;
    const whole = n / d;

    if (repeating && this.isRepeating) {
      const seen = new Map<bigint, number>();
      let digits = "";
      let rest = n % d;
      while (!seen.has(rest) && digits.length <= maxDecimals) {
        seen.set(rest, digits.length);
        digits += rest * 10n / d;
        rest = (rest * 10n) % d;
      }
      const start = seen.get(rest);
      if (start !== undefined)
        return `${sign}${whole || ""}.${digits.slice(0, start)}\\overline{${digits.slice(start)}}`;
    }

    const scale = 10n ** BigInt(maxDecimals);
    const scaled = (n * scale * 2n + d) / (d * 2n);
    if (scaled === 0n) return "0";
    const fraction = maxDecimals
      ? (scaled % scale).toString().padStart(maxDecimals, "0").replace(/0+$/, "")
      : "";
    return `${sign}${scaled / scale || (fraction ? "" : "0")}${fraction && "."}${fraction}`;
  }
}
