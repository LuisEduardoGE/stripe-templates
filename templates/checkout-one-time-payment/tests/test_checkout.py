from __future__ import annotations

import pytest
import stripe


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_create_uses_server_side_price(client, fake_stripe):
    r = client.post("/checkout", json={"sku": "ebook", "quantity": 2})
    assert r.status_code == 201
    assert r.json() == {"id": "cs_test_1", "url": "https://checkout.stripe.com/c/pay/cs_test_1"}
    params = fake_stripe.sessions.created[0]["params"]
    assert params["mode"] == "payment"
    assert params["line_items"] == [{"price": "price_ebook", "quantity": 2}]
    assert params["metadata"] == {"sku": "ebook"}


def test_success_url_keeps_stripe_placeholder(client, fake_stripe):
    client.post("/checkout", json={"sku": "ebook"})
    params = fake_stripe.sessions.created[0]["params"]
    assert params["success_url"] == "https://shop.example/success?session_id={CHECKOUT_SESSION_ID}"
    assert params["cancel_url"] == "https://shop.example/"


@pytest.mark.parametrize("extra", [{"amount": 1}, {"price": "price_cheap"}, {"unit_amount": 1}])
def test_client_cannot_set_price(client, fake_stripe, extra):
    r = client.post("/checkout", json={"sku": "ebook", **extra})
    assert r.status_code == 422
    assert fake_stripe.sessions.created == []


def test_unknown_sku_never_reaches_stripe(client, fake_stripe):
    assert client.post("/checkout", json={"sku": "nope"}).status_code == 404
    assert fake_stripe.sessions.created == []


@pytest.mark.parametrize("quantity", [0, -1, 11])
def test_quantity_bounds(client, quantity):
    assert client.post("/checkout", json={"sku": "ebook", "quantity": quantity}).status_code == 422


def test_idempotency_key_is_forwarded(client, fake_stripe):
    client.post("/checkout", json={"sku": "ebook"}, headers={"Idempotency-Key": "order-42"})
    assert fake_stripe.sessions.created[0]["options"] == {"idempotency_key": "order-42"}


def test_no_idempotency_key_sends_no_option(client, fake_stripe):
    client.post("/checkout", json={"sku": "ebook"})
    assert fake_stripe.sessions.created[0]["options"] == {}


def test_stripe_error_becomes_502(client, fake_stripe):
    fake_stripe.sessions.fail_with = stripe.APIConnectionError("network down")
    r = client.post("/checkout", json={"sku": "ebook"})
    assert r.status_code == 502
    assert r.json() == {"detail": "Payment provider error"}


@pytest.mark.parametrize(
    ("payment_status", "fulfillable"),
    [("paid", True), ("no_payment_required", True), ("unpaid", False)],
)
def test_status_reports_fulfillable(client, fake_stripe, payment_status, fulfillable):
    fake_stripe.sessions.stored["cs_test_9"] = {
        "id": "cs_test_9",
        "status": "complete",
        "payment_status": payment_status,
        "amount_total": 1999,
        "currency": "eur",
    }
    body = client.get("/checkout/cs_test_9").json()
    assert body["fulfillable"] is fulfillable
    assert body["payment_status"] == payment_status
    assert (body["amount_total"], body["currency"]) == (1999, "eur")


def test_unknown_session_is_404(client):
    assert client.get("/checkout/cs_test_missing").status_code == 404


def test_non_session_id_is_404_without_calling_stripe(client, fake_stripe):
    assert client.get("/checkout/pi_123").status_code == 404
    assert fake_stripe.sessions.retrieved == []


def test_success_page_trusts_stripe_not_the_url(client, fake_stripe):
    fake_stripe.sessions.stored["cs_test_5"] = {
        "id": "cs_test_5",
        "status": "complete",
        "payment_status": "unpaid",
        "amount_total": 500,
        "currency": "eur",
    }
    r = client.get("/success", params={"session_id": "cs_test_5"})
    assert r.status_code == 200
    assert "still processing" in r.text


def test_index_lists_skus(client):
    r = client.get("/")
    assert "Buy course" in r.text and "Buy ebook" in r.text
