// Tries a trick while you write it: shows some of its problems with their steps, and checks many.
//
//   deno run -A supabase/try-trick.ts trick.txt [format, such as number] [general math]
//
// Every problem is worked out twice, from its numbers and from its text. Both must show the same, so
// that a problem somebody typed gets the solution that its trick has.

import { Generator, type Test, type Trick } from "./functions/problems/generator.ts";
import { type Solution, solve } from "./functions/problems/steps.ts";

const PROBLEMS = 3000;
const MOST_SHOWN = 12;

const [file, format = "auto", test = "number sense"] = Deno.args;
if (!file) throw new Error("which file has the trick?");
const trick: Trick = { name: "trick", code: await Deno.readTextFile(file), format, units: "", rtl: false };
const methods = { parts: [trick] };

const show = (solutions: Solution[] | null) =>
  solutions?.flatMap(({ name, steps }) => [
    ...(name ? [name] : []),
    ...steps.map(({ do: words, math, soFar }, i) =>
      [`${i + 1}. ${words}`, ...math, ...(soFar ? [soFar] : [])].join("\n     ")
    ),
  ]).join("\n  ") ?? "Only the answer.";
/** Problems that differ only in their numbers look alike. */
const shapeOf = (solutions: Solution[] | null) =>
  JSON.stringify(
    solutions?.map(({ name, steps }) => [name, steps.map((step) => [step.do, step.math.length])]) ?? null,
  ).replace(/\d+/g, "#");

const generator = new Generator(trick, undefined, (error) => console.warn("skipped one attempt:", error));
const shapes = new Set<string>();
let plain = 0;
for (let i = 0; i < PROBLEMS; i++) {
  const { problem, made } = generator.generate();
  if (!made) throw new Error("the trick has no @read, so nothing can solve it");
  const [fromNumbers, fromText] = [{ ...problem, made }, problem]
    .map((asked) => solve(methods, asked, test as Test));
  if (JSON.stringify(fromNumbers) !== JSON.stringify(fromText)) {
    console.log(`${problem.question} ${problem.units}\nfrom its numbers\n  ${show(fromNumbers)}`);
    console.log(`from its text\n  ${show(fromText)}`);
    throw new Error("the text of this problem leads to another solution");
  }
  if (!fromNumbers) plain++;
  const shape = shapeOf(fromNumbers);
  if (shapes.has(shape)) continue;
  shapes.add(shape);
  if (shapes.size <= MOST_SHOWN)
    console.log(`\n${problem.question} ${problem.units}  →  ${problem.answer}\n  ${show(fromNumbers)}`);
}
console.log(`\n${PROBLEMS} problems, ${shapes.size} kinds of solutions. ${plain} problems show only the answer.`);
