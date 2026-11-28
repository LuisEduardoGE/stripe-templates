from __future__ import annotations

from collections.abc import Iterator
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from app.api import create_app
from app.config import Settings
from tests.fakes import FakeStripe

CLIENT_IP = "203.0.113.10"


@pytest.fixture
def fake() -> FakeStripe:
    return FakeStripe()


@pytest.fixture
def settings(tmp_path) -> Settings:
    return Settings(
        stripe_secret_key="sk_test_fake",
        stripe_publishable_key="pk_test_fake",
        session_secret="test-session-secret-" + "x" * 16,
        database_path=str(tmp_path / "connect.db"),
        base_url="https://platform.example",
    )


@pytest.fixture
def client(settings: Settings, fake: FakeStripe) -> Iterator[TestClient]:
    app = create_app(settings, stripe_client=fake)
    with TestClient(app, base_url="https://testserver", client=(CLIENT_IP, 50000)) as c:
        yield c


@pytest.fixture
def seller(client: TestClient) -> TestClient:
    """A client whose session belongs to a freshly signed-up seller (acct_test_1)."""
    r = client.post("/api/sellers", json={"email": "seller@example.com", "display_name": "Jenny's mugs"})
    assert r.status_code == 201
    return client


@pytest.fixture
def live_seller(settings: Settings, fake: FakeStripe) -> Iterator[TestClient]:
    """A signed-in seller on a platform running with a live secret key."""
    live = replace(settings, stripe_secret_key="sk_live_x")
    with TestClient(create_app(live, stripe_client=fake), base_url="https://testserver") as c:
        assert c.post("/api/sellers", json={"email": "s@example.com", "display_name": "Shop"}).status_code == 201
        yield c
