/** Returns a whole number from 0 up to, but not including, `n`. */
export type RandomInt = (n: number) => number;

const buffer = new Uint32Array(1024);
let used = buffer.length;

// Secure randomness, so nobody can work out future problems from past ones.
export const secureRandomInt: RandomInt = (n) => {
  if (!(n > 0 && n <= 2 ** 32)) throw new Error("nothing to choose from");
  const limit = 2 ** 32 - (2 ** 32 % n);
  for (;;) {
    if (used === buffer.length) {
      crypto.getRandomValues(buffer);
      used = 0;
    }
    const value = buffer[used++];
    if (value < limit) return value % n;
  }
};
