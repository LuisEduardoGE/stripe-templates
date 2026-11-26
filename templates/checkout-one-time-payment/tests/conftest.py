from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
import stripe
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

# Obviously fake; never a real key.
FAKE_KEY = "sk_test_fake"


class FakeSessions:
    """Stands in for ``StripeClient().v1.checkout.sessions``.

    Returns real ``stripe.checkout.Session`` objects (not dicts), so tests exercise the same attribute
    access as production. Plain-dict fakes are how SDK-object bugs slip past a green test suite.
    """

    def __init__(self) -> None:
        self.created: list[dict[str, Any]] = []
        self.stored: dict[str, dict[str, Any]] = {}
        self.retrieved: list[str] = []
        self.fail_with: stripe.StripeError | None = None

    def create(self, params: dict[str, Any] | None = None, options: dict[str, Any] | None = None):
        if self.fail_with:
            raise self.fail_with
        self.created.append({"params": params, "options": options})
        sid = f"cs_test_{len(self.created)}"
        return stripe.checkout.Session.construct_from(
            {"id": sid, "url": f"https://checkout.stripe.com/c/pay/{sid}"}, FAKE_KEY
        )

    def retrieve(self, session: str, params: dict[str, Any] | None = None, options: dict[str, Any] | None = None):
        self.retrieved.append(session)
        if self.fail_with:
            raise self.fail_with
        if session not in self.stored:
            raise stripe.InvalidRequestError(f"No such checkout.session: '{session}'", param="session")
        return stripe.checkout.Session.construct_from(self.stored[session], FAKE_KEY)


class FakeStripeClient:
    def __init__(self) -> None:
        self.sessions = FakeSessions()
        self.v1 = type("V1", (), {"checkout": type("Checkout", (), {"sessions": self.sessions})()})()


@pytest.fixture
def fake_stripe() -> FakeStripeClient:
    return FakeStripeClient()


@pytest.fixture
def client(fake_stripe: FakeStripeClient) -> Iterator[TestClient]:
    settings = Settings(
        stripe_secret_key=FAKE_KEY,
        price_ids={"ebook": "price_ebook", "course": "price_course"},
        base_url="https://shop.example",
    )
    with TestClient(create_app(settings, stripe_client=fake_stripe)) as c:
        yield c
