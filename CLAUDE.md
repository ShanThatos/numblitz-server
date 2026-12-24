# NumBlitz server

Generates math problems for the NumBlitz app, in two ways:

- `supabase/functions/problems`: the main one, a Supabase Edge Function in TypeScript.
- `src/`: **the backup**, a FastAPI service on a Raspberry Pi. The app uses it only if the Edge Function stops answering.

Read `CLAUDE.md` in `numblitz-app` for the whole system, what you may do alone, and the rules. They apply here too.

## The Edge Function

- **Merging does not deploy it.** After merging, deploy with the Supabase connector: function `problems`, entrypoint `index.ts`, `verify_jwt` off because installed apps send no key. Then take a quiz on the live site.
- `/search` finds the tricks that work on a typed problem. `question.ts` reads the text and `search.ts` applies each trick's rules. The rules are private: they are in the table `trick_search`, never in this repo.
- Always change it here first, so that this repo matches what is live.
- Both engines must understand the same tricks. `supabase/tests` checks that they make the same problems.
- To run its tests: `deno test --allow-run --allow-env supabase/tests`, with the packages from `requirements-dev.txt` installed.

## Merging to `main` is a production deploy of the backup

A Raspberry Pi in a remote location runs this repo through [`pictrl`](https://github.com/ShanThatos/pictrl). It checks `main` every 2 minutes. When `main` changes, it deletes its copy, clones again, installs `requirements.txt` (left empty on purpose) and starts `python launch.py`. It also reboots every night at 2:00 Pi time, which does the same.

- **Rollback:** `launch.py` installs `requirements-server.txt`, starts the new version and checks that it generates problems. If that works, it saves a copy in `~/.numblitz-server/last-good`. If not, it runs the saved copy until `main` changes or the Pi reboots.
- **Not covered by the rollback:** a mistake in `launch.py` or `requirements.txt`, a failed clone, and wrong answers. The first deploy of the rollback also has no saved copy to return to.
- `/api/version` shows the running commit. `rolled_back_from` is set when an update was rejected. `saved` is the version a bad update would roll back to.
- **Keep this repo public.** The owner links to it, and the Pi clones without signing in, so making the repo private stops the API at its next update.
- Nobody can easily reach the Pi. Avoid heavy dependencies and anything that needs system packages.
- The Pi must be running Python 3.12: `pictrl` needs 3.12 or later, and the pinned `httptools` does not build on 3.13.

## Before merging

1. Wait for the checks on the pull request. They install everything on ARM64 Linux, check generated answers, and deploy good and broken versions to test the rollback.
2. If you change a function that tricks use, also generate problems for the tricks that use it. The tests cover only the made-up tricks in `tests/tricks.py`.
3. If dependencies change, edit `requirements-server.txt` and confirm each one has a prebuilt package for Linux ARM64.

To run the tests: `pip install -r requirements-dev.txt`, then `python -m pytest`.

## After merging

Within 10 minutes, check that these work. If any fails, revert the merge straight away.

- https://numblitz00.shanthatos.dev/api/
- https://numblitz00.shanthatos.dev/api/version shows the merged commit, with `rolled_back_from` empty and `saved` equal to `commit`
- `https://numblitz00.shanthatos.dev/api/generate/model/<model name>?amount=3`

## Notes

- This repo is public. Tests use made-up tricks: never add code from the `mathgen_models` table.
- `src/mathgen/` evaluates the problem code stored in the `mathgen_models` table.
- `/admin` edits tricks, has no login, and loads only when `ENVIRONMENT=dev`. Never turn it on in production.
- The server uses the Supabase service key, which bypasses all access rules. It lives only on the Pi.
- Branch `wip/pdf-tests` is an unfinished PDF test generator. Don't merge it as is: it adds Playwright, which needs a browser, and starts 10 workers on the Pi.
