from __future__ import annotations

import importlib.util
from pathlib import Path

_spec = importlib.util.spec_from_file_location("dev_script", Path(__file__).parent.parent / "scripts" / "dev.py")
assert _spec and _spec.loader
dev = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(dev)


def test_api_child_gets_the_vite_origin_as_base_url():
    assert dev.api_env({"PATH": "x"}) == {"PATH": "x", "BASE_URL": "http://localhost:5173"}


def test_a_base_url_set_in_the_shell_wins():
    assert dev.api_env({"BASE_URL": "https://dev.example"})["BASE_URL"] == "https://dev.example"


def test_commands_run_uvicorn_on_8000_with_the_env_file_and_vite():
    api, vite = dev.commands("py", "npm")
    assert api[:4] == ["py", "-m", "uvicorn", "app.api:create_app"]
    assert api[api.index("--port") + 1] == "8000"
    assert api[api.index("--env-file") + 1] == ".env"
    assert vite == ["npm", "--prefix", "frontend", "run", "dev"]
