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

/** A problem without its choices, (A) to (E). One of them is the answer, but naming it there says nothing. */
export const withoutChoices = (problem: string) => problem.replace(/\(?\bA\)[^]*\bB\)[^]*\b[B-H]\)\s*\S+/, "");

/** Whether the student said it, in any form: 76.8 for 384/5. */
export const says = (text: string, answer: string) =>
  names(text, answer) ||
  (numberIn(answer) !== null && (plain(text).match(/-?\d*\.?\d+(?:\/\d+)?/g) ?? []).some((x) => isSameAnswer(x, answer)));

const BLANK = "\\underline{\\quad}";

/**
 * A draft with a blank wherever it has the answer in an equation. Null if its words have it too, or if
 * nothing is left to ask. For when the model gives it away twice.
 */
export const withBlanks = (text: string, answer: string) => {
  const [words, ...lines] = text.split("\n");
  if (names(words, answer)) return null;
  const kept = lines.flatMap((line) => {
    if (!names(line, answer)) return [line];
    const at = line.lastIndexOf("=");
    return at > 0 && names(line.slice(at + 1), answer) && !names(line.slice(0, at), answer) ? [`${line.slice(0, at + 1)} ${BLANK}$`] : [];
  });
  return [words, ...kept].join("\n");
};

/** What a line asks to work out, if that is only numbers: 16 - 1 for "$16 - 1 = \\underline{\\quad}$". */
export const arithmeticIn = (line: string) => {
  const [, task] = /^\$(?:[^=]*=)*([^=]+)=\s*\\underline\s*\{\\q?quad\}\s*\$$/.exec(line.trim()) ?? [];
  if (!task || /underline|text/.test(task)) return null;
  const numbers = plain(task).replace(/×/g, "*").replace(/\bdiv\b|÷/g, "/");
  // Two numbers and what is done with them, and no letters.
  return /\d\D+\d/.test(numbers) && /[-+*/^]/.test(numbers) && !/[a-z]/i.test(numbers) ? task.trim() : null;
};

/** Whether the tutor would be the first to say the answer. `known` is the problem and the student's words. */
export const givesAway = (said: string, answer: string, known: string) =>
  names(said, answer) && !says(known, answer);
