type Migration = { local?: string; remote?: string };

const [target] = Deno.args;

const supabase = (...command: string[]) => {
  const { stdout, stderr, success } = new Deno.Command("npx", {
    args: ["--yes", "supabase@3.8.0", ...command, ...(target ? [`--remote=${target}`] : [])],
    cwd: new URL("..", import.meta.url),
  }).outputSync();
  const text = new TextDecoder().decode(stdout);
  return { text, everything: `${text}\n${new TextDecoder().decode(stderr)}`, success };
};

const stop = (message: string) => {
  console.error(message);
  Deno.exit(1);
};

const list = supabase("migration", "list", "--output-format", "json");
if (!list.success) stop(list.everything);
const { migrations }: { migrations: Migration[] } = JSON.parse(list.text.slice(list.text.indexOf("{")));

const [first] = migrations;
if (!first?.local || !first.remote) stop("The database doesn't list the first migration. Nothing was applied.");

const missing = migrations.filter(({ remote }) => !remote);
if (!missing.length) {
  console.log("The database has every migration of this commit");
  Deno.exit();
}

// Two pull requests can be merged in another order than their numbers.
const push = supabase("db", "push", "--include-all", "--skip-vault", "--yes");
for (const [line] of push.everything.matchAll(/^Applying migration .*$/gm)) console.log(line);
if (!push.success) {
  const code = /SQLSTATE (\w+)/.exec(push.everything)?.[1];
  const statement = /At statement: (\d+)/.exec(push.everything)?.[1];
  // This log is public, and the database's own message can contain people's data.
  stop(
    code
      ? `The last one failed with SQLSTATE ${code} at statement ${statement} (counted from 0) and was undone. Supabase's Postgres log has the message.`
      : push.everything,
  );
}
console.log(`Applied ${missing.length}`);
