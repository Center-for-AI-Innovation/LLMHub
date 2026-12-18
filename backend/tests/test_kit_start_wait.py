"""Delta kit: how ``llmhub start`` waits for the backend.

Runs the real kit (``infra/delta/llmhub start --profile staging``) against a
fake backend and frontend in a temporary deployment, so nothing here needs the
service VM, Slurm or PostgreSQL.
"""

import os
import socket
import subprocess
import sys
import time
from pathlib import Path

import pytest

KIT = Path(__file__).resolve().parents[2] / "infra" / "delta"

# Stands in for uvicorn (backend) and next (frontend): logs a line, waits
# FAKE_<NAME>_DELAY seconds, then serves 200, or exits if FAKE_<NAME>_CRASH.
FAKE_SERVER = """#!{python}
import http.server, json, os, sys, time
name = os.path.basename(sys.argv[0]).upper()
args = sys.argv[1:]
port = int(args[args.index("--port" if "--port" in args else "-p") + 1])
print("fake server starting", flush=True)
time.sleep(float(os.environ.get(f"FAKE_{{name}}_DELAY", "0")))
if os.environ.get(f"FAKE_{{name}}_CRASH"):
    print("fake server: boom", flush=True)
    sys.exit(3)
POOL = [{{"resourceType": "GPU", "resourceName": "default", "totalCount": 4}}]


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps(POOL if self.path.startswith("/api/resources") else {{}})
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body.encode())

    def log_message(self, *args):
        pass


print("fake server ready", flush=True)
http.server.HTTPServer(("127.0.0.1", port), Handler).serve_forever()
"""


def _free_ports(n: int) -> list:
    """n distinct free ports: each socket stays bound until all are chosen."""
    socks = [socket.socket() for _ in range(n)]
    try:
        for s in socks:
            s.bind(("127.0.0.1", 0))
        return [s.getsockname()[1] for s in socks]
    finally:
        for s in socks:
            s.close()


# curl honours these even for 127.0.0.1, which would send the kit's probes away.
PROXY_VARS = ("http_proxy", "https_proxy", "all_proxy", "no_proxy")


class Stack:
    """A staging deployment of fakes under ``root``, driven through the kit."""

    def __init__(self, root: Path):
        self.root = root
        deploy, local = root / "deploy", root / "local"
        backend = deploy / "LLMHub" / "backend"
        frontend = local / "frontend"
        venv_bin = deploy / "venv" / "bin"
        next_bin = frontend / "node_modules" / ".bin"
        self.log = deploy / "logs" / "backend.log"
        self.run_dir = deploy / "run"  # deploy makes it; start expects it
        for d in (backend, frontend / ".next", next_bin, venv_bin, deploy / "logs"):
            d.mkdir(parents=True, exist_ok=True)
        self.run_dir.mkdir()
        (backend / ".env").write_text("")
        (frontend / ".env").write_text("")
        (frontend / ".next" / "BUILD_ID").write_text("test\n")
        server = FAKE_SERVER.format(python=sys.executable)
        for exe in (venv_bin / "uvicorn", next_bin / "next"):
            exe.write_text(server)
            exe.chmod(0o755)
        (venv_bin / "python").symlink_to(sys.executable)
        backend_port, frontend_port = _free_ports(2)
        host = subprocess.run(
            ["hostname", "-s"], capture_output=True, text=True, check=True
        ).stdout.strip()
        self.env = {
            k: v
            for k, v in os.environ.items()
            if not k.startswith("LLMHUB_") and k.lower() not in PROXY_VARS
        }
        self.env.update(
            LLMHUB_CLUSTER="delta",
            LLMHUB_VM_HOST=host,
            LLMHUB_DEPLOY_ROOT=str(deploy),
            LLMHUB_LOCAL_ROOT=str(local),
            LLMHUB_PG_MODE="external",
            LLMHUB_EXECUTION_MODE="direct",
            LLMHUB_BACKEND_PORT_STAGING=str(backend_port),
            LLMHUB_FRONTEND_PORT_STAGING=str(frontend_port),
            LLMHUB_BACKEND_PROGRESS_EVERY="1",
        )

    def kit(self, *args: str) -> subprocess.CompletedProcess:
        return subprocess.run(
            ["bash", str(KIT / "llmhub"), *args, "--profile", "staging"],
            env=self.env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            timeout=120,
        )

    def pid(self, name: str) -> str:
        return (self.run_dir / f"{name}.pid").read_text().strip()

    def stop(self) -> None:
        # Read first: stop deletes a pidfile it cannot match to this stack.
        pids = [f.read_text().strip() for f in self.run_dir.glob("*.pid")]
        self.kit("stop")
        for pid in pids:  # whatever stop missed
            try:
                os.killpg(int(pid), 9)
            except (OSError, ValueError):
                pass


@pytest.fixture
def stack(tmp_path):
    # Resolved: the kit tells its own processes by their /proc cwd, a real path.
    s = Stack(tmp_path.resolve())
    yield s
    s.stop()


def test_a_slow_start_is_waited_out_with_progress(stack):
    stack.env["FAKE_UVICORN_DELAY"] = "5"
    result = stack.kit("start")
    assert result.returncode == 0, result.stdout
    assert "still starting after" in result.stdout
    assert "last log line: fake server starting" in result.stdout
    assert "backend healthy" in result.stdout
    assert "frontend up" in result.stdout


def test_a_timeout_says_what_is_running_and_start_finishes_it(stack):
    # A restart appends the stopped process's shutdown just before the new
    # start's first line; the failure must not show it.
    stack.log.write_text(
        "INFO:     Shutting down\nINFO:     Finished server process [1]\n"
    )
    stack.env.update(
        FAKE_UVICORN_DELAY="8",
        LLMHUB_BACKEND_START_TIMEOUT="3",
        LLMHUB_BACKEND_PROGRESS_EVERY="600",  # the excerpt alone must show the log
    )
    result = stack.kit("start")
    out = result.stdout
    assert result.returncode == 1, out
    assert "still running, NOT stopped" in out
    assert "\n    fake server starting\n" in out  # this start's log, indented
    assert "Shutting down" not in out
    assert "./llmhub start --profile staging" in out
    assert "frontend up" not in out

    # Run at once, as an operator would: start keeps the backend, waits for
    # it to answer, then starts the frontend.
    pid = stack.pid("backend")
    stack.env["LLMHUB_BACKEND_START_TIMEOUT"] = "60"
    again = stack.kit("start")
    assert again.returncode == 0, again.stdout
    assert f"backend already running (pid {pid})" in again.stdout
    assert "has not answered /api/health yet" in again.stdout
    assert "backend healthy" in again.stdout
    assert "frontend up" in again.stdout


def test_a_backend_that_exits_ends_the_wait_at_once(stack):
    stack.env.update(
        FAKE_UVICORN_DELAY="1",
        FAKE_UVICORN_CRASH="1",
        LLMHUB_BACKEND_START_TIMEOUT="120",
    )
    started = time.monotonic()
    result = stack.kit("start")
    assert result.returncode == 1, result.stdout
    assert time.monotonic() - started < 30
    assert "backend exited before answering /api/health" in result.stdout
    assert "fake server: boom" in result.stdout
    assert "frontend up" not in result.stdout


def test_a_deploy_root_behind_a_symlink_still_starts(stack):
    # The kit's alive() compares /proc cwd, a real path, with the root as
    # written; the wait must not mistake that mismatch for an exit. (stop has
    # the same blind spot, so the fixture's kill-by-pid ends this backend.)
    link = stack.root / "deploy-link"
    link.symlink_to(stack.root / "deploy")
    stack.env.update(LLMHUB_DEPLOY_ROOT=str(link), FAKE_UVICORN_DELAY="2")
    result = stack.kit("start")
    assert result.returncode == 0, result.stdout
    assert "backend healthy" in result.stdout


def test_a_timeout_that_is_not_whole_seconds_is_refused(stack):
    stack.env["LLMHUB_BACKEND_START_TIMEOUT"] = "5m"
    result = stack.kit("start")
    assert result.returncode == 1, result.stdout
    assert "must be a whole number of seconds, not '5m'" in result.stdout
    assert not (stack.run_dir / "backend.pid").exists()
    assert stack.kit("stop").returncode == 0  # commands that never wait still run
