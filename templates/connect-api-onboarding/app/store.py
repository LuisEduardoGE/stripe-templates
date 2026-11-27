"""Seller registry. Holds only what the platform needs to find a seller's Stripe account.

Personal details (name, birth date, address, IBAN) go straight to Stripe and are never stored here.
"""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from datetime import UTC, datetime

_SCHEMA = """
CREATE TABLE IF NOT EXISTS sellers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL,
    display_name TEXT NOT NULL,
    stripe_account_id TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
)
"""


@dataclass(frozen=True)
class Seller:
    id: int
    email: str
    display_name: str
    stripe_account_id: str
    created_at: str


class SellerStore:
    def __init__(self, path: str) -> None:
        self.path = path
        with self._connect() as db:
            db.execute(_SCHEMA)

    def _connect(self) -> sqlite3.Connection:
        db = sqlite3.connect(self.path)
        db.row_factory = sqlite3.Row
        return db

    def create(self, email: str, display_name: str, stripe_account_id: str) -> Seller:
        created_at = datetime.now(UTC).isoformat(timespec="seconds")
        with self._connect() as db:
            cur = db.execute(
                "INSERT INTO sellers (email, display_name, stripe_account_id, created_at) VALUES (?, ?, ?, ?)",
                (email, display_name, stripe_account_id, created_at),
            )
            seller_id = cur.lastrowid
        assert seller_id is not None
        return Seller(seller_id, email, display_name, stripe_account_id, created_at)

    def get(self, seller_id: int) -> Seller | None:
        with self._connect() as db:
            row = db.execute("SELECT * FROM sellers WHERE id = ?", (seller_id,)).fetchone()
        return Seller(**dict(row)) if row else None

    def list(self) -> list[Seller]:
        with self._connect() as db:
            rows = db.execute("SELECT * FROM sellers ORDER BY id").fetchall()
        return [Seller(**dict(r)) for r in rows]
