from __future__ import annotations

import logging

import stripe

from app.api import OUTAGE
from app.store import SellerStore


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_signup_creates_recipient_and_customer_account(client, fake):
    r = client.post("/api/sellers", json={"email": "a@example.com", "display_name": "A shop"})
    assert r.status_code == 201
    seller = r.json()["seller"]
    assert seller["display_name"] == "A shop" and seller["email"] == "a@example.com" and seller["id"] > 0
    params, _ = fake.last("v2.accounts.create")
    assert params["dashboard"] == "none"
    assert params["identity"] == {"country": "be", "entity_type": "individual"}
    assert params["configuration"]["customer"] == {}
    assert params["configuration"]["recipient"]["capabilities"]["stripe_balance"]["stripe_transfers"] == {
        "requested": True
    }
    assert params["defaults"]["responsibilities"] == {
        "fees_collector": "application",
        "losses_collector": "application",
    }
    assert "set-cookie" in r.headers


def test_signup_validates(client, fake):
    r = client.post("/api/sellers", json={"email": "not-an-email", "display_name": ""})
    assert r.status_code == 400
    assert set(r.json()["errors"]) == {"email", "display_name"}
    assert fake.count("v2.accounts.create") == 0


def test_signup_rejects_malformed_body(client, fake):
    r = client.post("/api/sellers", content=b"nope", headers={"content-type": "application/json"})
    assert r.status_code == 400
    assert fake.count("v2.accounts.create") == 0


def test_api_without_session_is_401(client):
    r = client.get("/api/me")
    assert r.status_code == 401
    assert r.json() == {"error": "Not signed in"}


def test_me_returns_the_signed_in_seller(seller):
    r = seller.get("/api/me")
    assert r.status_code == 200
    assert r.json()["seller"]["email"] == "seller@example.com"


def test_session_for_unknown_seller_is_401(seller, settings):
    # Swap in an empty store: the cookie's seller id no longer exists.
    seller.app.state.store = SellerStore(settings.database_path + ".other")
    r = seller.get("/api/me")
    assert r.status_code == 401
    assert r.json() == {"error": "Not signed in"}


def test_cross_site_post_is_403(client, fake):
    r = client.post(
        "/api/sellers",
        json={"email": "a@example.com", "display_name": "A"},
        headers={"Origin": "https://evil.example"},
    )
    assert r.status_code == 403
    assert fake.count("v2.accounts.create") == 0


def test_outage_is_502_json(client, fake):
    fake.raise_on["v2.accounts.create"] = stripe.APIConnectionError("down")
    r = client.post("/api/sellers", json={"email": "a@example.com", "display_name": "A"})
    assert r.status_code == 502
    assert r.json() == {"error": OUTAGE}


def test_misconfigured_key_is_logged_500(client, fake, caplog):
    fake.raise_on["v2.accounts.create"] = stripe.AuthenticationError("bad key", headers={"request-id": "req_x"})
    with caplog.at_level(logging.ERROR):
        r = client.post("/api/sellers", json={"email": "private@example.com", "display_name": "A"})
    assert r.status_code == 500
    assert "AuthenticationError" in caplog.text and "req_x" in caplog.text
    assert "private@example.com" not in caplog.text
