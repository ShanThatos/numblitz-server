// Makes many tests and lists what a student would see again and again in five of them:
//   deno run -A supabase/check-repeats.ts private.json [math] [sets of five]
// The file has the private tables: { tricks: rows of mathgen_models, versions: rows of trick_versions }.
// It shows their questions, so never keep it or the result in this repo.

import { buildTest, type Question, type TestKind, type Version } from "./functions/contest/build.ts";
import { methodsOf } from "./functions/problems/steps.ts";
import { secureRandomInt } from "./functions/problems/random.ts";

const IN_A_ROW = 5;
/** Real tests repeat plain arithmetic too, so only what comes this often is worth a look. */
const TOO_OFTEN = 3;

const [file, kind = "math", sets = "6"] = Deno.args as [string, TestKind?, string?];
const { tricks, versions: rows } = JSON.parse(await Deno.readTextFile(file));
// deno-lint-ignore no-explicit-any
const byName = new Map<string, any>(tricks.map((x: any) => [x.name, x]));
// deno-lint-ignore no-explicit-any
const suited = rows.filter((x: any) => x[kind] && x.kind !== "estimate");
// deno-lint-ignore no-explicit-any
const versions: Version[] = suited.map((x: any) => ({
  ...x,
  hasPage: !byName.get(x.trick).hidden,
  from: x[kind][0],
  to: x[kind][1],
  chance: x[`${kind}_chance`],
  makers: x.parts?.length
    ? x.parts.map((part: string) => ({ ...byName.get(part), rules: x.rules }))
    : [{ ...byName.get(x.trick), code: x.rules }],
}));
const methods = new Map([...byName.keys()].map((name) => [name, methodsOf(byName, name, name)]));
const ideas = new Map(
  suited.flatMap((x: { parts?: string[]; trick: string; ideas?: string[] }) =>
    (x.parts?.length ? x.parts : [x.trick]).map((part) => [part, x.ideas?.join(" / ") ?? part] as const)
  ),
);

const sentence = (text: string) => text.replace(/\$[^$]*\$/g, "#").replace(/\d+/g, "#");
const WAYS: Record<string, (question: Question, place: number) => string | null | undefined> = {
  "the same idea": ({ made }) => made && `${ideas.get(made.by) ?? made.by}`,
  "the same sentence": ({ question }) => sentence(question).replace(/[^a-z]/gi, "").length > 25 ? sentence(question) : null,
  "the same question": ({ question, figure }) => question + (figure?.about ?? ""),
  "the same kind of picture": ({ figure, made }) => figure && made?.by,
  "the same idea at the same place": ({ made }, place) => made && `${place}: ${ideas.get(made.by) ?? made.by}`,
};

const found = Object.keys(WAYS).map(() => new Map<string, number>());
for (let set = 0; set < Number(sets); set++) {
  const tests = Array.from({ length: IN_A_ROW }, () => buildTest(versions, kind, [], secureRandomInt, methods));
  Object.values(WAYS).forEach((keyOf, way) => {
    const count = new Map<string, number>();
    for (const test of tests) {
      const keys = new Set(test.map((question, i) => keyOf(question, i + 1)).filter((x) => !!x));
      for (const key of keys) count.set(key!, (count.get(key!) ?? 0) + 1);
    }
    for (const [key, times] of count) {
      // A whole question or a place must not come back even once.
      if (times >= (way === 2 || way === 4 ? 2 : TOO_OFTEN)) found[way].set(key, (found[way].get(key) ?? 0) + 1);
    }
  });
}
Object.keys(WAYS).forEach((name, way) => {
  const often = [...found[way]].sort((a, b) => b[1] - a[1]);
  const total = often.reduce((sum, [, times]) => sum + times, 0) / Number(sets);
  console.log(`\n${kind}: ${total.toFixed(1)} times in ${IN_A_ROW} tests: ${name}`);
  for (const [key, times] of often.slice(0, 15)) console.log(`  ${times} of ${sets}  ${key.slice(0, 120)}`);
});
