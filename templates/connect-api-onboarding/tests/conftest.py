from __future__ import annotations

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tests.fakes import FakeStripe

BUYER_IP = "203.0.113.10"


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
    with TestClient(app, base_url="https://testserver", client=(BUYER_IP, 50000), follow_redirects=False) as c:
        yield c


@pytest.fixture
def seller(client: TestClient) -> TestClient:
    """A client whose session belongs to a freshly signed-up seller (acct_test_1)."""
    r = client.post("/sellers/new", data={"email": "seller@example.com", "display_name": "Jenny's mugs"})
    assert r.status_code == 303
    return client
