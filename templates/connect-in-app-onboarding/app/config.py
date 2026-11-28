from __future__ import annotations

import os
from dataclasses import dataclass

_REQUIRED = ("STRIPE_SECRET_KEY", "STRIPE_PUBLISHABLE_KEY", "SESSION_SECRET")


@dataclass(frozen=True)
class Settings:
    stripe_secret_key: str
    stripe_publishable_key: str
    session_secret: str
    database_path: str = "connect.db"
    base_url: str = "http://localhost:8000"
    platform_fee_percent: int = 10
    # PEM bundle for networks that intercept TLS (corporate proxies, some antivirus). Usually unset.
    ca_bundle: str | None = None
    # Folder of the built front end (`make serve`). Unset in dev, where Vite serves the app.
    serve_frontend: str | None = None

    @property
    def test_mode(self) -> bool:
        return self.stripe_secret_key.startswith("sk_test_")

    @classmethod
    def from_env(cls) -> Settings:
        for name in _REQUIRED:
            if not os.environ.get(name):
                raise RuntimeError(f"{name} is not set (see .env.example)")
        secret = os.environ["SESSION_SECRET"]
        if secret == "replace_me" or len(secret) < 32:
            raise RuntimeError(
                "SESSION_SECRET must be a random value of 32+ characters: "
                'python -c "import secrets; print(secrets.token_hex(32))"'
            )
        raw_fee = os.environ.get("PLATFORM_FEE_PERCENT", "10")
        try:
            fee = int(raw_fee)
        except ValueError:
            fee = -1
        if not 0 <= fee <= 100:
            raise RuntimeError(f"PLATFORM_FEE_PERCENT must be an integer 0-100, got {raw_fee!r}")
        return cls(
            stripe_secret_key=os.environ["STRIPE_SECRET_KEY"],
            stripe_publishable_key=os.environ["STRIPE_PUBLISHABLE_KEY"],
            session_secret=os.environ["SESSION_SECRET"],
            database_path=os.environ.get("DATABASE_PATH", "connect.db"),
            base_url=os.environ.get("BASE_URL", "http://localhost:8000").rstrip("/"),
            platform_fee_percent=fee,
            ca_bundle=os.environ.get("STRIPE_CA_BUNDLE") or None,
            serve_frontend=os.environ.get("SERVE_FRONTEND") or None,
        )
