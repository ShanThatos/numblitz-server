# NumBlitz server

Generates math problems for the NumBlitz app:

- `supabase/functions/problems`: what the app uses, a Supabase Edge Function in TypeScript. There is no backup server.
- `src/`: the original Python engine. The tests compare the Edge Function with it, and it runs the trick editor on a developer's computer.

Read `CLAUDE.md` in `numblitz-app` for the whole system, what you may do alone, and the rules. They apply here too.

## The Edge Function

- **Merging does not deploy it.** After merging, deploy with the Supabase connector: function `problems`, entrypoint `index.ts`, `verify_jwt` off because installed apps send no key. Then take a quiz on the live site.
- `/search` finds the tricks that work on a typed problem. `question.ts` reads the text and `search.ts` applies each trick's rules. The rules are private: they are in the table `trick_search`, never in this repo. A rule sees only numbers, so `question.ts` gives each thing that words can ask its own kind, such as `isosceles_base(70)`. `strategies.ts` does the same for the problems of the strategy pages, such as stars and bars, and comes first. `concepts.ts` has those of the concept pages, such as arcs of a circle or matrices.
- **Practice and quizzes of the harder topics are for members** (the owner's wish, December 28, 2026). `lock.ts` refuses everyone else, without a sample (also the owner's wish). The list and the switch are in the database: see the migration `lock_topics_for_members` in `numblitz-app`. Only the website is locked, because the iPhone app can't sell the membership yet. Solutions (`/steps`) stay open, and so do explanations.
- **Elementary quizzes are easier** (the owner's wish, December 2026). The app sends the level of its switch as `level=elementary`, for quizzes, practice and printed quizzes. `level.ts` then uses the places of elementary tests in `trick_versions`: only versions with a place come, and early ones more often. Where tests don't ask what a quiz asks, the column `elementary_quiz` has a place for quizzes alone. Every topic that elementary school sees needs one or the other, or its quiz has everything. Middle school and older apps, which send nothing, get everything.
- A version whose numbers can be small or large, such as three-digit numbers × 25, is split by size, because one place can't suit both.
- **One trick, one text.** A trick's code picks the numbers, asks the question and solves it. `@read` names the numbers of the problem, and all below it, the answer and the ways to solve it, knows only those. The top of `generator.ts` explains the form. Try a trick with `deno run -A supabase/try-trick.ts trick.txt`: it shows samples, and checks that a problem gets the same steps from its saved numbers as from its text.
- **Ask the same in a few ways** (the owner's wish, December 28, 2026): repeat `@textquestion`, or use `choice` where the question depends on its kind, and vary which part is missing. The search must read every wording: `REWORDED` in `question.ts` turns some into words that it knows, and with `@given` each needs its own `@text`.
- Geometry topics have parts with a drawing in their `@group`, the hidden tricks named `test_drawn_…`. `/generate/model/…` leaves them out unless the app sends `figures`. Such a quiz problem carries its `made`, which the app sends back for its steps, because its text alone doesn't have the numbers. `@draw turn 90` turns a drawing while its letters stay upright. Work the angle out from the numbers in `@given`, never from a new one, or questions that are saved already lose their steps. Words such as "bottom" don't fit a drawing that turns.
- Where `question.ts` can't read a question, such as a story, `@given a, b, name` hands over the numbers and words instead of `@read`, and `@text` lines say how the question is written, so that they are found in its text too. Every name that the solution uses must stand in the `@text`.
- All tricks have that form since December 27, 2026, so correct a solution in the trick's code. The private table `tricks_before_20261227` has the old code: restoring it puts a trick back alone.
- A question of a test is saved with its numbers, in `made`. They must not reach the app: the handler names the fields it sends during a test, and `withoutNumbers` takes them out of reviews and prints. Older questions, quizzes and typed problems have no numbers, so their text is read.
- `POST /steps` works out problems step by step, with their own numbers, for the results pages. `steps.ts` runs each trick's ways to solve them, which are private too. A problem gets steps only if they lead to its answer, and only when it comes with that answer, so nobody can ask for the solution of a test that is running. The function `contest` adds them to a review once the results are out, so deploy both functions after changing `steps.ts`, `ways.ts` or `generator.ts`.
- **A solution names its trick** (the owner's wish, December 2026), with the title from the trick's page, so nobody writes it into the ways. Where the ordinary way is as easy or easier, a way shows both: the trick first, then `@name The regular way is easier here` and its steps. A way that doesn't use the trick starts with `@name` alone and has no heading. The answer has `solutions` for that, beside `steps`, which older iPhone apps read.
- **Plain schoolwork gets only its answer** (the owner's wish, December 2026): 57 + 62, order of operations or a rectangle has no steps, because there is no trick to show. On general math tests that is also long division and all other plain arithmetic, and the rest uses the normal method on paper, never a mental shortcut that is harder. A way tells the tests apart with `test`: "number sense" (quizzes too), "general math" or "choices". The last is for the wrong choices of general math, so a kind without steps still needs a way with `@condition test == "choices"`.
- Always change it here first, so that this repo matches what is live.
- Both engines must understand the same tricks. `supabase/tests` checks that they make the same problems. The Python engine skips `@read`, `@given`, `@text`, `@plain`, `@draw`, `@drawing` and everything from the first `@way` on, because it solves nothing. Its variables can't have the name of a Python keyword, such as `from`.
- To run its tests: `deno test --allow-run --allow-env supabase/tests`, with the packages from `requirements-dev.txt` installed.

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

## The membership

`supabase/functions/membership` takes $10 a month for one student through Stripe, and gives free access. **Nobody can pay until the owner says yes.** Read `CLAUDE.md` in that folder first.

## The tutor

`supabase/functions/tutor` guides members through a problem with questions. How it teaches is private: those instructions are only in `private.tutor_setup`, never in this repo. Read `CLAUDE.md` in that folder first.

## Emails to the owner

`supabase/functions/tell-owner` emails the owner and nobody else, at most once a day. It takes only the id of a row in the private table `owner_mail`, so it is deployed with `verify_jwt` off. The migration `add_owner_mail` in `numblitz-app` says how to send one. The address is the Vault secret `owner_email`: never put it in git.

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
