from __future__ import annotations

import logging

import stripe


def _step(body, step_id):
    return next(s for s in body["steps"] if s["id"] == step_id)


def test_me_lists_steps_fields_and_flags(seller, fake):
    fake.due("identity.individual.given_name", "identity.attestations.terms_of_service.account")
    body = seller.get("/api/me").json()
    assert body["seller"]["email"] == "seller@example.com"
    assert [s["id"] for s in body["steps"]] == ["terms", "details", "bank"]
    assert _step(body, "terms")["state"] == "todo"
    assert _step(body, "details")["state"] == "todo"
    assert body["fields"] == [
        {
            "field": "identity.individual.given_name",
            "label": "First name",
            "kind": "text",
            "step": "details",
            "options": [],
            "error": None,
        }
    ]
    assert body["later"] == [] and body["documents"] == [] and body["unknown"] == []
    assert body["test_mode"] is True
    assert body["publishable_key"] == "pk_test_fake"
    assert body["ready"] is False


def test_me_requires_sign_in(client):
    assert client.get("/api/me").status_code == 401


def test_me_field_error_is_attached_to_the_field(seller, fake):
    fake.due("identity.individual.surname", error="Name does not match")
    body = seller.get("/api/me").json()
    assert body["fields"][0]["error"] == "Name does not match"
    assert _step(body, "details")["errors"] == ["Name does not match"]


def test_me_ready_when_active_and_nothing_blocking(seller, fake):
    fake.transfers_status = "active"
    fake.due("identity.individual.phone", deadline="eventually_due")
    body = seller.get("/api/me").json()
    assert body["ready"] is True
    assert [f["field"] for f in body["later"]] == ["identity.individual.phone"]
    assert body["fields"] == []


def test_me_not_ready_while_pending(seller, fake):
    fake.transfers_status = "pending"
    assert seller.get("/api/me").json()["ready"] is False


def test_terms_records_ip_and_user_agent(seller, fake):
    r = seller.post("/api/onboarding/terms", json={"accept": True}, headers={"user-agent": "pytest-ua"})
    assert r.status_code == 204
    params, _ = fake.last("v2.accounts.update")
    assert params["_id"] == "acct_test_1"
    tos = params["identity"]["attestations"]["terms_of_service"]["account"]
    assert tos["ip"] == "203.0.113.10"
    assert tos["user_agent"] == "pytest-ua"
    assert tos["date"].endswith("Z")


def test_terms_requires_accept_true(seller, fake):
    r = seller.post("/api/onboarding/terms", json={"accept": False})
    assert r.status_code == 400
    assert fake.count("v2.accounts.update") == 0


def test_fields_sends_nested_update(seller, fake):
    r = seller.post(
        "/api/onboarding/fields",
        json={"identity.individual.given_name": "Jenny", "identity.individual.address.city": "Liege"},
    )
    assert r.status_code == 204
    params, _ = fake.last("v2.accounts.update")
    assert params["identity"]["individual"] == {
        "given_name": "Jenny",
        "address": {"city": "Liege", "country": "BE"},
    }


def test_fields_rejects_unknown_keys(seller, fake):
    r = seller.post("/api/onboarding/fields", json={"identity.individual.relationship.title": "x"})
    assert r.status_code == 400
    assert "identity.individual.relationship.title" in r.json()["errors"]
    assert fake.count("v2.accounts.update") == 0


def test_fields_validation_errors_make_no_stripe_call(seller, fake):
    r = seller.post("/api/onboarding/fields", json={"identity.individual.phone": "123"})
    assert r.status_code == 400
    assert "identity.individual.phone" in r.json()["errors"]
    assert fake.count("v2.accounts.update") == 0


def test_fields_rejects_non_object_body(seller, fake):
    assert seller.post("/api/onboarding/fields", json=["x"]).status_code == 400


def test_fields_maps_stripe_400_to_the_field(seller, fake):
    msg = "Invalid phone number."
    fake.raise_on["v2.accounts.update"] = stripe.InvalidRequestError(msg, "identity[individual][phone]")
    r = seller.post("/api/onboarding/fields", json={"identity.individual.phone": "+32470123456"})
    assert r.status_code == 400
    assert r.json() == {"errors": {"identity.individual.phone": msg}}


def test_fields_stripe_400_with_unmatched_param_is_a_plain_error(seller, fake):
    fake.raise_on["v2.accounts.update"] = stripe.InvalidRequestError("Nope.", "something.else")
    r = seller.post("/api/onboarding/fields", json={"identity.individual.given_name": "Jenny"})
    assert r.status_code == 400
    assert r.json() == {"error": "Nope."}


def test_step_reopens_when_stripe_asks_again(seller, fake):
    fake.due("external_account", error="The IBAN was rejected")
    body = seller.get("/api/me").json()
    bank = _step(body, "bank")
    assert bank["state"] == "problem"
    assert bank["errors"] == ["The IBAN was rejected"]


def test_no_account_links_anywhere(seller, fake):
    fake.due("identity.individual.relationship.title", "risk.review")
    body = seller.get("/api/me").json()
    assert body["unknown"] == ["identity.individual.relationship.title", "risk.review"]
    assert fake.count("v2.account_links.create") == 0


def test_unknown_requirements_are_logged_by_field_name(seller, fake, caplog):
    fake.due("risk.review", "identity.individual.relationship.title", error="Secret detail from Stripe")
    with caplog.at_level(logging.WARNING, logger="connect_platform"):
        seller.get("/api/me")
    warnings = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert warnings == ["Unhandled Stripe requirements: ['identity.individual.relationship.title', 'risk.review']"]
    assert "Secret detail" not in caplog.text and "seller@example.com" not in caplog.text


def test_known_requirements_log_nothing(seller, fake, caplog):
    fake.due("identity.individual.given_name")
    with caplog.at_level(logging.WARNING, logger="connect_platform"):
        seller.get("/api/me")
    assert "Unhandled" not in caplog.text


def test_terms_without_a_client_ip_makes_no_stripe_call(settings, fake):
    from fastapi.testclient import TestClient

    from app.api import create_app

    app = create_app(settings, stripe_client=fake)
    with TestClient(app, base_url="https://testserver", client=None) as c:
        c.post("/api/sellers", json={"email": "s@example.com", "display_name": "Shop"})
        r = c.post("/api/onboarding/terms", json={"accept": True})
    assert r.status_code == 500
    assert "error" in r.json()
    assert fake.count("v2.accounts.update") == 0
