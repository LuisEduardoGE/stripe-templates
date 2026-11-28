from __future__ import annotations

from collections.abc import Iterator
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from app.api import create_app
from app.config import Settings
from tests.fakes import FakeStripe

INDEX = "<!doctype html><div id=root></div>"


@pytest.fixture
def served(tmp_path, monkeypatch) -> Iterator[TestClient]:
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text(INDEX, encoding="utf8")
    (dist / "assets" / "app.js").write_text("console.log(1)", encoding="utf8")
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_fake")
    monkeypatch.setenv("STRIPE_PUBLISHABLE_KEY", "pk_test_fake")
    monkeypatch.setenv("SESSION_SECRET", "s" * 40)
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "connect.db"))
    monkeypatch.setenv("SERVE_FRONTEND", str(dist))
    app = create_app(Settings.from_env(), stripe_client=FakeStripe())
    with TestClient(app) as c:
        yield c


def test_spa_routes_fall_back_to_index_html(served):
    r = served.get("/payouts/step/terms")
    assert r.status_code == 200
    assert r.text == INDEX
    assert r.headers["content-type"].startswith("text/html")
    assert served.get("/").text == INDEX


def test_built_assets_are_served(served):
    r = served.get("/assets/app.js")
    assert r.status_code == 200
    assert r.text == "console.log(1)"
    # Browsers refuse module scripts served as text/plain (the Windows registry default for .js).
    assert r.headers["content-type"].startswith("text/javascript")


def test_api_routes_still_answer_json(served):
    r = served.get("/api/me")
    assert r.status_code == 401
    assert r.json() == {"error": "Not signed in"}


def test_unknown_api_path_is_a_json_404_not_the_app(served):
    r = served.get("/api/nope")
    assert r.status_code == 404
    assert "text/html" not in r.headers.get("content-type", "")


def test_files_outside_the_build_are_never_served(served, tmp_path):
    (tmp_path / "secret.txt").write_text("nope", encoding="utf8")
    r = served.get("/..%2fsecret.txt")
    assert "nope" not in r.text


def test_without_serve_frontend_nothing_is_served(settings, fake):
    with TestClient(create_app(settings, stripe_client=fake)) as c:
        assert c.get("/payouts").status_code == 404


def test_serve_frontend_without_a_build_fails_at_start(settings, fake, tmp_path):
    with pytest.raises(RuntimeError, match="make build"):
        create_app(replace(settings, serve_frontend=str(tmp_path / "missing")), stripe_client=fake)
