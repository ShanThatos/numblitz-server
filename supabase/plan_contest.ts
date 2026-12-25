// Prints a plan for a new contest: deno run supabase/plan_contest.ts <elementary|middle>

import { planTest } from "./functions/contest/build.ts";
import { SECTIONS } from "./functions/contest/sections.ts";

const [level] = Deno.args;
if (level !== "elementary" && level !== "middle") {
  console.error("Say which level: elementary or middle");
  Deno.exit(1);
}
console.log(JSON.stringify(planTest(SECTIONS[level])));
