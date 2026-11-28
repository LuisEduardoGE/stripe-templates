"""`make run`: FastAPI on :8000 and the Vite dev server on :5173, together. Ctrl+C stops both.

Open http://localhost:5173. Vite proxies /api to FastAPI, so the browser sees one origin. That origin
is the Vite one, so the API's BASE_URL (checked by the same-origin guard) is set to it for the
uvicorn child, unless BASE_URL is already set in your shell. Values in .env never override it.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from collections.abc import Mapping
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
API_PORT = 8000
VITE_ORIGIN = "http://localhost:5173"


def api_env(environ: Mapping[str, str]) -> dict[str, str]:
    env = dict(environ)
    env.setdefault("BASE_URL", VITE_ORIGIN)
    return env


def commands(python: str, npm: str) -> tuple[list[str], list[str]]:
    api = [
        python,
        "-m",
        "uvicorn",
        "app.api:create_app",
        "--factory",
        "--reload",
        "--reload-dir",
        "app",
        "--port",
        str(API_PORT),
        "--env-file",
        ".env",
    ]
    vite = [npm, "--prefix", "frontend", "run", "dev"]
    return api, vite


def main() -> int:
    if not (ROOT / ".env").is_file():
        print("No .env file: copy .env.example to .env and fill in your Stripe test keys.", file=sys.stderr)
        return 1
    npm = shutil.which("npm")
    if npm is None:
        print("npm not found: install Node.js 24 LTS, then run `make install`.", file=sys.stderr)
        return 1
    api_cmd, vite_cmd = commands(sys.executable, npm)
    env = api_env(os.environ)
    print(f"API on http://127.0.0.1:{API_PORT} (BASE_URL={env['BASE_URL']}); open {VITE_ORIGIN}")
    procs = [subprocess.Popen(api_cmd, cwd=ROOT, env=env), subprocess.Popen(vite_cmd, cwd=ROOT)]
    try:
        while all(p.poll() is None for p in procs):
            try:
                procs[0].wait(timeout=0.5)
            except subprocess.TimeoutExpired:
                pass
    except KeyboardInterrupt:
        pass
    finally:
        for p in procs:
            if p.poll() is None:
                p.terminate()
        for p in procs:
            try:
                p.wait(timeout=10)
            except subprocess.TimeoutExpired:
                p.kill()
    return max((p.returncode or 0) for p in procs)


if __name__ == "__main__":
    sys.exit(main())
