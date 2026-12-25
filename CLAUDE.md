# NumBlitz server

Generates math problems for the NumBlitz app:

- `supabase/functions/problems`: what the app uses, a Supabase Edge Function in TypeScript. There is no backup server.
- `src/`: the original Python engine. The tests compare the Edge Function with it, and it runs the trick editor on a developer's computer.

Read `CLAUDE.md` in `numblitz-app` for the whole system, what you may do alone, and the rules. They apply here too.

## The Edge Function

- **Merging does not deploy it.** After merging, deploy with the Supabase connector: function `problems`, entrypoint `index.ts`, `verify_jwt` off because installed apps send no key. Then take a quiz on the live site.
- `/search` finds the tricks that work on a typed problem. `question.ts` reads the text and `search.ts` applies each trick's rules. The rules are private: they are in the table `trick_search`, never in this repo.
- Always change it here first, so that this repo matches what is live.
- Both engines must understand the same tricks. `supabase/tests` checks that they make the same problems.
- To run its tests: `deno test --allow-run --allow-env supabase/tests`, with the packages from `requirements-dev.txt` installed.

## Weekend tournaments

`supabase/functions/contest` runs them: it makes the tests, keeps the clock and grades. They are still hidden. Sign-ups open only while a contest is shown to the account, and only with the function secret `RESEND_API_KEY`.

- Its tables are `contests`, `tournament_students`, `tournament_entries`, `tournament_codes` and `access_codes`, from the migrations in `numblitz-app`. Only this function can read the last four, because they hold children's names and the answers.
- A contest's `plan` lists the trick for each of the 80 questions. `deno run supabase/plan_contest.ts middle` (or `elementary`) prints a new one. The places of the tricks are in `sections.ts`: add new tricks there.
- Every student gets the same plan with different numbers.
- `grade.ts` must accept the same answers as `lib/answers.ts` in `numblitz-app`.
- An account has one student. Students can be under 13, so US law (COPPA) decides much of this: a parent must say yes by email (`mail.ts`) before anything is saved about a child. The email has a code, and entering it on the sign-up page is the yes. It also signs in, with an account made at that moment. A second email a day later, which the law asks for, has the link that deletes everything.
- A code and the name with it are deleted after a day, whenever the function is asked for the list. The daily healthcheck asks for it, so keep it running.
- Nobody can pay yet: charging waits until the owner is confident in the system. Until then, access is free through a row in `access_codes` (students, end date) or `free_until` on one student. Its migration explains how to extend or stop access. Codes must be random, and never in git.
- To families these are virtual number sense competitions. Students compete or take a test; they don't "play".
- Others see only "Maya P.", the grade and the score. Showing a full name would need a stronger proof that the parent agreed.
- `RESEND_API_KEY` is a key of Resend, which sends the emails from `numblitz.shanthatos.dev`.

## The old Raspberry Pi server

Until December 2026 a Raspberry Pi in a remote location ran `src/` as the backup, through [`pictrl`](https://github.com/ShanThatos/pictrl). The app no longer uses it, and the owner will unplug it in January 2027. If it stops answering, that is not an outage.

- Until it is unplugged, it still redeploys within 2 minutes of every merge to `main`, using `launch.py`, `requirements.txt` and `requirements-server.txt`. Nothing depends on the result, so there is nothing to check after a merge.
- Once it is unplugged, the rollback in `launch.py`, `tests/test_rollback.py` and `/api/version` can be removed.
- **Keep this repo public.** The owner links to it.

## Before merging

1. Wait for the checks on the pull request.
2. If you change a function that tricks use, also generate problems for the tricks that use it. The tests cover only the made-up tricks in `tests/tricks.py`.

To run the Python tests: `pip install -r requirements-dev.txt` with Python 3.12, then `python -m pytest`.

## Notes

- This repo is public. Tests use made-up tricks: never add code from the `mathgen_models` table.
- `src/mathgen/` evaluates the problem code stored in the `mathgen_models` table.
- `/admin` edits tricks, has no login, and loads only when `ENVIRONMENT=dev`. Never turn it on in production.
- The Python server uses the Supabase service key, which bypasses all access rules. Never commit it.
- Branch `wip/pdf-tests` is an unfinished PDF test generator. Don't merge it as is.
