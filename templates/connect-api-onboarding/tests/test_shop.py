from __future__ import annotations

import stripe


def signup(client, email: str, name: str) -> None:
    r = client.post("/sellers/new", data={"email": email, "display_name": name})
    assert r.status_code == 303


def test_home_lists_only_sellers_ready_to_sell(client, fake):
    signup(client, "a@example.com", "Active mugs")
    signup(client, "b@example.com", "Pending mugs")
    fake.transfers_status_for = {"acct_test_1": "active", "acct_test_2": "pending"}
    body = client.get("/").text
    assert "Active mugs" in body
    assert "Pending mugs" not in body


def test_shop_page_shows_product_and_price(client, fake):
    signup(client, "a@example.com", "Active mugs")
    fake.transfers_status = "active"
    body = client.get("/shop/1").text
    assert "Handmade mug" in body
    assert "25.00" in body
    assert "https://js.stripe.com/v3/" in body
    assert "pk_test_fake" in body


def test_pay_creates_destination_charge(client, fake):
    signup(client, "a@example.com", "Active mugs")
    fake.transfers_status = "active"
    r = client.post("/shop/1/pay", headers={"Idempotency-Key": "order-7"})
    assert r.status_code == 200
    assert r.json() == {"client_secret": "pi_1_secret_x"}
    params, opts = fake.last("v1.payment_intents.create")
    assert (params["amount"], params["application_fee_amount"]) == (2500, 250)
    assert params["transfer_data"] == {"destination": "acct_test_1"}
    assert opts == {"idempotency_key": "order-7"}


def test_pay_without_idempotency_key_generates_one(client, fake):
    signup(client, "a@example.com", "Active mugs")
    fake.transfers_status = "active"
    client.post("/shop/1/pay")
    _, opts = fake.last("v1.payment_intents.create")
    assert len(opts["idempotency_key"]) >= 32


def test_cannot_pay_seller_not_ready(client, fake):
    signup(client, "a@example.com", "Pending mugs")
    fake.transfers_status = "pending"
    assert client.post("/shop/1/pay").status_code == 409
    assert client.get("/shop/1").status_code == 409
    assert fake.count("v1.payment_intents.create") == 0


def test_unknown_seller_is_404(client, fake):
    assert client.get("/shop/99").status_code == 404
    assert client.post("/shop/99/pay").status_code == 404
    assert fake.count("v2.accounts.retrieve") == 0


def test_pay_stripe_outage_is_502(client, fake):
    signup(client, "a@example.com", "Active mugs")
    fake.transfers_status = "active"
    fake.raise_on["v1.payment_intents.create"] = stripe.APIConnectionError("down")
    assert client.post("/shop/1/pay").status_code == 502


def test_done_page_asks_stripe(client, fake):
    signup(client, "a@example.com", "Active mugs")
    fake.payment_status = "succeeded"
    assert "Payment received" in client.get("/shop/1/done", params={"payment_intent": "pi_1"}).text
    fake.payment_status = "processing"
    assert "processing" in client.get("/shop/1/done", params={"payment_intent": "pi_1"}).text


def test_done_page_rejects_non_payment_intent_id(client, fake):
    signup(client, "a@example.com", "Active mugs")
    assert client.get("/shop/1/done", params={"payment_intent": "cs_1"}).status_code == 404
    assert fake.count("v1.payment_intents.retrieve") == 0


def test_home_skips_a_seller_whose_account_is_gone(client, fake):
    signup(client, "a@example.com", "Gone mugs")
    signup(client, "b@example.com", "Live mugs")
    fake.transfers_status = "active"
    fake.raise_on["v2.accounts.retrieve:acct_test_1"] = stripe.InvalidRequestError("No such account: acct_test_1", None)
    r = client.get("/")
    assert r.status_code == 200
    assert "Live mugs" in r.text
    assert "Gone mugs" not in r.text
    assert "acct_test_1" not in r.text
