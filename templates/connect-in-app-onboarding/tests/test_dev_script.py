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


class FakeProc:
    def __init__(self, pid: int = 4242, running: bool = True) -> None:
        self.pid = pid
        self.running = running
        self.terminated = False

    def poll(self):
        return None if self.running else 0

    def terminate(self):
        self.terminated = True


def test_windows_children_get_their_own_process_group():
    assert dev.popen_kwargs(windows=True) == {"creationflags": 0x00000200}  # CREATE_NEW_PROCESS_GROUP


def test_posix_children_need_no_special_flags():
    assert dev.popen_kwargs(windows=False) == {}


def test_windows_stop_kills_the_whole_tree_with_taskkill():
    calls = []
    proc = FakeProc(pid=4242)
    dev.stop(proc, windows=True, run=lambda cmd, **kw: calls.append(cmd))
    # npm is npm.CMD -> cmd.exe -> node: terminating cmd.exe alone would leave Vite on :5173.
    assert calls == [["taskkill", "/T", "/F", "/PID", "4242"]]
    assert not proc.terminated


def test_posix_stop_terminates_the_child():
    calls = []
    proc = FakeProc()
    dev.stop(proc, windows=False, run=lambda cmd, **kw: calls.append(cmd))
    assert proc.terminated and calls == []


def test_stop_skips_a_child_that_already_exited():
    calls = []
    proc = FakeProc(running=False)
    dev.stop(proc, windows=True, run=lambda cmd, **kw: calls.append(cmd))
    assert calls == [] and not proc.terminated
