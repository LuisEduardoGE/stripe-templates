from __future__ import annotations

import logging
import sqlite3

import stripe

ACCT = "acct_test_1"


def visa(pm_id: str = "pm_1", last4: str = "4242") -> dict:
    return {
        "id": pm_id,
        "object": "payment_method",
        "type": "card",
        "card": {"brand": "visa", "last4": last4, "exp_month": 12, "exp_year": 2030},
    }


def test_setup_intent_params(seller, fake):
    r = seller.post("/api/billing/setup-intent")
    assert r.status_code == 201
    assert r.json() == {"client_secret": "seti_1_secret_x"}
    params, _ = fake.last("v1.setup_intents.create")
    assert params["customer_account"] == ACCT
    assert params["usage"] == "off_session"
    assert params["automatic_payment_methods"] == {"enabled": True, "allow_redirects": "never"}
    assert "payment_method" not in params and "confirm" not in params


def test_cards_list_marks_default(seller, fake):
    fake.cards = [visa("pm_1"), visa("pm_2", "1111")]
    fake.default_pm = "pm_2"
    r = seller.get("/api/billing/cards")
    assert r.status_code == 200
    assert r.json() == {
        "cards": [
            {"id": "pm_1", "brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030, "default": False},
            {"id": "pm_2", "brand": "visa", "last4": "1111", "exp_month": 12, "exp_year": 2030, "default": True},
        ]
    }
    params, _ = fake.last("v1.payment_methods.list")
    assert params["customer_account"] == ACCT and params["type"] == "card"
    assert fake.last("v2.accounts.retrieve")[0]["include"] == ["configuration.customer"]


def test_set_default_card_updates_v2_customer_config(seller, fake):
    fake.cards = [visa("pm_1")]
    assert seller.post("/api/billing/cards/pm_1/default").status_code == 204
    params, _ = fake.last("v2.accounts.update")
    assert params["configuration"] == {"customer": {"billing": {"default_payment_method": "pm_1"}}}
    assert params["_id"] == ACCT


def test_listing_makes_the_first_card_default_when_none_is(seller, fake):
    fake.cards = [visa("pm_1"), visa("pm_2", "1111")]
    r = seller.get("/api/billing/cards")
    assert [c["default"] for c in r.json()["cards"]] == [True, False]
    params, _ = fake.last("v2.accounts.update")
    assert params["_id"] == ACCT
    assert params["configuration"] == {"customer": {"billing": {"default_payment_method": "pm_1"}}}


def test_listing_keeps_an_existing_default(seller, fake):
    fake.cards = [visa("pm_1"), visa("pm_2")]
    fake.default_pm = "pm_2"
    seller.get("/api/billing/cards")
    assert fake.count("v2.accounts.update") == 0


def test_listing_without_cards_sets_no_default(seller, fake):
    assert seller.get("/api/billing/cards").json() == {"cards": []}
    assert fake.count("v2.accounts.update") == 0


def test_first_saved_card_can_be_charged(seller, fake):
    fake.cards = [visa("pm_1")]
    seller.get("/api/billing/cards")
    r = seller.post("/api/billing/test-charge")
    assert r.status_code == 201
    assert fake.last("v1.payment_intents.create")[0]["payment_method"] == "pm_1"


def test_test_charge_with_cards_but_stale_default_asks_to_choose(seller, fake):
    fake.cards = [visa("pm_1")]
    fake.default_pm = "pm_detached"  # default no longer among the saved cards
    r = seller.post("/api/billing/test-charge")
    assert r.status_code == 409
    assert r.json() == {"error": "Choose a default card first."}
    assert fake.count("v1.payment_intents.create") == 0


def test_declined_charge_is_402_with_stripe_message(seller, fake, caplog):
    fake.cards = [visa("pm_1")]
    fake.default_pm = "pm_1"
    fake.raise_on["v1.payment_intents.create"] = stripe.CardError(
        "Your card was declined.",
        None,
        "card_declined",
        json_body={"error": {"message": "Your card was declined.", "code": "card_declined"}},
        headers={"request-id": "req_dec"},
    )
    with caplog.at_level(logging.INFO, logger="connect_platform"):
        r = seller.post("/api/billing/test-charge")
    assert r.status_code == 402
    assert r.json() == {"error": "Your card was declined."}
    assert "card_declined" in caplog.text and "req_dec" in caplog.text
    assert "seller@example.com" not in caplog.text and "pm_1" not in caplog.text


def test_declined_charge_without_user_message_has_a_fallback(seller, fake):
    fake.cards = [visa("pm_1")]
    fake.default_pm = "pm_1"
    fake.raise_on["v1.payment_intents.create"] = stripe.CardError(None, None, "card_declined")
    r = seller.post("/api/billing/test-charge")
    assert r.status_code == 402
    assert r.json() == {"error": "The card was declined."}


def test_set_default_unknown_card_is_404(seller, fake):
    fake.cards = [visa("pm_1")]
    fake.default_pm = "pm_1"
    r = seller.post("/api/billing/cards/pm_other/default")
    assert r.status_code == 404
    assert r.json() == {"error": "No such card"}
    assert fake.count("v2.accounts.update") == 0


def test_remove_card_ownership_checked(seller, fake):
    fake.cards = [visa("pm_1")]
    r = seller.delete("/api/billing/cards/pm_someone_else")
    assert r.status_code == 404
    assert r.json() == {"error": "No such card"}
    assert fake.count("v1.payment_methods.detach") == 0


def test_remove_card_detaches(seller, fake):
    fake.cards = [visa("pm_1"), visa("pm_2")]
    fake.default_pm = "pm_1"
    assert seller.delete("/api/billing/cards/pm_2").status_code == 204
    assert fake.last("v1.payment_methods.detach")[0]["_id"] == "pm_2"


def test_remove_default_card_is_409(seller, fake):
    fake.cards = [visa("pm_1")]
    fake.default_pm = "pm_1"
    r = seller.delete("/api/billing/cards/pm_1")
    assert r.status_code == 409
    assert r.json() == {"error": "Choose another default card first."}
    assert fake.count("v1.payment_methods.detach") == 0


def test_test_charge_uses_default_card(seller, fake):
    fake.cards = [visa("pm_1")]
    fake.default_pm = "pm_1"
    r = seller.post("/api/billing/test-charge", headers={"Idempotency-Key": "k1"})
    assert r.status_code == 201
    assert r.json() == {"payment_intent": "pi_1", "amount": 990, "status": "succeeded"}
    params, options = fake.last("v1.payment_intents.create")
    assert params["amount"] == 990 and params["currency"] == "eur"
    assert params["customer_account"] == ACCT
    assert params["payment_method"] == "pm_1"
    assert params["off_session"] is True and params["confirm"] is True
    assert options["idempotency_key"].startswith("billing:")


def test_test_charge_without_card_is_409(seller, fake):
    r = seller.post("/api/billing/test-charge")
    assert r.status_code == 409
    assert r.json() == {"error": "Add a card first."}
    assert fake.count("v1.payment_intents.create") == 0


def test_test_charge_hidden_in_live_mode(live_seller, fake):
    r = live_seller.post("/api/billing/test-charge")
    assert r.status_code == 404
    assert r.json() == {"error": "Not found"}
    assert fake.count("v1.payment_intents.create") == 0


def test_billing_requires_sign_in(client):
    assert client.get("/api/billing/cards").status_code == 401
    assert client.get("/api/profile").status_code == 401


def test_profile_reads_stripe_and_stores_nothing(seller, fake, settings, caplog):
    fake.profile_data = {
        "identity": {
            "individual": {
                "given_name": "Marguerite",
                "surname": "Rosen",
                "date_of_birth": {"day": 5, "month": 3, "year": 1990},
                "address": {"line1": "Rue 1", "city": "Brussels", "postal_code": "1000", "country": "BE"},
                "nationalities": ["be", "nl"],
                "id_numbers": [{"type": "be_nrn"}],
                "legal_gender": "female",
            }
        },
        "defaults": {"profile": {"business_url": "https://shop.example"}},
    }
    with caplog.at_level(logging.DEBUG):
        r = seller.get("/api/profile")
    assert r.status_code == 200
    assert r.json()["values"] == {
        "identity.individual.given_name": "Marguerite",
        "identity.individual.surname": "Rosen",
        "identity.individual.date_of_birth": "1990-03-05",
        "identity.individual.address.line1": "Rue 1",
        "identity.individual.address.city": "Brussels",
        "identity.individual.address.postal_code": "1000",
        "identity.individual.nationalities": "BE,NL",
        "identity.individual.legal_gender": "female",
        "defaults.profile.business_url": "https://shop.example",
    }
    assert fake.last("v2.accounts.retrieve")[0]["include"] == ["identity", "defaults"]
    assert "Marguerite" not in caplog.text
    con = sqlite3.connect(settings.database_path)
    cols = [row[1] for row in con.execute("PRAGMA table_info(sellers)")]
    assert cols == ["id", "email", "display_name", "stripe_account_id", "created_at"]
    assert "Marguerite" not in repr(con.execute("SELECT * FROM sellers").fetchall())
    con.close()


def test_profile_empty_when_stripe_has_nothing(seller, fake):
    assert seller.get("/api/profile").json() == {"values": {}}
