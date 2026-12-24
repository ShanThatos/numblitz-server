import { deepStrictEqual as same, rejects } from "node:assert/strict";
import { retry } from "../functions/problems/retry.ts";

const failing = (failures: number) => {
  const state = { tries: 0 };
  const attempt = () =>
    ++state.tries <= failures
      ? Promise.reject(new Error(`failure ${state.tries}`))
      : Promise.resolve("tricks");
  return { state, attempt };
};

Deno.test("a brief failure is tried again", async () => {
  const { state, attempt } = failing(2);
  same(await retry(attempt, [0, 0]), "tricks");
  same(state.tries, 3);
});

Deno.test("a success is not repeated", async () => {
  const { state, attempt } = failing(0);
  same(await retry(attempt, [0, 0]), "tricks");
  same(state.tries, 1);
});

Deno.test("a lasting failure gives up with the last error", async () => {
  const { state, attempt } = failing(9);
  await rejects(retry(attempt, [0, 0]), /failure 3/);
  same(state.tries, 3);
});
