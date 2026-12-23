"""Deploys good and bad versions the way the Pi does, and checks what ends up running.

Each deploy clones a repo, makes a .venv, installs requirements.txt and runs launch.py,
like pictrl does. Packages come from the environment running the tests, to stay fast.
"""

import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import sysconfig
import time
import urllib.request
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent

pytestmark = pytest.mark.skipif(os.name == "nt", reason="the Pi runs Linux")


class Pi:
    def __init__(self, tmp_path):
        self.origin = tmp_path / "origin"
        self.source = tmp_path / "source"
        self.state = tmp_path / "state"
        self.log = tmp_path / "log"
        self.process = None
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            self.port = s.getsockname()[1]
        self.origin.mkdir()
        shutil.copytree(REPO / "src", self.origin / "src", ignore=shutil.ignore_patterns("__pycache__"))
        for name in ("launch.py", "requirements.txt"):
            shutil.copy(REPO / name, self.origin)
        (self.origin / "requirements-server.txt").write_text("")
        self.git("init", "-q")

    def git(self, *args):
        identity = ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"]
        return subprocess.check_output(["git", *identity, *args], cwd=self.origin, text=True).strip()

    def commit(self, path=None, text=""):
        if path:
            (self.origin / path).write_text(text)
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", "change")
        return self.git("rev-parse", "HEAD")

    def deploy(self, **env):
        self.stop()
        shutil.rmtree(self.source, ignore_errors=True)
        subprocess.run(["git", "clone", "-q", self.origin, self.source], check=True)
        subprocess.run([sys.executable, "-m", "venv", self.source / ".venv"], check=True)
        python = self.source / ".venv/bin/python"
        subprocess.run([python, "-m", "pip", "install", "-q", "-r", self.source / "requirements.txt"], check=True)
        packages = next((self.source / ".venv/lib").glob("python*/site-packages"))
        (packages / "test-env.pth").write_text(sysconfig.get_path("purelib"))
        env = os.environ | {
            "PORT": str(self.port),
            "NUMBLITZ_STATE_DIR": str(self.state),
            "NUMBLITZ_START_TIMEOUT": "30",
            "NUMBLITZ_GENERATE_TIMEOUT": "3",
            "NUMBLITZ_RETRY_DELAY": "1",
        } | env
        with self.log.open("a") as log:
            self.process = subprocess.Popen(
                [python, "launch.py"], cwd=self.source, env=env, stdout=log, stderr=log, start_new_session=True
            )

    def stop(self):
        # pictrl kills the whole process tree without warning.
        if self.process:
            os.killpg(self.process.pid, signal.SIGKILL)
            self.process.wait()
            self.process = None

    def wait_for(self, commit, rolled_back_from=None, saved=None):
        expected = {"commit": commit, "rolled_back_from": rolled_back_from}
        if saved:
            expected["saved"] = saved
        got = None
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/api/version", timeout=5) as r:
                    got = json.load(r)
            except OSError:
                got = None
            if got and expected.items() <= got.items():
                return
            time.sleep(0.2)
        pytest.fail(f"wanted {expected}, got {got}, saved {self.saved()}\n{self.log.read_text()}")

    def saved(self):
        try:
            return (self.state / "last-good/COMMIT").read_text()
        except OSError:
            return None


@pytest.fixture
def pi(tmp_path):
    pi = Pi(tmp_path)
    yield pi
    pi.stop()


BAD_UPDATES = {
    "crashes on start": ("src/main.py", "raise RuntimeError('bad update')"),
    "cannot generate": ("src/utils/mathgen.py", "async def collect_models(*_):\n    raise ValueError\n"),
    "cannot install": ("requirements-server.txt", "./does-not-exist"),
}


@pytest.mark.parametrize("path, text", BAD_UPDATES.values(), ids=BAD_UPDATES.keys())
def test_bad_update_rolls_back_and_a_fix_goes_live(pi, path, text):
    good = pi.commit()
    pi.deploy()
    pi.wait_for(good, saved=good)

    original = (pi.origin / path).read_text()
    bad = pi.commit(path, text)
    pi.deploy()
    pi.wait_for(good, rolled_back_from=bad, saved=good)

    fixed = pi.commit(path, original)
    pi.deploy()
    pi.wait_for(fixed, saved=fixed)


def test_restart_of_a_saved_version_needs_no_install(pi):
    good = pi.commit()
    pi.deploy()
    pi.wait_for(good, saved=good)
    pi.deploy(PIP_NO_INDEX="1", PIP_REQUIRE_VIRTUALENV="broken")
    pi.wait_for(good)
    assert f"Starting {good[:7]} from {pi.state}" in pi.log.read_text()


def test_database_outage_keeps_the_new_version_running(pi):
    commit = pi.commit()
    pi.deploy(SUPABASE_URL="http://127.0.0.1:9")
    pi.wait_for(commit)
    time.sleep(4)
    pi.wait_for(commit)
    assert pi.saved() is None


def test_crashed_server_is_restarted(pi):
    commit = pi.commit()
    pi.deploy()
    pi.wait_for(commit, saved=commit)
    subprocess.run(["pkill", "-9", "-P", str(pi.process.pid)], check=True)
    pi.wait_for(commit)
