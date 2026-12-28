import { deepStrictEqual as same } from "node:assert/strict";
import { isLockedFor } from "../functions/problems/lock.ts";

const ask = (headers: Record<string, string>) => new Request("https://api.example.com", { headers });
const website = { origin: "https://numblitz.app" };
const locked = () => Promise.resolve(new Set(["hard"]));

Deno.test("only the website's locked topics are for members", async () => {
  const isLocked = (headers: Record<string, string>, topic: string, member: boolean) =>
    isLockedFor(ask(headers), topic, locked, () => Promise.resolve(member));
  same(await isLocked(website, "hard", false), true);
  same(await isLocked(website, "hard", true), false);
  same(await isLocked(website, "easy", false), false);
  same(await isLocked({}, "hard", false), false);
});

Deno.test("nobody is looked up for a topic that is open to everyone", async () => {
  const lookUp = () => Promise.reject(new Error("looked up"));
  same(await isLockedFor(ask(website), "easy", locked, lookUp), false);
});
