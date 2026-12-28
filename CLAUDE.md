# NumBlitz server

Generates math problems for the NumBlitz app:

- `supabase/functions/problems`: what the app uses, a Supabase Edge Function in TypeScript. There is no backup server.
- `src/`: the original Python engine. The tests compare the Edge Function with it, and it runs the trick editor on a developer's computer.

Read `CLAUDE.md` in `numblitz-app` for the whole system, what you may do alone, and the rules. They apply here too.

## The Edge Function

- **Merging does not deploy it.** After merging, deploy with the Supabase connector: function `problems`, entrypoint `index.ts`, `verify_jwt` off because installed apps send no key. Then take a quiz on the live site.
- `/search` finds the tricks that work on a typed problem. `question.ts` reads the text and `search.ts` applies each trick's rules. The rules are private: they are in the table `trick_search`, never in this repo. A rule sees only numbers, so `question.ts` gives each thing that words can ask its own kind, such as `isosceles_base(70)`. `strategies.ts` does the same for the problems of the strategy pages, such as stars and bars, and comes first.
- **One trick, one text.** A trick's code picks the numbers, asks the question and solves it. `@read` names the numbers of the problem, and all below it, the answer and the ways to solve it, knows only those. The top of `generator.ts` explains the form. Try a trick with `deno run -A supabase/try-trick.ts trick.txt`: it shows samples, and checks that a problem gets the same steps from its saved numbers as from its text.
- Where `question.ts` can't read a question, such as a story, `@given a, b, name` hands over the numbers and words instead of `@read`, and `@text` lines say how the question is written, so that they are found in its text too. Every name that the solution uses must stand in the `@text`.
- All tricks have that form since December 27, 2026, so correct a solution in the trick's code. The ways from before are still in the table `trick_steps`, and are used only for a problem that no `@read` of its trick knows. The private table `tricks_before_20261227` has the old code: restoring it puts a trick back alone.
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

`supabase/functions/contest` runs them: it makes the tests, keeps the clock and grades. They are open to everyone, every week from January 1, 2027. Sign-ups open only while a contest is shown to the account, and only with the function secret `RESEND_API_KEY`.

- Its tables are `contests`, `tournament_students`, `tournament_entries`, `tournament_codes` and `access_codes`, from the migrations in `numblitz-app`. Only this function can read the last four, because they hold children's names and the answers.
- Everyone in a contest gets the same questions. The hourly database job `make-tests` has the function make them once, for one contest without `questions` at a time (`POST /contest/make`), because several in one request go over Supabase's CPU limit. Until then a contest isn't listed. The database job `add-competitions` adds the hidden rows of the coming weeks, never on a Friday or Saturday. Read all questions of each before showing it, which is setting `hidden` to false: a competition that nobody has read doesn't open. For another contest, add a hidden row to `contests` and call `POST /contest/make`. To make others, set `questions` to null while nobody has started.
- A competition runs from Friday 9 AM to Saturday 8 PM Central Time (`America/Chicago`), so that it doesn't clash with in-person contests on Saturdays (the owner's wish, December 2026). The hours are in the database function `private.competition_hours`; the migration `hold_competitions_friday_and_saturday` in `numblitz-app` says how to change them. `closes_at` is the last start, 7:50 PM, so that every 10-minute test is over by 8. `results_at` is 8:00:10 PM, because the last answers may arrive up to 10 seconds late. Never deploy a function that it uses while it runs.
- Families read "CT" beside a time, or "Central Time" in emails, never "Texas time" (the owner's wish, December 2026).
- Until `results_at` a student gets only their own score. The questions, their answers, the solutions and the ranks come out then. That holds for hidden contests too.
- A test is taken like one on paper: any question, in any order. The app sends only new and changed answers (`changes`, by question). In number sense an answer that was entered stays, as with a pen, and the server refuses to change it. In general math any answer can change until the end (`withChanges` in `handler.ts`; the app has the same rule in `lib/tournament/paper.ts`). A test open on two devices keeps the answers of both.
- A review has the solutions of all questions, not only of the misses (the owner's wish, December 2026), and how long each question took. The app counts those `seconds` and sends all of them with every save. They change no score, so nonsense is ignored, never refused.
- `build.ts` has the rules for a good test: easy to hard, no multiple choice (a question that needs its choices is left out), no question twice, and the same or similar tricks well apart. It also keeps a test different from the last four of its level: no trick at the same question number, and no question again. The private table `trick_versions` splits each trick into versions, such as easy and hard, and says which questions of an elementary or middle school test each one suits. In general math a part of a trick comes once at most, and in number sense twice, far apart, and no sentence comes twice with other numbers. The kinds in `NARROW_KINDS` have a limit, so a new trick about one of those ideas needs exactly that `kind`.
- The columns `middle_chance`, `elementary_chance`, `math_chance` and `elementary_math_chance` of `trick_versions` say how often a version is asked in each type of test, so that a test has about as many percents, sums or equations as real tests do. They were fitted all together with the private tools `mix.py` and `fit.ts`, so run those again after adding a trick or a season's tests. A version without a chance counts as 100, the usual one. Before December 26, 2026 every trick was about equally likely, which gave too many sums of sequences and too few equations.
- **Questions without a page** (December 2026): some questions have a solution, but no trick to learn. Each is a hidden row in `mathgen_models` with rows in `trick_versions`. A test names it `warmup`, so nothing links to it, and only `made` says what made it. A row that must not be asked yet has no row in `trick_versions`.
- A trick can also have parts that only tests ask, such as harder problems: hidden rows of their own, which `trick_versions` names in `parts` beside the trick. They go by the trick's title and use their own ways to solve, though the trick's quizzes don't have them.
- `estimate.ts` makes the estimates, for each level its own. An elementary test asks only those that a child can round in the head.
- **Questions with a drawing** (the owner's wish, December 27, 2026): a trick draws with `@draw` and says in words what can be seen with `@drawing`, both with the numbers of the problem. The top of `problems/figure.ts` has all it can draw. Only general math tests ask them, at most `MOST_DRAWN` each and well apart (`build.ts`). The app draws them itself (`lib/figure` in `numblitz-app`). An app that doesn't say that it can (`figures` in its request) gets tests without them, and a refusal where a test has them already, before its clock starts. A new kind of thing to draw needs a higher `FIGURES` here and in the app, and the app must be out first.
- `fractions.ts` makes plain questions such as 3/4 × 8/15 or 60 ÷ 2.5. They need no trick, so like the warm-ups they have no page.
- The places follow the newest TMSCA tests, which change every season. Compare them each season. A new trick needs rows there before a contest can ask it.
- `grade.ts` must accept the same answers as `lib/answers.ts` in `numblitz-app`. See "How answers are written".
- `progress.ts` works out the tricks a member should practice next, for the progress page: never more than five, so that the page stays short. A miss in a contest whose results are out, in a practice test, or in a quiz below 80%, puts a trick on the list. The next finished quiz or practice of that trick takes it off, whatever the score, and a miss is forgotten after 30 days. The list is never stored. A practice without a clock is a row in `scores` of the type `practice`, without its answers.
- A practice test, for members, is a row in `tournament_entries` without a contest. `build.ts` makes it when the student starts, different from their last four, and without any question of a contest whose results aren't out. Its misses count for the progress page like those of a contest. Only the latest 10 of each subject are kept for each student, and the oldest makes room only when it is a day old. Its date and score stay in the private table `practice_scores`, for the chart on the progress page (the owner's wish, December 2026). If that number changes, change the privacy policy too.
- General math is part of the competitions and a practice test for members, both in all grades (the owner's wish, December 27, 2026): `POST /practice` with `subject: "math"`, and `subject` in `tournament_entries`. It has 50 questions, 40 minutes and five choices, and gives 5 points for a right answer, takes 2 for a wrong one and nothing for a skipped one, like the TMSCA mathematics tests of 2026-27. Which problems it asks, and where, is the column `math` of `trick_versions`, and `elementary_math` for grades 3 to 5, whose test has the same length, time and points. Number sense tests never ask a row that has only those. `choices.ts` makes the wrong choices, from the steps where it can, so a trick without steps gets weaker ones. A trick can name better ones with `@wrong` (see `generator.ts`): do that where the question itself rules some out, such as more ducks than animals. It must not give the answer away by its look either: when all wrong choices are small slips from the answer, the answer is the one that all others resemble, so slip from a wrong choice too. It leaves out what the question rules out, such as a probability above 1. `evident.ts` knows when an answer has to be even, odd or a multiple of 5, and `alike.ts` learns from about 30 more problems of the same trick what all its answers have in common, such as their size or being squares, so a new trick needs no rule of its own there. A choice that a trick names may break this once. The wrong choices come in any order, because the first ones are the most likely mistakes. A problem that can't have five plausible choices isn't asked. The rule that nothing is multiple choice is for number sense. The database checks it too: the migration `keep_choices_out_of_number_sense` in `numblitz-app` refuses to save such a test.
- A competition is all the rows of `contests` that open at the same time, one for each test. Each week has number sense and general math, as the owner wished in December 2026 for the free competitions. `select private.set_competition_tests('2027-02-05', '{number_sense}')` chooses others for the competition that opens on that Friday, at least a week before. Both subjects have a test for grades 3 to 5 and one for grades 6 to 8, so there are four each week. The last start of general math is at 7:20 PM.
- `COMPETITIONS` in `mail.ts` names the subjects that a parent says yes to. A new subject must stand there before a child can take it, and parents who agreed to less must be asked first.
- `GET /contest` lists general math apart, in `math_contests`, because iPhone apps from before 2027 show one test for each competition. In general math a tie goes to the student with more right among the answers given, as at TMSCA.
- `plain.ts` works out warm-ups and estimates, which have no trick and so no code of their own. It shows steps only for those with a shortcut, such as × 25. Its `solutionsFor` gives the solutions for any question of a test. A printed test comes with the steps of all its questions, for the solutions, so a trick's new steps also reach old tests. A stored PDF is made again for that, see below.
- Tests to print (`GET` and `POST /contest/prints`): `build.ts` makes them, and their questions are saved in the private table `printed_tests`, never made again from a seed. They are number sense or general math (`subject`), each for elementary or middle school. A member can make 10 of them in a calendar month, in Texas time, whatever the subject. The switch `prints_locked` keeps them for members (the owner's wish, December 27, 2026), with free access for teachers. Everyone else gets the ready-made samples in `numblitz-app`, and can still open tests they made before. They never ask a question of a contest whose results aren't out. For 30 days they also avoid contests that are over, and new contests avoid printed tests, unless too few problems are left. The website draws the PDFs when the test is made, and `POST /contest/prints/files` stores them in the private table `printed_files`, so later downloads are the same file (the owner's wish, December 2026). When a trick's code or its row in `trick_steps` changes, the database deletes the stored keys and combined files with that trick, and the next download draws and stores them again. After correcting `plain.ts`, `steps.ts` or the drawing itself, delete them by hand: `delete from printed_files where file <> 'test'`.
- An account has one student. Students can be under 13, so US law (COPPA) decides much of this: a parent must say yes by email (`mail.ts`) before a child can compete. The email has a code, and entering it on the sign-up page is the yes. It also signs in, with an account made at that moment. A second email a day later, which the law asks for, has the link that deletes everything: the whole account, with its quiz scores. Asking for the list sends the ones that are due, and the database job `contest-chores` asks every hour.
- Anyone can also sign in with a code by email (`POST /code` without a name), as with Google or Apple. The first time, that makes an account without a student. One email address is always one account: Supabase joins Google, Apple and codes. A parent whose address belongs only to a child's sign-up gets into the child's account. Only Apple's "Hide My Email" makes a second account.
- NumBlitz is for grades 3 to 8 only (the owner's wish, December 2026): elementary tests are for 3 to 5, middle school tests for 6 to 8. `GRADES` in `handler.ts` and in `lib/tournament` of the app, and in the database `private.can_compete` and the checks on each column `grade`, all say so. iPhone apps up to 1.3.0 still offer other grades, and show our refusal.
- `POST /student` saves the name and grade of an account, in `profiles` and, after a sign-up, in `tournament_students` too (database function `save_student`). Each test keeps the grade it was taken in, and a changed grade gives no second test on the same day.
- Two more emails go to parents: a reminder from two days before a competition until the day before it, and a note when results are out, to students who took the test. The owner said yes to them on December 25, 2026, so they are on. The switch is a row in the database that no function, job or migration changes. The migration `add_competition_mail` in `numblitz-app` has it, with the rules for who gets what and the SQL line that turns them off.
- To test them, use a hidden contest, which reaches only its testers, with accounts at Resend's test addresses (`…@resend.dev`). Settle a competition's hours two days before it: a reminder isn't corrected.
- Each goes out once, at most 40 a day (`most_a_day` in the switch), so that codes always have at least 60. That is enough to remind about 80 families. With more, those who signed up last get none, unless the owner pays for Resend.
- `POST /contest/mail` sends what is due, and the hourly job `competition-mail` calls it. "Stop these emails" uses `mail_token`, which can't delete anything, unlike `token`.
- Resend's free plan sends 100 emails a day, until midnight UTC, and 10 a second. The second emails stop at 60 a day, so that codes can still go out.
- One internet connection can sign in 30 times at once, then once every 10 seconds (Supabase's `/auth/v1/verify`). The app waits for its turn by itself (`lib/patientFetch.ts`). Don't raise that limit: it also keeps people from guessing codes.
- A code and the name with it are deleted after a day, whenever the function is asked for the list, which `contest-chores` does.
- Members get their access from the function `membership`, below. `contest` only asks the database function `membership_of`.
- To families these are virtual competitions in number sense and general math. Students compete or take a test; they don't "play".
- Others see only "Maya P.", the grade and the score. Showing a full name would need a stronger proof that the parent agreed.
- `RESEND_API_KEY` is a key of Resend, which sends the emails from `numblitz.app`.

## The membership

`supabase/functions/membership` takes $10 a month for one student through Stripe, and gives free access. **Nobody can pay until the owner says yes.** The switches are in `private.membership_switch`, which no Edge Function can change. The migration `add_memberships` in `numblitz-app` explains them.

- Deploy it with `verify_jwt` off, because Stripe and the hourly job `membership-chores` send no key. It imports files of `contest` and `problems`, so deploy it after changing `contest/rest.ts` or `problems/retry.ts`.
- `STRIPE_SECRET_KEY` is a function secret. Only the owner enters it. With a test key no money moves, and only the `testers` can pay. With a real key only the switch lets people pay. The function makes the price, the page to cancel and the webhook at Stripe by itself, once for each key.
- What Stripe sends must have its signature, and is still only a hint: we ask Stripe itself before we change anything. The function makes the webhook by itself and keeps its secret in the private table `stripe_setup`. `membership-chores` makes a new one when Stripe has turned it off, or when `EVENTS` or `VERSION` in `stripe.ts` changed.
- `apple.ts` is for memberships that are bought in the iPhone app, which must sell what the website sells before it may open it (Apple's rule 3.1.3(b), and the owner's choice of December 27, 2026). No released app sells anything yet. The first version that does must say `ios-store` in the header `x-numblitz-app`, because `contest` counts no payment for apps that say `ios`.
- As with Stripe, what the app or a message from Apple says is only a hint: we ask Apple itself, and keep the purchase with the account that bought it, in the table `apple_purchases`. Its migration `take_purchases_from_the_app` in `numblitz-app` must be live before this function is.
- It needs the function secrets `APPLE_PURCHASES_ISSUER`, `APPLE_PURCHASES_KEY_ID` and `APPLE_PURCHASES_PRIVATE_KEY`, from an in-app purchase key in App Store Connect. Without them the app can't sell. Apple's messages go to `/membership/apple/notice` (version 2), which is entered there too. We can't end a payment at Apple: only the buyer can, in the iPhone's settings.
- A refund at Stripe doesn't end a membership, because we also refund months without competitions. To end it, cancel it there too.
- Families pay, change the card and cancel on Stripe's pages. We save no card number.
- A paid month counts 3 more days while a renewal is pending, and 7 days after a payment that failed. Canceling keeps the paid month. A deleted account and a dispute at the bank end the payments at once.
- Whoever pays has agreed to the terms first. We save when, and which version.
- Free access is a row in `membership_gifts` (by email, also before there is an account) or a code in `access_codes`. The owner gives both on `/membership/give`. Codes must be random, and never in git.
- Another plan, such as a yearly one, is one more line in `PLANS`. Changing the price keeps the old one for those who pay already, and the terms promise an email 30 days before.

## The tutor

`supabase/functions/tutor` guides a student through a problem with questions. It is for members (the owner's wish, December 28, 2026). The migration `open_tutor_to_members` in `numblitz-app` has the switch `is_open` and the rules for who gets in: `closed`, `member` (they aren't one), `permission` (a parent hasn't said yes) or `open`. The accounts named in `private.tutor_setup` always have it. In iPhone apps that sell nothing (`x-numblitz-app: ios`), a payment doesn't open it, as in `contest`.

- **How it teaches is private.** Those instructions are only in `private.tutor_setup`, never in this repo. A change there works at once, without a deploy.
- **A parent says yes first**, with a code from an email of its own (`permission.ts`), because the yes to competitions doesn't cover it. A day later a second email has the link that closes the tutor and deletes its chats and photos. When the tutor saves or shares more about a child, change the words there, the privacy policy, and `TERMS` with the number in `tutor_access_of`: then every parent is asked again.
- **It asks Claude straight from Anthropic** (`anthropic.ts`, function secret `ANTHROPIC_API_KEY`), whose rules allow services for children that keep to COPPA and say that it's an AI. Vercel's AI Gateway and Google forbid them, so never send a student's words there.
- It answers only math. To anything else it says nothing at all, not even that it can't answer (the owner's wish, December 27, 2026).
- `solve.ts` works a problem out twice in private before the tutor speaks, and checks it with the function `problems` where a trick fits. `teach.ts` writes the next words, and `answer.ts` stops them if they give the answer away before the student said it.
- **Few words, equations and drawings** (the owner's wish, December 27, 2026): about 15 words a message, which `teach.ts` checks, algebra on lines of its own, and a drawing wherever seeing helps.
- **Daily limits** (the owner's wish, December 28, 2026): messages for each account, dollars for all together, and dollars of their own for our tests (`/tutor/try` and `/tutor/ask`), so that these keep nobody out. The owner's Claude Max pays $100 a month, and without them the tutor stops, so the limits stay below that. `select * from private.tutor_spending order by day desc` shows what it costs. `costOf` in `anthropic.ts` has the prices of the models: add those of a new one.
- **One chat, one request** (the owner's wish, December 28, 2026): a problem or a concept. `sort.ts` sorts each message first. Something new, however similar, never reaches the tutor's words, also when the student insists or the problem is finished: they get a button for a new chat (`new_chat`), which carries the text and photo over. What the request needs stays, such as "what's a factorial?" for OCTOPUS. The messages in between have `elsewhere`, and the tutor never reads them.
- `nameChat` names a chat after exactly what was asked. Only the first replies can change that. A long chat goes to the model as its start and its end (`transcript` in `teach.ts`).
- **It only moves forward** (the owner's wish, the same day): what a student has understood, also by jumping ahead, is never asked again. Before it speaks, the model names what is `understood` and what is `missing`.
- **It teaches real math topics** (the owner's wishes, the same day): `solve.ts` plans each problem in private from its named theorem or topic, with algebra instead of trying numbers. The student finds the idea, and then the tutor names it and may link its page (`namesTopic` in `teach.ts`).
- **It judges the student's level**, first from the problem and then from the answers. Work below that level (`routine`) it shows as done, and it asks only about the idea that makes the problem hard (`challenge`).
- `check.ts` checks each step of the student beside the first draft, because a tutor with a plan takes a right but unusual step for a wrong one. Where the two disagree, the tutor looks again. That is one more question to the model for most messages. A draft with a fault is written once more, and `tells` decides whether a number that equals the answer really is the answer.
- The private evaluation set is in the project's files, not here. One check there changes by a third without any change to the tutor, so compare many cases.
- `drawing.ts` draws. The model names points and shapes in the lines of `@draw`, with colors and functions such as `square(a, b)` or `overlap(…)`, and the code works out every place and moves labels to free spots. `picture.ts` draws a new problem's own picture, also from a photo, and has the model correct a drawing that fails. The colors are only for the tutor: test questions don't use them.
- Two models are named in the table. `teacher` writes the tutor's words, and `model`, a cheap one, does all the work behind them. The owner chose the strong teacher for every problem (December 28, 2026), not one for each problem.
- To try it without the owner's account: `insert into private.tutor_passes default values returning id`, then `POST https://uhfwvrttwkpkezltxzpv.supabase.co/functions/v1/tutor/try` with the header `x-tutor-pass: <id>` (see `handler.ts`). A pass is good for a day. Tries are saved nowhere, but cost money and count for the day's limit.
- **Conversations and photos are kept** (the owner's wish, the same day): each in `tutor_chats`, with a name for the list, and a small copy of each photo in `tutor_photos`, about 1000 pixels wide and without the camera's data. The large photo goes only to the model. Nothing lets anyone delete one conversation. They go with the account, and one goes by deleting its row in `tutor_chats`, such as when a parent asks. The hourly job `tutor-chores` deletes students' photos after 30 days, as the privacy policy says.
- Deploy it with `verify_jwt` off, like the others: it checks the sign-in itself. It imports `contest/rest.ts`, `contest/mail.ts` and, from `problems`, `retry.ts`, `figure.ts`, `language.ts` and `number.ts`.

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

- This repo is public. Tests use made-up tricks: never add code from the `mathgen_models` table.
- `src/mathgen/` evaluates the problem code stored in the `mathgen_models` table.
- `/admin` edits tricks, has no login, and loads only when `ENVIRONMENT=dev`. Never turn it on in production.
- The Python server uses the Supabase service key, which bypasses all access rules. Never commit it.
- Branch `wip/pdf-tests` is an unfinished PDF test generator. Don't merge it as is.
