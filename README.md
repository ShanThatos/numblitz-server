# NumBlitz server

The problem engine and server functions behind [NumBlitz](https://numblitz.app), a competition math app for grades 3 to 8. The engine runs a small language, designed for this project, in which a few lines describe a math trick. From those lines it makes endless problems and solves each one step by step.

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/ShanThatos/numblitz-app/main/docs/quiz.png" width="250" alt="A quiz question in the NumBlitz app, with a clock and keys for the answer"></td>
    <td><img src="https://raw.githubusercontent.com/ShanThatos/numblitz-app/main/docs/topic.png" width="250" alt="A topic in the NumBlitz app, with a drawing of how its trick works"></td>
  </tr>
  <tr align="center">
    <td>A problem from the engine</td>
    <td>The topic it belongs to</td>
  </tr>
</table>

## One trick, endless problems

Random numbers alone make poor practice. Multiplying mixed numbers needs fractions that work out neatly, and an answer in the form that a contest expects. So each trick controls which numbers it picks, how they look and how its problems are solved:

```
@var a = choice([w + 1 / 2 for w in range(1, 9) if w % 3])
@var b = choice([w + 1 / 3 for w in range(1, 9) if w % 2])
@question {a:mixed} \times {b:mixed}
@units (mixed number)
@key ["mixed", sorted([a, b])]

@read times(any a, any b)
@condition is_improper(a, b, a * b)
@answer {a * b:mixed}

@way
@step Write both as improper fractions.
@math ${a:mixed} \times {b:mixed} = {a:fraction} \times {b:fraction}$
@step Multiply the tops, and multiply the bottoms.
@math ${a:fraction} \times {b:fraction} = \frac{{{a.num * b.num}}}{{{a.den * b.den}}}$
@step Write the answer as a mixed number.
@math $\frac{{{a.num * b.num}}}{{{a.den * b.den}}} = {a * b:mixed}$
```

One of its problems:

$$5\tfrac{1}{2} \times 1\tfrac{1}{3} = 7\tfrac{1}{3}$$

And the solution that a student sees after missing it:

1. Write both as improper fractions. $\quad 5\tfrac{1}{2} \times 1\tfrac{1}{3} = \tfrac{11}{2} \times \tfrac{4}{3}$
2. Multiply the tops, and multiply the bottoms. $\quad \tfrac{11}{2} \times \tfrac{4}{3} = \tfrac{44}{6}$
3. Write the answer as a mixed number. $\quad \tfrac{44}{6} = 7\tfrac{1}{3}$

| Line | What it does |
|---|---|
| `@var` | Picks or calculates a value |
| `@condition` | Starts again with new numbers unless this is true |
| `@question`, `@textquestion` | Adds a wording, as math or as text. One is picked at random |
| `@key` | Identifies a problem, so that a quiz avoids repeats such as 3 × 4 and 4 × 3 |
| `@read` | Names the numbers, and finds them in a problem that somebody typed |
| `@answer`, `@units` | Set the answer, and the label beside it |
| `@way`, `@step`, `@math` | Say how to solve it. A trick can have several ways, for different numbers |
| `@draw`, `@drawing` | Make a drawing that fits the numbers, such as a triangle or a clock |
| `@choices`, `@order` | Set up multiple choice |
| `@group` | Mixes problems from several tricks |

[TRICKS.md](supabase/functions/problems/TRICKS.md) explains the whole language. NumBlitz's own tricks are stored in its database, not here: the examples in this repo are made up.

## How the engine works

- **Exact arithmetic.** Every number is an exact fraction. `1 / 3` stays one third, so answers never have rounding errors.
- **Numbers that format themselves.** `{x:mixed}`, `{x:fraction}` and `{x:decimal:r}` turn the same value into LaTeX for a mixed number, a fraction or a repeating decimal.
- **A language of its own.** The engine has its own parser, so a trick can only do math. It can't reach the server, the network or JavaScript.
- **One description for both directions.** The lines that make a problem also solve it, and a solution is only shown if it leads to the right answer.
- **Search by problem.** Type 32 × 25, and it finds the tricks that work on it.
- **The easiest way.** It estimates how much work each way is in the head, and picks the easiest of several tricks for the same problem.

## What is in here

Everything runs as [Supabase Edge Functions](https://supabase.com/docs/guides/functions), in TypeScript:

| Function | What it does |
|---|---|
| [`problems`](supabase/functions/problems) | The engine: quizzes, solutions and search |
| [`contest`](supabase/functions/contest) | Weekly competitions, practice tests and tests to print |
| [`tutor`](supabase/functions/tutor) | An AI math tutor that guides with small questions and drawings |
| [`membership`](supabase/functions/membership) | The membership |
| [`tell-owner`](supabase/functions/tell-owner) | Emails to the owner |

## Try it

You need [Deno](https://deno.com). Nothing needs an account or a database:

```bash
deno run -A supabase/try-trick.ts supabase/example-trick.txt mixed
deno test --parallel --allow-env --allow-read supabase/tests
```

The first command makes 3,000 problems with the trick above, checks that each can be solved, and shows every kind of solution. Change the file, or write your own. The tests work out the answers again without the engine's own math, so that a mistake in it can't hide itself.

## History

The engine began in Python, with a FastAPI server and a trick editor with a live preview, on a Raspberry Pi in a remote location. [PiCtrl](https://github.com/ShanThatos/pictrl) kept it up to date. In December 2026 it moved to TypeScript and Supabase, where it learned to solve its problems. The [last version with the Python code](https://github.com/ShanThatos/numblitz-server/tree/949680a6d730f44ae3bcad6a2005ca8d13454525) is still in this repo's history.

## Credits

Created by [Shanth Koka](https://github.com/ShanThatos), who designed the trick language and built the original engine, API and editor. Since December 2026, Shanth has developed it with [Claude](https://claude.com/claude-code), whose work includes the TypeScript engine and the tests.

The app is in [numblitz-app](https://github.com/ShanThatos/numblitz-app).
