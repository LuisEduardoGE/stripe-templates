from __future__ import annotations

import pytest

from app.config import Settings, parse_price_ids


def test_parse_price_ids():
    assert parse_price_ids(" ebook = price_1 , course=price_2 ,") == {"ebook": "price_1", "course": "price_2"}


def test_parse_empty():
    assert parse_price_ids("") == {}


@pytest.mark.parametrize("raw", ["ebook", "ebook=", "=price_1", "ebook=prod_1"])
def test_parse_rejects_malformed(raw):
    with pytest.raises(ValueError):
        parse_price_ids(raw)


def test_from_env_requires_key(monkeypatch):
    monkeypatch.delenv("STRIPE_SECRET_KEY", raising=False)
    with pytest.raises(RuntimeError):
        Settings.from_env()


def test_from_env(monkeypatch):
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_fake")
    monkeypatch.setenv("STRIPE_PRICE_IDS", "ebook=price_1")
    monkeypatch.setenv("BASE_URL", "https://shop.example/")
    s = Settings.from_env()
    assert s.price_ids == {"ebook": "price_1"}
    assert s.base_url == "https://shop.example"
