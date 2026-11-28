from __future__ import annotations

from dataclasses import replace

import stripe
from fastapi.testclient import TestClient

from app.api import create_app

IBAN = {"id": "ba_1", "object": "bank_account", "last4": "7061", "default_for_currency": True}
CARD = {
    "id": "card_1",
    "object": "card",
    "brand": "Visa",
    "last4": "5556",
    "default_for_currency": False,
    "available_payout_methods": ["instant"],
}
ACCT = "acct_test_1"


def active(fake):
    fake.transfers_status = "active"


def with_methods(fake):
    fake.external_accounts = [dict(IBAN), dict(CARD)]


def test_overview_shapes_balance_and_methods(seller, fake):
    active(fake)
    with_methods(fake)
    fake.balance = {
        "available": [{"amount": 4000, "currency": "eur"}],
        "pending": [{"amount": 700, "currency": "eur"}],
        "instant_available": [{"amount": 3000, "currency": "eur"}],
    }
    fake.transfers = [{"id": "tr_1", "amount": 2250, "created": 1795000000, "object": "transfer"}]
    fake.payouts = [
        {
            "id": "po_9",
            "amount": 1000,
            "status": "paid",
            "arrival_date": 1795100000,
            "method": "instant",
            "destination": "card_1",
        }
    ]
    r = seller.get("/api/payouts")
    assert r.status_code == 200
    assert r.json() == {
        "available": 4000,
        "pending": 700,
        "instant_available": 3000,
        "transfers": [{"id": "tr_1", "amount": 2250, "created": 1795000000}],
        "payouts": [
            {
                "id": "po_9",
                "amount": 1000,
                "status": "paid",
                "arrival_date": 1795100000,
                "method": "instant",
                "destination_last4": "5556",
            }
        ],
        "methods": [
            {"id": "ba_1", "kind": "bank", "last4": "7061", "brand": None, "default": True, "instant": False},
            {"id": "card_1", "kind": "card", "last4": "5556", "brand": "Visa", "default": False, "instant": True},
        ],
    }
    assert fake.last("v1.balance.retrieve")[1] == {"stripe_account": ACCT}
    assert fake.last("v1.transfers.list")[0] == {"destination": ACCT, "limit": 5}
    assert fake.last("v1.payouts.list") == ({"limit": 10}, {"stripe_account": ACCT})
    p, _ = fake.last("v1.external_accounts.list")
    assert p == {"_id": ACCT, "limit": 20}


def test_overview_missing_instant_available_is_zero(seller, fake):
    active(fake)
    assert seller.get("/api/payouts").json()["instant_available"] == 0


def test_overview_409_until_active(seller, fake):
    r = seller.get("/api/payouts")
    assert r.status_code == 409
    assert r.json() == {"error": "Payouts start once Stripe has verified you."}
    assert fake.count("v1.balance.retrieve") == 0


def test_add_card_accepts_token_only(seller, fake):
    r = seller.post("/api/payout-methods/card", json={"token": "tok_visa_debit_be_transferSuccess"})
    assert r.status_code == 201
    assert r.json() == {
        "id": "card_1",
        "kind": "card",
        "last4": "5556",
        "brand": "Visa",
        "default": False,
        "instant": True,
    }
    params, _ = fake.last("v1.external_accounts.create")
    assert params["external_account"] == "tok_visa_debit_be_transferSuccess"
    bad = seller.post("/api/payout-methods/card", json={"token": "4242424242424242"})
    assert bad.status_code == 400
    assert fake.count("v1.external_accounts.create") == 1


def test_add_card_is_not_default(seller, fake):
    seller.post("/api/payout-methods/card", json={"token": "tok_visa_debit_be_transferSuccess"})
    params, _ = fake.last("v1.external_accounts.create")
    assert "default_for_currency" not in params


def test_set_default(seller, fake):
    second_iban = {**IBAN, "id": "ba_2", "last4": "0000", "default_for_currency": False}
    fake.external_accounts = [dict(IBAN), second_iban, dict(CARD)]
    r = seller.post("/api/payout-methods/ba_2/default")
    assert r.status_code == 204
    params, _ = fake.last("v1.external_accounts.update")
    assert params["_id"] == ACCT
    assert params["_sub_id"] == "ba_2"
    assert params["default_for_currency"] is True


def test_set_default_debit_card_is_409(seller, fake):
    # Belgian debit cards take instant payouts only; scheduled payouts must stay on the bank account.
    with_methods(fake)
    r = seller.post("/api/payout-methods/card_1/default")
    assert r.status_code == 409
    assert r.json() == {"error": "Debit cards receive instant payouts only."}
    assert fake.count("v1.external_accounts.update") == 0


def test_set_default_unknown_method_is_404(seller, fake):
    with_methods(fake)
    r = seller.post("/api/payout-methods/card_zzz/default")
    assert r.status_code == 404
    assert r.json() == {"error": "No such payout method"}
    assert fake.count("v1.external_accounts.update") == 0


def test_remove_default_is_409(seller, fake):
    with_methods(fake)
    r = seller.delete("/api/payout-methods/ba_1")
    assert r.status_code == 409
    assert r.json() == {"error": "Choose another default payout method first."}
    assert fake.count("v1.external_accounts.delete") == 0


def test_remove_non_default(seller, fake):
    with_methods(fake)
    r = seller.delete("/api/payout-methods/card_1")
    assert r.status_code == 204
    params, _ = fake.last("v1.external_accounts.delete")
    assert params["_id"] == ACCT
    assert params["_sub_id"] == "card_1"


def test_remove_unknown_method_is_404(seller, fake):
    with_methods(fake)
    r = seller.delete("/api/payout-methods/card_zzz")
    assert r.status_code == 404
    assert r.json() == {"error": "No such payout method"}


def test_instant_payout_params(seller, fake):
    with_methods(fake)
    r = seller.post(
        "/api/payouts/instant", json={"destination": "card_1", "amount": 1000}, headers={"Idempotency-Key": "k"}
    )
    assert r.status_code == 201
    assert r.json()["id"] == "po_1"
    params, options = fake.last("v1.payouts.create")
    assert params == {"amount": 1000, "currency": "eur", "method": "instant", "destination": "card_1"}
    assert options == {"stripe_account": ACCT, "idempotency_key": "payout:1:k"}


def test_instant_payout_rejects_bank_destination(seller, fake):
    with_methods(fake)
    r = seller.post("/api/payouts/instant", json={"destination": "ba_1", "amount": 1000})
    assert r.status_code == 400
    assert "destination" in r.json()["errors"]
    assert fake.count("v1.payouts.create") == 0


def test_instant_payout_rejects_bad_amount(seller, fake):
    with_methods(fake)
    for amount in (0, -5, "10", 10.5, True, None):
        r = seller.post("/api/payouts/instant", json={"destination": "card_1", "amount": amount})
        assert r.status_code == 400, amount
        assert "amount" in r.json()["errors"]
    assert fake.count("v1.payouts.create") == 0


def test_instant_payout_ineligible_shows_stripe_message(seller, fake):
    with_methods(fake)
    fake.raise_on["v1.payouts.create"] = stripe.InvalidRequestError("not eligible", None)
    r = seller.post("/api/payouts/instant", json={"destination": "card_1", "amount": 1000})
    assert r.status_code == 400
    assert r.json() == {"error": "not eligible"}


def test_test_payment_fee_split(settings, fake, tmp_path):
    cfg = replace(settings, platform_fee_percent=1)
    with TestClient(create_app(cfg, stripe_client=fake), base_url="https://testserver") as c:
        c.post("/api/sellers", json={"email": "s@example.com", "display_name": "Shop"})
        r = c.post("/api/test-payment", headers={"Idempotency-Key": "k"})
    assert r.status_code == 201
    assert r.json() == {"payment_intent": "pi_1", "amount": 2500, "fee": 25, "net": 2475}
    params, options = fake.last("v1.payment_intents.create")
    assert params["amount"] == 2500
    assert params["currency"] == "eur"
    assert params["application_fee_amount"] == 25
    assert params["transfer_data"] == {"destination": ACCT}
    assert params["payment_method"] == "pm_card_visa"
    assert params["confirm"] is True
    assert params["automatic_payment_methods"] == {"enabled": True, "allow_redirects": "never"}
    assert options == {"idempotency_key": "test-payment:1:k"}


def test_test_payment_404_with_live_key(live_seller, fake):
    r = live_seller.post("/api/test-payment")
    assert r.status_code == 404
    assert r.json() == {"error": "Not found"}
    assert fake.count("v1.payment_intents.create") == 0
