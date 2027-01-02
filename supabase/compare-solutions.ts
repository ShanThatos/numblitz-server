// Makes tests and lists each question whose easiest way comes from another topic, with what both cost:
//   deno run -A supabase/compare-solutions.ts private.json [elementary|middle|elementary_math|math] [tests] [topic]
// The file has the private tables: { tricks, versions, topics }, where topics are what `solvingTopics` returns.
// It shows their questions, so never keep it or the result in this repo.

import { buildTest, type TestKind, type Version } from "./functions/contest/build.ts";
import { compareWays, type SolvingTopic } from "./functions/contest/solutions.ts";
import type { Trick } from "./functions/problems/generator.ts";
import { secureRandomInt } from "./functions/problems/random.ts";
import { methodsOf, namesOf, type Solution } from "./functions/problems/steps.ts";

type Row = Omit<Version, "makers"> & { parts?: string[]; rules: string } & Record<string, [number, number] & number>;

const [file, kind = "middle", count = "20", only] = Deno.args as [string, TestKind?, string?, string?];
const { tricks, versions: rows, topics }: {
  tricks: (Trick & { hidden: boolean })[];
  versions: Row[];
  topics: SolvingTopic[];
} = JSON.parse(await Deno.readTextFile(file));
const byName = new Map(tricks.map((trick) => [trick.name, trick]));
const methods = new Map(
  tricks.map(({ name, hidden }) => [name, methodsOf(byName, name, namesOf(hidden ? [] : [{ name, title: name }]))]),
);
const versions: Version[] = rows.filter((x) => x[kind] && x.kind !== "estimate").map((x) => ({
  ...x,
  hasPage: !byName.get(x.trick)!.hidden,
  from: x[kind][0],
  to: x[kind][1],
  chance: x[`${kind}_chance`],
  makers: x.parts?.length
    ? x.parts.map((part) => ({ ...byName.get(part)!, rules: x.rules }))
    : [{ ...byName.get(x.trick)!, code: x.rules }],
}));

const shown = ([{ steps }]: Solution[]) => steps.map((step) => `      ${step.do} ${step.math.join(" ; ")}`).join("\n");
const seen = new Map<string, number>();
for (let test = 0; test < Number(count); test++) {
  const questions = buildTest(versions, kind, [], secureRandomInt, methods);
  const subject = kind.endsWith("math") ? "math" : "number_sense";
  const level = kind.startsWith("elementary") ? "elementary" : "middle";
  compareWays(methods, topics, { questions, subject, level }).forEach((ways, i) => {
    const { name, question, units } = questions[i];
    const [own, ...others] = ways;
    const best = others[0];
    if (!best || best.cost >= own.cost || only && ![name, best.topic].includes(only)) return;
    const key = `${name} -> ${best.topic}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
    if (seen.get(key)! > 1) return;
    console.log(`\n${key}: ${question} ${units}`);
    for (const way of [own, best]) {
      console.log(`   ${way.topic ?? "no topic"}, effort ${way.effort.toFixed(1)}, rank ${way.rank}`);
      console.log(shown(way.solutions));
    }
  });
}
console.log();
for (const [key, times] of [...seen].sort((a, b) => b[1] - a[1])) console.log(times, key);
