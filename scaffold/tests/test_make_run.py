from __future__ import annotations

import uvicorn


def test_make_run_can_load_the_env_file(tmp_path, monkeypatch):
    # `make run` passes --env-file .env to uvicorn, which needs python-dotenv installed.
    env = tmp_path / ".env"
    env.write_text("MAKE_RUN_PROBE=loaded\n", encoding="utf8")
    monkeypatch.delenv("MAKE_RUN_PROBE", raising=False)
    uvicorn.Config("app.main:create_app", factory=True, env_file=str(env))
    import os

    assert os.environ.pop("MAKE_RUN_PROBE") == "loaded"
