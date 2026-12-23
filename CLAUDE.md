# NumBlitz server

FastAPI service that generates math problems for the NumBlitz app. Read `CLAUDE.md` in `numblitz-app` for the whole system, what you may do alone, and the rules. They apply here too.

## Merging to `main` is a production deploy

A Raspberry Pi in a remote location runs this repo through `pictrl`. It checks `main` every 2 minutes. When `main` changes, it deletes its copy, clones again, reinstalls `requirements.txt` and starts `python launch.py`.

- **There is no rollback.** If the install or start fails, the API stays down and retries every 2 minutes until `main` is fixed.
- **Keep this repo public** until the Pi has its own GitHub access. It clones without signing in, so making the repo private stops the API at its next update.
- Nobody can easily reach the Pi. Avoid heavy dependencies and anything that needs system packages.
- The Pi's Python version is unknown. The code needs 3.12 or later.

## Before merging

1. Install `requirements.txt` in a clean environment and start the server.
2. Generate problems for several models and check the answers.
3. If dependencies change, confirm each one has a prebuilt package for Linux ARM64.

## After merging

Within 10 minutes, check that these work. If either fails, revert the merge straight away.

- https://numblitz00.shanthatos.dev/api/
- `https://numblitz00.shanthatos.dev/api/generate/model/<model name>?amount=3`

## Notes

- `src/mathgen/` evaluates the problem code stored in the `mathgen_models` table.
- `/admin` edits tricks, has no login, and loads only when `ENVIRONMENT=dev`. Never turn it on in production.
- The server uses the Supabase service key, which bypasses all access rules. It lives only on the Pi.
- Branch `wip/pdf-tests` is an unfinished PDF test generator. Don't merge it as is: it adds Playwright, which needs a browser, and starts 10 workers on the Pi.
- There are no automated tests or CI yet.
