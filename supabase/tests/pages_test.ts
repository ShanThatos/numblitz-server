import { equal } from "node:assert/strict";
import { readPages } from "../functions/problems/pages.ts";

const readFrom = (table: number[], asked: string[]) => (query: string) => {
  asked.push(query);
  const { limit, offset } = Object.fromEntries(new URLSearchParams(query.split("?")[1]));
  return Promise.resolve(table.slice(+offset, +offset + Math.min(+limit, 1000)));
};

Deno.test("reads tables with more rows than the database hands over at once", async () => {
  for (const [size, pages] of [[0, 1], [999, 1], [1000, 2], [1025, 2], [2500, 3]]) {
    const asked: string[] = [];
    const rows = await readPages("tricks?order=name", readFrom([...Array(size).keys()], asked));
    equal(rows.length, size);
    equal(new Set(rows).size, size);
    equal(asked.length, pages);
  }
});
