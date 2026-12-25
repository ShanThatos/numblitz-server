const MOST_LETTERS = 40;

/** Null if it can't be a name. Without digits or signs, nobody can send links in our emails. */
export const readName = (value: unknown) => {
  if (typeof value !== "string") return null;
  const name = value.normalize("NFC").trim().replace(/\s+/g, " ").replace(/[’‘]/g, "'");
  return name.length <= MOST_LETTERS && /^\p{L}[\p{L}\p{M}'. -]*$/u.test(name) &&
      !/\.\S/.test(name) && name.length > 1
    ? name
    : null;
};

/** What others see: "Maya Patel" is "Maya P.", so that a full name never leaves the family. */
export const publicName = (name: string) => {
  const words = name.split(" ");
  if (words.length === 1) return words[0];
  const [initial] = words.at(-1)!;
  return `${words[0]} ${initial.toUpperCase()}.`;
};
