# NumBlitz server

Generates math problems for the NumBlitz app:

- `supabase/functions/problems`: what the app uses, a Supabase Edge Function in TypeScript. There is no backup server.
- `src/`: the original Python engine. The tests compare the Edge Function with it, and it runs the trick editor on a developer's computer.

Read `CLAUDE.md` in `numblitz-app` for the whole system, what you may do alone, and the rules. They apply here too.

## Where the rules are

This file and those in the folders say how to work here. The business rules, such as what a solution should look like, who may practice what or what goes on a test, are in the project's private notes, one for each subject. Read those of a subject before changing it, write new rules there, and never copy them into this public repo.

## The Edge Function

- Every function reads the database's secret key with `readSecretKey` and sends it only as `apikey`, never as `Authorization`: Supabase's newer keys aren't sign-ins.
- **Merging does not deploy it.** The workflow `deploy-functions.yml`, started by hand on `main`, puts all functions here live at one commit, then uses the live site. It stops while a competition runs and when the commit's checks haven't passed. With an older commit as `commit` it undoes a release. It uses the secret `SUPABASE_ACCESS_TOKEN`, which the owner made. If that stops working, deploy with the Supabase connector: an `index.ts` with only `import "https://raw.githubusercontent.com/ShanThatos/numblitz-server/<commit>/supabase/functions/<name>/index.ts";` and `verify_jwt` off, because installed apps send no key.
- The header `X-Commit` of every answer says which commit is live (`commit.ts`).
- After a deploy, and after adding many questions or topics, run `scripts/healthcheck.js` of `numblitz-app`. `GET /contest/check?kind=math` makes a test without saving or showing it, so that we notice at once when one kind can't be made.
- Always change it here first, so that this repo matches what is live.
- `supabase/functions/problems/TRICKS.md` explains the language that tricks are written in, with its drawings, solutions and kinds of questions.
- `GET /generate/model/<trick>?amount=20` makes a quiz. `figures=1` says that the app can show drawings, and `level=elementary` asks for what elementary tests could ask (`level.ts`). The website gets some topics only for members (`lock.ts`, 402).
- `GET /search?text=32x25` finds the tricks that work on a typed problem. `question.ts` reads the text, with `strategies.ts` and `concepts.ts` for the problems of those pages, and `search.ts` applies each trick's rules. The rules are private: they are in the table `trick_search`, never in this repo. A rule sees only numbers, so each thing that words can ask needs its own kind, such as `isosceles_base(70)`. `REWORDED` in `question.ts` turns other wordings into words that it knows.
- `POST /steps` works out problems step by step, with their own numbers. A problem gets steps only when it comes with its answer and they lead to it, so nobody can ask for the solution of a test that is running. The function `contest` uses the same code, so deploy both after changing `steps.ts`, `ways.ts`, `search.ts` or `generator.ts`.
- `effort.ts` prices how much work a solution is in the head, and `easiest.ts` picks the easiest of several topics for the function `contest`. A topic takes part only where its rule in `trick_search` fits, and the rule's `rank` says how specific it is. `supabase/tests/effort_test.ts` has pairs that the prices must order right: add one before changing a price.
- Try a trick with `deno run -A supabase/try-trick.ts trick.txt`: it shows samples, and checks that a problem gets the same steps from its saved numbers as from its text.
- Where a question of a trick goes on a test is in `trick_versions`, and elementary quizzes use the same places. Where tests don't ask what a quiz asks, the column `elementary_quiz` has a place for quizzes alone. Every topic that elementary school sees needs one or the other. A version whose numbers can be small or large is split by size, because one place can't suit both.
- A question of a test is saved with its numbers, in `made`. They must not reach the app: the handler names the fields it sends during a test, and `withoutNumbers` takes them out of reviews and prints. A quiz problem with a drawing carries its `made`, which the app sends back for its steps. Work the angle of a turned drawing out from the numbers in `@given`, never from a new one, or saved questions lose their steps.
- The parts of geometry topics with a drawing are hidden tricks named `test_drawn_…` in their `@group`.
- Both engines must understand the same tricks. `supabase/tests` checks that they make the same problems. The Python engine skips `@read`, `@given`, `@text`, `@plain`, `@draw`, `@drawing` and everything from the first `@way` on, because it solves nothing. Its variables can't have the name of a Python keyword, such as `from`.
- To run its tests: `deno test --allow-run --allow-env supabase/tests`, with the packages from `requirements-dev.txt` installed. Set `PYTHON` if `python` is not the one that has them.
- `deno lint` and `deno fmt` check everything in `supabase/` on each pull request (`deno.json`). In Claude Code a hook (`.claude/`) formats each file right after an edit.

## How decimals are shown

Decimals are exact in both engines, never rounded unless a trick says so.

- `{x:decimal}` shows every digit. A decimal that never ends is an error in the trick.
- `{x:decimal:r}` draws a line over the digits that repeat. It fails past 100 digits.
- `{x:decimal:3}` rounds to 3 places. Use it only when the question asks for a rounded number.

## Lists, money and large numbers

- `x[1:3]` cuts a list or text. `sample(list, 3)` picks three different items. `join(list, ", ")` makes text of a list.
- `{x:money}` always has two places (8.00 and .16) and fails on part of a cent. `{x:comma}` writes 12,500; use it only in the words of a question, because answers have no commas.

## How answers are written

These are the rules of UIL and TMSCA number sense, checked against 13 tests and their keys (December 2026). [UIL's instructions](https://www.uiltexas.org/files/academics/aplus/instructions-number-sense.pdf) have them in full.

- No zero that could be left out: .5, not 0.5 or .50, and 16, not 16.0.
- Fractions in lowest terms. Improper fractions are fine.
- If the question doesn't name a form, 2.5, 5/2 and 2 1/2 are all right (`any_form`). A repeating decimal never is.
- If it names one, with units in brackets such as `(fraction)`, `(decimal)` or `(mixed number)`, only that form is right.
- Money always has two decimal places: 8.00 and .16. Such a trick has `@format money`, and the app shows the $.
- Units, % and ° stand beside the answer box, so nobody types them. Set `@units` whenever an answer has a unit.
- A trick whose answers are always whole numbers has the format `number`, not `auto`, or its questions count as `any_form`.

## Competitions

`supabase/functions/contest` runs them, with the practice tests, the printed tests and the emails to parents. **Read `CLAUDE.md` in that folder** before changing any of them, or the contests in the database.

- Never deploy a function that it uses (`contest`, `problems`) from Friday 9 AM to Saturday 8 PM Central Time.
- Read all questions of a competition before showing it (`hidden` to false).
- Its tables hold children's names. Only this function can read them.

## The membership and the tutor

`supabase/functions/membership` and `supabase/functions/tutor`. **Nobody can pay until the owner says yes**, and how the tutor teaches is private: those instructions are only in `private.tutor_setup`. Read the `CLAUDE.md` in the folder first.

## Emails to the owner

`supabase/functions/tell-owner` emails the owner and nobody else, at most once a day. It takes only the id of a row in the private table `owner_mail`, so it is deployed with `verify_jwt` off. The project's note on database switches says how to send one. The address is the Vault secret `owner_email`: never put it in git.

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

- **No comments in code by default** (the owner's wish, January 2, 2027). Clear names do that work. The one exception is a short "why" that the code can't show, such as a limit of a service or something that must match another file. Never say what the code does, and never explain a business rule there: that goes into the project's notes. Comments that tools read and licences stay.
- This repo is public. Tests use made-up tricks: never add code from the `mathgen_models` table.
- `src/mathgen/` evaluates the problem code stored in the `mathgen_models` table.
- `/admin` edits tricks, has no login, and loads only when `ENVIRONMENT=dev`. Never turn it on in production.
- The Python server uses the Supabase service key, which bypasses all access rules. Never commit it.
- Branch `wip/pdf-tests` is an unfinished PDF test generator. Don't merge it as is.
