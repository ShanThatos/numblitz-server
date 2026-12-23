"""Starts the server, and falls back to the last working version if an update is bad.

On the Raspberry Pi, pictrl deletes its copy of this repo, clones `main`, creates a
new .venv, and runs `python launch.py` with PORT set. This file then:

1. installs requirements-server.txt and starts the new version
2. checks that it can really generate problems
3. if so, saves a copy (code and installed packages) outside the clone
4. if not, runs the saved copy until `main` changes again

Nothing can roll back a mistake in this file, so keep it small and use only the
standard library.
"""

import json
import os
import shutil
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STATE_DIR = Path(os.environ.get("NUMBLITZ_STATE_DIR") or Path.home() / ".numblitz-server")
GOOD_DIR = STATE_DIR / "last-good"
PORT = int(os.environ.get("PORT", 8000))
START_TIMEOUT = float(os.environ.get("NUMBLITZ_START_TIMEOUT", 180))
GENERATE_TIMEOUT = float(os.environ.get("NUMBLITZ_GENERATE_TIMEOUT", 120))
RETRY_DELAY = float(os.environ.get("NUMBLITZ_RETRY_DELAY", 60))
CHECK_MODEL = "multiplying_by_11"

DEAD, DEGRADED, HEALTHY = "dead", "degraded", "healthy"

server = None


def log(message):
    print(f"[launch] {message}", flush=True)


def venv_python(folder):
    return folder / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def current_commit():
    try:
        return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    except (OSError, subprocess.CalledProcessError):
        return "unknown"


def good_commit():
    try:
        return (GOOD_DIR / "COMMIT").read_text().strip()
    except OSError:
        return None


def install():
    command = [sys.executable, "-m", "pip", "install", "-r", str(ROOT / "requirements-server.txt")]
    for attempt in range(3):
        if attempt:
            time.sleep(RETRY_DELAY / 6)
        if subprocess.run(command, cwd=ROOT).returncode == 0:
            return True
    return False


def stop():
    global server
    if server and server.poll() is None:
        server.terminate()
        try:
            server.wait(10)
        except subprocess.TimeoutExpired:
            server.kill()
            server.wait()
    server = None


def start(folder, python, commit, rolled_back_from=""):
    """Start the server from a folder and report how well it works."""
    global server
    stop()
    log(f"Starting {commit[:7]} from {folder}")
    env = os.environ | {"NUMBLITZ_COMMIT": commit, "NUMBLITZ_ROLLED_BACK_FROM": rolled_back_from,
                        "NUMBLITZ_SAVED_COMMIT_FILE": str(GOOD_DIR / "COMMIT")}
    command = [str(python), "-m", "uvicorn", "main:app", "--app-dir", "src", "--host", "0.0.0.0", "--port", str(PORT)]
    try:
        server = subprocess.Popen(command, cwd=folder, env=env)
    except OSError as e:
        log(f"Could not start: {e}")
        return DEAD
    status = check()
    log(f"{commit[:7]} is {status}")
    return status


def get(path, timeout):
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}{path}", timeout=timeout) as response:
        return json.load(response)


def wait_until(test, timeout):
    deadline = time.monotonic() + timeout
    while server.poll() is None:
        try:
            if test():
                return True
        except (OSError, ValueError) as e:
            error = e
        else:
            error = "unexpected response"
        if time.monotonic() > deadline:
            log(f"Check failed: {error}")
            return False
        time.sleep(1)
    log(f"Server exited with code {server.returncode}")
    return False


def can_generate():
    try:
        problems = get(f"/api/generate/model/{CHECK_MODEL}?amount=3", 30)["problems"]
    except urllib.error.HTTPError as e:
        # The trick was renamed or removed. The server and database still answered.
        return e.code == 404
    except KeyError:
        return False
    return len(problems) == 3 and all(p.get("question") and p.get("answer") for p in problems)


def check():
    if not wait_until(lambda: get("/api/", 10), START_TIMEOUT):
        return DEAD
    if wait_until(can_generate, GENERATE_TIMEOUT):
        return HEALTHY
    return DEAD if server.poll() is not None else DEGRADED


def save_good(commit):
    """Copy this version aside. Running without a copy is better than not running."""
    new = STATE_DIR / "new"
    old = STATE_DIR / "old"
    try:
        for leftover in (new, old):
            shutil.rmtree(leftover, ignore_errors=True)
        new.mkdir(parents=True)
        shutil.copytree(ROOT / "src", new / "src", ignore=shutil.ignore_patterns("__pycache__"))
        shutil.copytree(ROOT / ".venv", new / ".venv", symlinks=True)
        (new / "COMMIT").write_text(commit)
        if hasattr(os, "sync"):
            os.sync()
        if GOOD_DIR.exists():
            GOOD_DIR.rename(old)
        new.rename(GOOD_DIR)
        shutil.rmtree(old, ignore_errors=True)
        log(f"Saved {commit[:7]} as the last working version")
    except OSError as e:
        log(f"Could not save a working copy: {e}")


def run_best_version():
    """Leave the best available version running. Returns False if none starts."""
    commit = current_commit()
    good = good_commit()

    # Same version as the saved copy: no install needed, so PyPI can be down.
    if good == commit and start(GOOD_DIR, venv_python(GOOD_DIR), commit) != DEAD:
        return True

    installed = install()
    status = start(ROOT, sys.executable, commit) if installed else DEAD
    if status == HEALTHY:
        if (ROOT / ".venv").exists():
            save_good(commit)
        return True

    if good and good != commit:
        log(f"Update {commit[:7]} is bad. Rolling back to {good[:7]}")
        if start(GOOD_DIR, venv_python(GOOD_DIR), good, rolled_back_from=commit) != DEAD:
            return True
        status = start(ROOT, sys.executable, commit) if installed else DEAD

    return status != DEAD


def supervise():
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    # If a power cut hit between the two renames in save_good, finish the swap.
    old = STATE_DIR / "old"
    if not GOOD_DIR.exists() and old.exists():
        old.rename(GOOD_DIR)
    try:
        while True:
            if run_best_version():
                server.wait()
                log(f"Server stopped with code {server.returncode}. Restarting")
                time.sleep(RETRY_DELAY / 6)
            else:
                log(f"No version starts. Trying again in {RETRY_DELAY:.0f} seconds")
                time.sleep(RETRY_DELAY)
    finally:
        stop()


if __name__ == "__main__":
    if "tex2image" in sys.argv:
        args = sys.argv.copy()[1:]
        args.remove("tex2image")
        subprocess.run(f"python -m src.scripts.tex2image {" ".join(args)}", shell=True)
    elif "categories" in sys.argv:
        subprocess.run("cd src && python -m scripts.upsert_categories", shell=True)
    elif os.environ.get("ENVIRONMENT") == "dev":
        import uvicorn
        uvicorn.run("main:app", app_dir="src", host="0.0.0.0", port=PORT, reload=True)
    else:
        supervise()
