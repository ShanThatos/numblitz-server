// Compares answers, and notices when the tutor is about to give one away.

/** 1/2 for \frac{1}{2}, and no dollar signs, spaces, commas in numbers or signs that stand for units. */
export const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/\\d?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, " $1/$2 ")
    .replace(/\\(?:text|mathrm)\s*\{([^{}]*)\}/g, " $1 ")
    .replace(/\\times|\\cdot/g, "×")
    .replace(/\\(?:left|right|,|;|!|\s)/g, " ")
    .replace(/(\d)\{?,\}?(?=\d{3}(?!\d))/g, "$1")
    .replace(/[−–]/g, "-")
    .replace(/[\\${}*]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const compact = (text: string) => plain(text).replace(/[%°]|\s/g, "");

const numberIn = (text: string) => {
  const match = /^(-?)(?:(\d+)\/(\d+)|(\d*\.?\d+))$/.exec(compact(text));
  if (!match) return null;
  const [, minus, top, bottom, decimal] = match;
  const size = decimal === undefined ? Number(top) / Number(bottom) : Number(decimal);
  return minus ? -size : size;
};

export const isSameAnswer = (one: string, other: string) => {
  const [a, b] = [numberIn(one), numberIn(other)];
  if (a !== null && b !== null) return Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(a));
  return compact(one) === compact(other);
};

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether `text` has the answer in it, as a number or word of its own. */
export const names = (text: string, answer: string) => {
  const wanted = compact(answer);
  if (!wanted) return false;
  const pattern = /^[-\d./]+$/.test(wanted)
    ? `(?<![\\d./]|\\d-)${escape(wanted)}(?![\\d/]|\\.\\d)`
    : `(?<![a-z\\d])${escape(wanted)}(?![a-z\\d])`;
  // Words are compared without their spaces only when the answer has none to compare.
  return new RegExp(pattern).test(plain(text)) || new RegExp(pattern).test(plain(text).replace(/\s*([-+=×/])\s*/g, "$1"));
};

/** Whether the tutor would be the first to say the answer. `known` is the problem and the student's words. */
export const givesAway = (said: string, answer: string, known: string) =>
  names(said, answer) && !names(known, answer);
