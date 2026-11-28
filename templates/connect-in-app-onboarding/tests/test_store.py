from __future__ import annotations

import sqlite3

from app.store import SellerStore


def test_create_then_get_round_trips(tmp_path):
    store = SellerStore(str(tmp_path / "s.db"))
    seller = store.create("seller@example.com", "Jenny's mugs", "acct_123")
    assert seller.id > 0
    assert store.get(seller.id) == seller
    assert store.get(seller.id + 1) is None


def test_list_returns_all_sellers(tmp_path):
    store = SellerStore(str(tmp_path / "s.db"))
    a = store.create("a@example.com", "A", "acct_a")
    b = store.create("b@example.com", "B", "acct_b")
    assert store.list() == [a, b]


def test_table_holds_no_personal_details(tmp_path):
    path = str(tmp_path / "s.db")
    SellerStore(path)
    cols = [row[1] for row in sqlite3.connect(path).execute("PRAGMA table_info(sellers)")]
    assert cols == ["id", "email", "display_name", "stripe_account_id", "created_at"]
