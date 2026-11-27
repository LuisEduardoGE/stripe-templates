from __future__ import annotations

import logging
import sqlite3

import pytest
import stripe

from tests.conftest import BUYER_IP

DETAILS_FORM = {
    "given_name": "Jenny",
    "surname": "Rosen",
    "dob": "1901-01-01",
    "line1": "address_full_match",
    "city": "Brussels",
    "postal_code": "1000",
    "country": "BE",
    "business_url": "https://github.com/LuisEduardoGE/stripe-templates",
}


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_signup_creates_account_and_seller(client, fake, settings):
    r = client.post("/sellers/new", data={"email": "seller@example.com", "display_name": "Jenny's mugs"})
    assert r.status_code == 303
    assert r.headers["location"] == "/dashboard"
    assert fake.count("v2.accounts.create") == 1
    rows = sqlite3.connect(settings.database_path).execute("SELECT stripe_account_id FROM sellers").fetchall()
    assert rows == [("acct_test_1",)]


def test_signup_requires_email_and_name(client, fake):
    r = client.post("/sellers/new", data={"email": "", "display_name": ""})
    assert r.status_code == 400
    assert fake.count("v2.accounts.create") == 0


@pytest.mark.parametrize("path", ["/onboarding/details", "/onboarding/bank", "/onboarding/terms", "/dashboard"])
def test_pages_without_session_redirect_to_signup(client, path):
    r = client.get(path)
    assert r.status_code == 303
    assert r.headers["location"] == "/sellers/new"


def test_dashboard_lists_missing_steps_in_order(seller, fake):
    fake.due("external_account", "identity.individual.surname")
    body = seller.get("/dashboard").text
    assert body.index('href="/onboarding/details"') < body.index('href="/onboarding/bank"')
    assert 'href="/onboarding/terms"' not in body


def test_dashboard_shows_requirement_error_next_to_step(seller, fake):
    fake.due("identity.individual.date_of_birth.day", error="The date of birth does not match")
    assert "The date of birth does not match" in seller.get("/dashboard").text


def test_dashboard_ready_to_sell(seller, fake):
    fake.transfers_status = "active"
    fake.balance = {"available": [], "pending": [{"amount": 2250, "currency": "eur"}]}
    body = seller.get("/dashboard").text
    assert "Ready to sell" in body
    assert 'href="/shop/1"' in body
    assert "22.50" in body


def test_dashboard_waiting_for_stripe(seller, fake):
    fake.transfers_status = "pending"
    body = seller.get("/dashboard").text
    assert "Stripe is checking your details" in body
    assert fake.count("v1.balance.retrieve") == 0


def test_unknown_requirement_offers_stripe_fallback(seller, fake):
    fake.due("risk.review")
    assert 'action="/dashboard/verify-with-stripe"' in seller.get("/dashboard").text
    r = seller.post("/dashboard/verify-with-stripe")
    assert r.status_code == 303
    assert r.headers["location"].startswith("https://connect.stripe.com/")
    params, _ = fake.last("v2.account_links.create")
    assert params["use_case"]["account_update"] == {
        "refresh_url": "https://platform.example/dashboard",
        "return_url": "https://platform.example/dashboard",
    }


def test_details_valid_updates_stripe(seller, fake):
    r = seller.post("/onboarding/details", data=DETAILS_FORM)
    assert r.status_code == 303
    params, _ = fake.last("v2.accounts.update")
    assert params["_id"] == "acct_test_1"
    assert params["identity"]["individual"]["surname"] == "Rosen"


def test_details_field_error_rerenders_without_calling_stripe(seller, fake):
    r = seller.post("/onboarding/details", data={**DETAILS_FORM, "dob": "2030-01-01"})
    assert r.status_code == 400
    assert "future" in r.text
    assert 'value="Jenny"' in r.text  # what the seller typed is kept
    assert fake.count("v2.accounts.update") == 0


def test_details_stripe_rejection_is_400_with_stripe_message(seller, fake):
    fake.raise_on["v2.accounts.update"] = stripe.InvalidRequestError("Invalid URL.", param=None)
    r = seller.post("/onboarding/details", data=DETAILS_FORM)
    assert r.status_code == 400
    assert "Invalid URL." in r.text


def test_stripe_outage_is_502(seller, fake):
    fake.raise_on["v2.accounts.update"] = stripe.APIConnectionError("down")
    r = seller.post("/onboarding/details", data=DETAILS_FORM)
    assert r.status_code == 502
    assert "try again" in r.text


def test_bank_normalizes_iban(seller, fake):
    r = seller.post("/onboarding/bank", data={"iban": "be62 5100 0754 7061", "holder": "Jenny Rosen"})
    assert r.status_code == 303
    params, _ = fake.last("v1.external_accounts.create")
    assert params["external_account"]["account_number"] == "BE62510007547061"


def test_bank_bad_iban_is_field_error(seller, fake):
    r = seller.post("/onboarding/bank", data={"iban": "BE00510007547061", "holder": "Jenny Rosen"})
    assert r.status_code == 400
    assert "check digits" in r.text
    assert fake.count("v1.external_accounts.create") == 0


def test_terms_page_links_both_agreements(seller):
    body = seller.get("/onboarding/terms").text
    assert "https://stripe.com/legal/ssa" in body
    assert "https://stripe.com/connect-account/legal/full" in body


def test_terms_require_checkbox(seller, fake):
    r = seller.post("/onboarding/terms", data={})
    assert r.status_code == 400
    assert fake.count("v2.accounts.update") == 0


def test_terms_record_client_ip_and_user_agent(seller, fake):
    r = seller.post("/onboarding/terms", data={"accept": "yes"}, headers={"User-Agent": "Mozilla/5.0 test"})
    assert r.status_code == 303
    params, _ = fake.last("v2.accounts.update")
    tos = params["identity"]["attestations"]["terms_of_service"]["account"]
    assert (tos["ip"], tos["user_agent"]) == (BUYER_IP, "Mozilla/5.0 test")
    assert tos["date"].endswith("Z")


def test_document_upload(seller, fake):
    r = seller.post("/onboarding/document", files={"front": ("id-front.png", b"\x89PNG", "image/png")})
    assert r.status_code == 303
    assert fake.count("v1.files.create") == 1
    params, _ = fake.last("v2.accounts.update")
    assert params["identity"]["individual"]["documents"]["primary_verification"]["front_back"] == {
        "front": "file_test_2"
    }


def test_document_requires_front(seller, fake):
    r = seller.post("/onboarding/document", files={"front": ("empty.png", b"", "image/png")})
    assert r.status_code == 400
    assert fake.count("v1.files.create") == 0


def test_personal_details_are_never_stored_or_logged(seller, fake, settings, caplog):
    caplog.set_level(logging.DEBUG)
    seller.post("/onboarding/details", data=DETAILS_FORM)
    seller.post("/onboarding/bank", data={"iban": "BE62510007547061", "holder": "Jenny Rosen"})
    seller.post("/onboarding/terms", data={"accept": "yes"})
    dump = "\n".join(sqlite3.connect(settings.database_path).iterdump())
    for secret in ("Rosen", "1901", "BE62510007547061", "address_full_match"):
        assert secret not in dump
        assert secret not in caplog.text


@pytest.mark.parametrize(
    "headers",
    [{"Origin": "https://evil.example"}, {"Referer": "https://evil.example/page"}, {"Origin": "null"}],
)
def test_cross_site_post_is_rejected(client, fake, headers):
    r = client.post("/sellers/new", data={"email": "a@example.com", "display_name": "A"}, headers=headers)
    assert r.status_code == 403
    assert fake.count("v2.accounts.create") == 0
    assert "set-cookie" not in r.headers


def test_same_origin_post_is_allowed(client, fake):
    r = client.post(
        "/sellers/new",
        data={"email": "a@example.com", "display_name": "A"},
        headers={"Origin": "https://platform.example"},
    )
    assert r.status_code == 303


@pytest.mark.parametrize(
    ("upload", "message"),
    [
        (("id.txt", b"hello", "text/plain"), "PNG or JPEG"),
        (("big.png", b"\x89PNG" + b"0" * (10 * 1024 * 1024), "image/png"), "10 MB"),
    ],
)
def test_document_rejects_wrong_type_or_oversize(seller, fake, upload, message):
    r = seller.post("/onboarding/document", files={"front": upload})
    assert r.status_code == 400
    assert message in r.text
    assert fake.count("v1.files.create") == 0


def test_misconfigured_stripe_key_is_logged_not_called_an_outage(seller, fake, caplog):
    fake.raise_on["v2.accounts.update"] = stripe.AuthenticationError(
        "Invalid API Key provided", headers={"request-id": "req_abc123"}
    )
    with caplog.at_level(logging.ERROR):
        r = seller.post("/onboarding/details", data=DETAILS_FORM)
    assert r.status_code == 500
    assert "try again in a minute" not in r.text
    assert "AuthenticationError" in caplog.text
    assert "req_abc123" in caplog.text
    assert DETAILS_FORM["surname"] not in caplog.text


def test_dashboard_ready_when_only_eventually_due_items_remain(seller, fake):
    fake.transfers_status = "active"
    fake.due("external_account", deadline="eventually_due")
    body = seller.get("/dashboard").text
    assert "Ready to sell" in body
    assert "Stripe will need this later" in body
    assert 'href="/onboarding/bank"' in body


def test_dashboard_does_not_send_seller_to_redo_what_stripe_is_reviewing(seller, fake):
    fake.due("identity.individual.surname", awaiting="stripe")
    body = seller.get("/dashboard").text
    assert "/onboarding/details" not in body
    assert "Stripe is checking" in body
