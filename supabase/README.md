# The database

`migrations` builds the whole database from nothing. The first file is a copy of the live database of January 2, 2027, and each later change is a file of its own. Older ones are in the git history of `numblitz-app`, where this folder was before: `git show 67214d5:supabase/migrations/<file>`.

Git has the structure and its rules. The topics' private code, tests and the tutor's setup are in a private backup, and what belongs to people is only in the live database and Supabase's own backups.

## Building and testing it

With Docker running:

```bash
npx supabase@3.8.0 db start    # the first time
npx supabase@3.8.0 db reset    # builds it again from the files
npx supabase@3.8.0 test db     # the tests in supabase/tests/database
```

A check on each pull request does the same. `tests/database/access_test.sql` lists everything that people can read, change or call. If a change opens something on purpose, add it there.

## Changing it

**Tables, rules, functions, rights and jobs** change only through a migration, which GitHub applies after the merge:

1. `npx supabase@3.8.0 migration new <name>` makes the file. Write it and its test, and build the database here.
2. Merge it. Once the checks of `main` have passed, their last job, "Database changes go live", applies every file that the live database doesn't list yet (`apply-migrations.ts`). Functions can be deployed only after that, so they never run before their migration.
3. Look at the live database and the site. If a table or column changed, update the types of `numblitz-app` (`npm run supabase:gen:types` there).

- **The app comes after the server.** Website code that needs a new column is merged in `numblitz-app` only once the migration is live. Its checks use the live database and fail before that. Until then the old website must work with the new database, so remove a column only after nothing uses it.
- **A file that fails is undone as a whole,** and the files before it stay. The checks of `main` then fail, and no function can be deployed until it is fixed. Merge another pull request that deletes the file and adds a right one with a new number. The job's log is public, so it has only the error's code. The message is in Supabase's Postgres log.
- `check-migrations.ts` refuses what would leave half of a file behind: `begin`, `commit`, `concurrently` and `vacuum`. It also refuses changes to files that are merged. To take a change back, write a new migration, and never delete a file that went live.
- Don't apply migrations with the Supabase connector: it gives them a number that no file has, and GitHub then refuses the next one. If GitHub can't do it and it can't wait, use the connector and commit the file under the number it gave.
- What deletes people's data, or could lose it, needs the owner's yes before the merge, and a copy of the table.
- A new table or function in `public` is closed to everyone but our server. Open only what people need, with row rules.
- The job uses the secret `SUPABASE_ACCESS_TOKEN`, the same as for deploying the functions. The owner made it for this project only, with the permissions Edge Functions and Database (read and write), Project settings, Connection pooling and Production branches (read only).

**Content and other data,** such as a topic's page, name or explanation, is edited directly in the live database with the Supabase connector, without a file here (the owner's wish, January 2, 2027). Copy the affected rows first, and look at the result. Only data that a new structure needs to work, such as the values of a new column, belongs in its migration.

## Is the live database still the same?

Run `snapshot.sql` on the live database and on a fresh one without `seed.sql`, which stops the scheduled jobs. It only reads. The same checksum means the same tables, rules, functions, rights and jobs. It leaves out temporary copies of tables: name those `before_…`, `…_copy` or with a date at the end, and the jobs that drop them `drop-…`.

## If the live database is lost

- **Something was deleted or broken:** the owner opens [Backups](https://supabase.com/dashboard/project/uhfwvrttwkpkezltxzpv/database/backups/scheduled) and restores the last good day. What people did since then is lost, and the site is down meanwhile.
- **The project itself is gone,** and its backups with it:
  1. Make a new Supabase project and run the files of `migrations` in order.
  2. Stop its jobs until the addresses in them and in `get_numblitz_server` are those of the new project.
  3. Load the topics: `CONTENT=<backup>.json.gz psql <address> -f supabase/restore-content.sql`. `export-content.sql` makes that backup.
  4. Fill `contact`, set `private.membership_switch`, and add the Vault secret `owner_email`.
  5. Deploy the Edge Functions with their secrets, and set up sign-in with Google, Apple and email.
  6. Put the new address and key in `.env` and `eas.json` of `numblitz-app`, and release the website and the app.

  Accounts, scores and memberships can't come back this way.
