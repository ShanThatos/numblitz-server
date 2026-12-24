# NumBlitz server

The problem engines behind [NumBlitz](https://numblitz.shanthatos.dev), a mental math practice app. They run a small language, designed for this project, which describes a math trick in a few lines and produces endless problems that fit it.

![Trick editor with a six-line trick, a live preview of generated problems and an explanation editor](docs/trick-editor.png)

*The trick editor, showing a made-up trick from this repo's tests. Problems below the code update as you type.*

> NumBlitz normally generates problems with the TypeScript engine in [`supabase/functions/problems`](supabase/functions/problems). The original Python server ran on a Raspberry Pi until December 2026, and is now the reference that the tests compare it with. NumBlitz's own tricks are stored in its database, not here.

## The trick language

Random numbers alone make poor practice. A trick for multiplying mixed numbers needs fractions that work out neatly, and answers in the form a contest expects. Each trick controls which numbers it picks and how they look:

```
@var p = choice([w + 1 / 2 for w in range(1, 9) if w % 3])
@var q = choice([w + 1 / 3 for w in range(1, 9) if w % 2])
@condition is_improper(p, q, p * q)
@question {p:mixed} \times {q:mixed}
@answer {p*q:mixed}
@key ["mixed", sorted([p, q])]
```

One result:

$$5\tfrac{1}{2} \times 3\tfrac{1}{3} = 18\tfrac{1}{3}$$

| Line | What it does |
|---|---|
| `@var` | Picks or calculates a value |
| `@condition` | Starts again with new numbers unless this is true |
| `@question`, `@textquestion` | Adds a wording, as math or as text. One is picked at random |
| `@answer` | Sets the answer |
| `@units` | Sets the label shown beside the answer |
| `@choices`, `@numchoices`, `@order` | Set up multiple choice |
| `@key` | Identifies a problem, so that a quiz avoids repeats such as 3 × 4 and 4 × 3 |
| `@group` | Mixes problems from several tricks |

## How the engine works

- **Exact arithmetic.** Every number in a trick becomes an exact fraction before the code runs, by rewriting Python's syntax tree. `1 / 3` stays one third, so answers never have rounding errors.
- **Numbers that format themselves.** `{x:mixed}`, `{x:fraction}` and `{x:decimal:r}` turn the same value into LaTeX for a mixed number, a fraction or a repeating decimal.
- **Answer types.** The engine recognizes whole numbers, decimals, fractions and mixed numbers, so the app can show the right answer boxes.
- **Trusted code only.** The Python engine evaluates tricks as Python, so only the site's owner can write them. The editor loads only in development.

There are two versions of the engine, and the tests check that both make the same problems from the same random numbers:

- **Python**, in [`src/mathgen`](src/mathgen): the original, about 800 lines.
- **TypeScript**, in [`supabase/functions/problems`](supabase/functions/problems): runs as a Supabase Edge Function. It has its own parser for the trick language, so a trick can only do math.

## API

`GET /api/generate/model/{trick}?amount=3`

```json
{
  "problems": [
    {
      "name": "test_multiply_mixed",
      "question": "$5\\frac{1}{2} \\times 3\\frac{1}{3}$",
      "choices": null,
      "answer": "$18\\frac{1}{3}$",
      "format": "mixed",
      "units": "(mixed number)",
      "rtl": false
    }
  ]
}
```

`GET /api/version` shows which commit is running, and which one it would roll back to.

## Deploying to a Raspberry Pi

The Python server was built to run on a Pi in a remote location. [PiCtrl](https://github.com/ShanThatos/pictrl) watches this repo and redeploys whenever `main` changes. The Pi is hard to reach in person, so [`launch.py`](launch.py) protects it from bad updates:

1. It installs and starts the new version, then checks that it can generate problems.
2. If that works, it saves a copy.
3. If not, it goes back to the last saved copy.

The tests deploy good and broken versions to check this, on the same type of processor as the Pi.

## Run it locally

You need Python 3.12. The tests use a stand-in database and need no account:

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
python -m pytest
deno test --allow-run --allow-env supabase/tests   # the TypeScript engine; needs Deno
```

To run the server and trick editor, set `ENVIRONMENT=dev`, `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` for a Supabase project of your own with the `mathgen_models` and `mathgen_categories` tables. Then run `python launch.py`.

**Built with** Python, FastAPI, Pydantic and Supabase. The editor uses HTMX, Tailwind CSS, Monaco, KaTeX and Quill.

## Credits

Created by [Shanth Koka](https://github.com/ShanThatos), who designed the trick language and built the engine, API and editor. The tests and automatic rollback were added in December 2026 with [Claude](https://claude.com/claude-code).

The app is in [numblitz-app](https://github.com/ShanThatos/numblitz-app).
