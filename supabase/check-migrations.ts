const FOLDER = new URL("./migrations/", import.meta.url);
const [base] = Deno.args;

const withoutCommentsAndBodies = (sql: string) =>
  sql
    .replace(/(\$\w*\$)[\s\S]*?\1/g, "''")
    .replace(/--.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");

// Supabase undoes a file that fails halfway, but not what came before one of these.
const LEAVES_HALF_BEHIND = /\b(?:concurrently|vacuum)\b|(?:^|;)\s*(?:begin|commit|end|rollback|start\s+transaction)\b/i;

const problems: string[] = [];
const numbers = new Set<string>();
for (const { name } of Deno.readDirSync(FOLDER)) {
  const number = /^(\d{14})_[a-z0-9_]+\.sql$/.exec(name)?.[1];
  if (!number) problems.push(`${name}: name it <14 digits>_<name>.sql`);
  else if (numbers.has(number)) problems.push(`${name}: its number is taken`);
  else numbers.add(number);

  const sql = Deno.readTextFileSync(new URL(name, FOLDER));
  const found = LEAVES_HALF_BEHIND.exec(withoutCommentsAndBodies(sql));
  if (found) {
    const command = found[0].replace(/^;?\s*/, "");
    problems.push(`${name}: "${command}" could leave half of it behind`);
  }
}

if (base) {
  const { stdout, success } = new Deno.Command("git", {
    args: ["diff", "--name-only", "--no-renames", "--diff-filter=M", base, "--", FOLDER.pathname],
    stderr: "inherit",
  }).outputSync();
  if (!success) problems.push(`git can't compare with ${base}`);
  for (const name of new TextDecoder().decode(stdout).split("\n").filter(Boolean)) {
    problems.push(`${name}: it is live already, so write a new one instead`);
  }
}

for (const problem of problems) console.error(problem);
Deno.exit(problems.length ? 1 : 0);
