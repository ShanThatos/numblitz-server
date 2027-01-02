# Competitions

`supabase/functions/contest` runs the weekly competitions, practice tests, printed tests, custom quizzes and the emails to parents: it makes the tests, keeps the clock and grades. This file says how it is built. The business rules, such as hours, who may take part, what goes on a test, what parents must be told and how many emails go out, are in the project's private notes: read the subjects "competitions", "test-curation", "general-math", "test-experience", "printed-tests", "tests-page", "parent-permission" and "competition-emails" before changing them.

## Never

- Never deploy a function that it uses while a competition runs (Friday 9 AM to Saturday 8 PM Central Time).
- Never send answers, solutions, ranks or the names of tricks to the app before `results_at`, also not for hidden contests. Its private tables hold children's names and the answers, and only this function can read them.
- Never save anything about a child before a parent's yes, and never let a grade change give a second test.
- Never shorten an email in `parent_mail.ts` without checking 16 CFR 312.4(c)(1), which lists what it must have.

## Contests

- Everyone in a contest gets the same questions, saved in `contests.questions`. A competition is all rows that open at the same time, one for each test.
- The database job `add-competitions` adds the hidden rows of the coming weeks, and the hourly job `make-tests` has the function make their questions, for one contest at a time (`POST /contest/make`), because several go over Supabase's CPU limit. Someone reads all questions, then sets `hidden` to false.
- For another contest, add a hidden row to `contests` and call `POST /contest/make`. To make other questions, set `questions` to null while nobody has started.
- `select private.set_competition_tests('2027-02-05', '{number_sense}')` chooses other tests for the competition that opens on that Friday, at least a week before. The project's note on database switches says how to change the hours.
- `closes_at` is the last start. `results_at` leaves 10 seconds for the last answers to arrive.
- The app sends only new and changed answers (`changes`, by question). `withChanges` in `handler.ts` and `lib/tournament/paper.ts` in the app have the same rule for which can change. A test open on two devices keeps the answers of both.
- `grade.ts` must accept the same answers as `lib/answers.ts` in `numblitz-app`. See "How answers are written" in the main `CLAUDE.md`.
- `GRADES` in `handler.ts` and in `lib/tournament` of the app, and in the database `private.can_compete` and the checks on each column `grade`, say the same.

## Making a test

- `build.ts` picks the questions. The private table `trick_versions` splits each trick into versions, such as easy and hard, and says at which questions of which test each one suits: for number sense, `math` for general math and `elementary_math` for grades 3 to 5. A trick without rows there is on no test.
- The columns `middle_chance`, `elementary_chance`, `math_chance` and `elementary_math_chance` say how often. They were fitted all together with the private tools `mix.py` and `fit.ts`, so run those again after adding a trick or a season's tests. A version without a chance counts as 100.
- What a student would call "that one again" has one name in `ideas` of `trick_versions`, whichever tricks ask it. The kinds in `NARROW_KINDS` have a limit, so a new trick about one of those needs exactly that `kind`.
- After every change of chances or ideas, run `deno run -A supabase/check-repeats.ts private.json [math] [sets of five]`. It makes many tests and lists what comes back too often in five of them. The file has the private tables: `{ tricks: rows of mathgen_models, versions: rows of trick_versions }`. Then read a few tests one after another.
- **Questions without a page** are hidden rows in `mathgen_models` with rows in `trick_versions`. A test names them `warmup`, so nothing links to them, and only `made` says what made them. Parts of a trick that only tests ask are hidden rows too, which `trick_versions` names in `parts` beside the trick.
- `warmup.ts` and `fractions.ts` make plain arithmetic, `estimate.ts` the estimates and the quizzes of the pages about estimating (`PAGES`), and `plain.ts` works all of these out. `problems` imports them, so deploy both functions after changing one. The rows of the kind `estimate` in `trick_versions` are only for the level switch on Learn.
- `solutions.ts` finds the easiest way through each question of a test, for the review and the printed solutions: it compares the topic that made the question with every other topic that fits it, and names the chosen one in `tricks`. `easiest.ts` and `effort.ts` in the function `problems` do the comparing. The progress page counts a missed question for that same topic (`readTests` in `handler.ts`). Custom quizzes keep the topic that was picked. Nothing is stored, so a better topic also reaches old tests. Run `supabase/compare-solutions.ts` after adding or changing a topic.
- **Drawings**: `problems/TRICKS.md` has all that `@draw` can draw. Only general math asks them. An app that doesn't send `figures` gets tests without them, and a refusal where a test has them already, before its clock starts. A new kind of thing to draw needs a higher `FIGURES` here and in the app, and the app must be out first.
- **Choices** of general math: `choices.ts` takes the trick's `@wrong` numbers first, then the steps, then small slips. `evident.ts` knows when an answer has to be even, odd or a multiple of 5, and `alike.ts` learns from about 30 more problems what all answers of a trick have in common. So a new trick needs no rule there, but good `@wrong` lines where the question itself rules something out. A problem without five plausible choices isn't asked.

## Prints and custom quizzes

- Printed tests and quizzes (`worksheet` in the code) are rows of `printed_tests` with their questions. The website draws the PDFs, and `POST /contest/prints/files` stores them in `printed_files`.
- When a trick's code changes, the database deletes the stored keys with that trick. After correcting `plain.ts`, `steps.ts`, `effort.ts`, `easiest.ts`, a rule in `trick_search` or the drawing itself, delete them by hand: `delete from printed_files where file <> 'test'`. They are drawn again at the next download.
- A row of `custom_quizzes` is only the plan. Each time it is taken, a row of `custom_quiz_entries` gets new questions.
- A practice test is a row in `tournament_entries` without a contest. The numbers of tests that are kept are in the privacy policy too.

## Accounts and emails

- `parent.ts` asks for the parent's yes, `parent_mail.ts` has those emails, and the row in `parent_permissions` is the yes. **Asking parents again**, when we save or share more, isn't built: `terms` is written but never compared. Before that, `has_agreed`, `tutor_access_of`, `parents_page_of` and `agree_to_all`, in the database, must learn to look at it.
- The row in `tournament_students` is only who the student is (`save_student`). It doesn't mean that anyone registered.
- `membership_of` in the database says what an account may do. The function `membership` sets it.
- The project's notes have the rules for the reminder and results emails, and the SQL line that turns them off. `POST /contest/mail` sends what is due, and the hourly job `competition-mail` calls it. To test them, use a hidden contest, which reaches only its testers, with accounts at Resend's test addresses (`…@resend.dev`).
- Resend (`RESEND_API_KEY`) sends at most 100 emails a day, until midnight UTC, and 10 a second. Codes to sign in must always get through, so the others stop earlier. Each email logs how many we sent that day and month (`quota.ts`, also for `tutor` and `tell-owner`), and the daily check reads it.
- Everything that emails because someone asked first calls `store.mayEmail(request)`, which counts per internet connection (`connection.ts`, and `may_email` in the database). A new email of that kind must do so too, or one stranger could use up the day's emails. Apply the migration `limit_emails_by_connection` of `numblitz-app` before deploying.
- One internet connection can sign in 30 times at once, then once every 10 seconds (Supabase's `/auth/v1/verify`), and the app waits for its turn (`lib/patientFetch.ts`). Don't raise that limit: it also keeps people from guessing codes.
