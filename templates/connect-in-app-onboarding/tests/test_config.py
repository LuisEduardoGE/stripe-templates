from __future__ import annotations

import pytest

from app.config import Settings

ENV = {"STRIPE_SECRET_KEY": "sk_test_fake", "STRIPE_PUBLISHABLE_KEY": "pk_test_fake", "SESSION_SECRET": "s" * 32}


@pytest.mark.parametrize("missing", list(ENV))
def test_from_env_requires(monkeypatch, missing):
    for k, v in ENV.items():
        monkeypatch.setenv(k, v)
    monkeypatch.delenv(missing)
    with pytest.raises(RuntimeError, match=missing):
        Settings.from_env()


def test_from_env_defaults_and_overrides(monkeypatch):
    for k, v in ENV.items():
        monkeypatch.setenv(k, v)
    monkeypatch.setenv("PLATFORM_FEE_PERCENT", "15")
    monkeypatch.setenv("BASE_URL", "https://shop.example/")
    monkeypatch.delenv("STRIPE_CA_BUNDLE", raising=False)
    s = Settings.from_env()
    assert (s.platform_fee_percent, s.base_url, s.ca_bundle, s.database_path) == (
        15,
        "https://shop.example",
        None,
        "connect.db",
    )


@pytest.mark.parametrize("pct", ["-1", "101", "ten"])
def test_from_env_rejects_bad_fee(monkeypatch, pct):
    for k, v in ENV.items():
        monkeypatch.setenv(k, v)
    monkeypatch.setenv("PLATFORM_FEE_PERCENT", pct)
    with pytest.raises(RuntimeError, match="PLATFORM_FEE_PERCENT"):
        Settings.from_env()


@pytest.mark.parametrize("secret", ["replace_me", "x" * 31])
def test_placeholder_or_short_session_secret_is_rejected(monkeypatch, secret):
    # Anyone who knows the secret can forge a session for any seller id.
    for k, v in {**ENV, "SESSION_SECRET": secret}.items():
        monkeypatch.setenv(k, v)
    with pytest.raises(RuntimeError, match="SESSION_SECRET"):
        Settings.from_env()


def test_test_mode_follows_secret_key_prefix():
    assert Settings("sk_test_x", "pk_test_x", "s" * 32).test_mode is True
    assert Settings("sk_live_x", "pk_live_x", "s" * 32).test_mode is False
