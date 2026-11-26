from __future__ import annotations

import os
from dataclasses import dataclass, field


def parse_price_ids(raw: str) -> dict[str, str]:
    """Parse ``"sku=price_123,other=price_456"`` into ``{"sku": "price_123", ...}``.

    The catalog lives on the server: the client only ever names a SKU, never a price or an amount.
    """
    catalog: dict[str, str] = {}
    for entry in raw.split(","):
        entry = entry.strip()
        if not entry:
            continue
        sku, sep, price_id = (part.strip() for part in entry.partition("="))
        if not sep or not sku or not price_id.startswith("price_"):
            raise ValueError(f"Invalid STRIPE_PRICE_IDS entry {entry!r}; expected 'sku=price_...'")
        catalog[sku] = price_id
    return catalog


@dataclass(frozen=True)
class Settings:
    stripe_secret_key: str
    price_ids: dict[str, str] = field(default_factory=dict)
    base_url: str = "http://localhost:8000"

    @classmethod
    def from_env(cls) -> Settings:
        key = os.environ.get("STRIPE_SECRET_KEY", "")
        if not key:
            raise RuntimeError("STRIPE_SECRET_KEY is not set (see .env.example)")
        return cls(
            stripe_secret_key=key,
            price_ids=parse_price_ids(os.environ.get("STRIPE_PRICE_IDS", "")),
            base_url=os.environ.get("BASE_URL", "http://localhost:8000").rstrip("/"),
        )
