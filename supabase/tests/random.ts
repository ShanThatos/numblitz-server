import type { RandomInt } from "../functions/problems/random.ts";

export const seededRandom = (seed: number): RandomInt => {
  let state = BigInt(seed);
  return (n) => {
    state = (state * 1103515245n + 12345n) % 2n ** 31n;
    return Number(state >> 8n) % n;
  };
};
