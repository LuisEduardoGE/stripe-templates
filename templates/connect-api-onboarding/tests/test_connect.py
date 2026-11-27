from __future__ import annotations

from datetime import UTC, date, datetime

import pytest

from app.connect import ConnectService
from app.requirements import Requirement
from app.validation import IndividualDetails
from tests.fakes import FakeStripe

DETAILS = IndividualDetails(
    given_name="Jenny",
    surname="Rosen",
    dob=date(1901, 1, 1),
    line1="address_full_match",
    city="Brussels",
    postal_code="1000",
    country="BE",
    business_url="https://github.com/LuisEduardoGE/stripe-templates",
)


@pytest.fixture
def fake() -> FakeStripe:
    return FakeStripe()


@pytest.fixture
def svc(fake: FakeStripe) -> ConnectService:
    return ConnectService(fake, fee_percent=10)


def test_create_account_is_platform_controlled_recipient(svc, fake):
    account_id = svc.create_account("seller@example.com", "Jenny's mugs")
    params, _ = fake.last("v2.accounts.create")
    assert account_id == "acct_test_1"
    assert params["dashboard"] == "none"
    assert params["identity"] == {"country": "be", "entity_type": "individual"}
    assert params["contact_email"] == "seller@example.com"
    assert params["display_name"] == "Jenny's mugs"
    assert params["configuration"]["recipient"]["capabilities"]["stripe_balance"]["stripe_transfers"] == {
        "requested": True
    }
    assert params["defaults"] == {
        "currency": "eur",
        "responsibilities": {"fees_collector": "application", "losses_collector": "application"},
    }


def test_update_details_sends_v2_identity(svc, fake):
    svc.update_details("acct_1", DETAILS)
    params, _ = fake.last("v2.accounts.update")
    assert params["_id"] == "acct_1"
    assert params["defaults"] == {"profile": {"business_url": "https://github.com/LuisEduardoGE/stripe-templates"}}
    assert params["identity"]["individual"] == {
        "given_name": "Jenny",
        "surname": "Rosen",
        "date_of_birth": {"day": 1, "month": 1, "year": 1901},
        "address": {"line1": "address_full_match", "city": "Brussels", "postal_code": "1000", "country": "be"},
    }


def test_add_bank_account_uses_v1_external_accounts(svc, fake):
    last4 = svc.add_bank_account("acct_1", "BE62510007547061", "Jenny Rosen")
    params, _ = fake.last("v1.external_accounts.create")
    assert last4 == "7061"
    assert params["_id"] == "acct_1"
    # A replacement IBAN (after Stripe rejects the first) must become the payout account.
    assert params["default_for_currency"] is True
    assert params["external_account"] == {
        "object": "bank_account",
        "country": "BE",
        "currency": "eur",
        "account_number": "BE62510007547061",
        "account_holder_name": "Jenny Rosen",
    }


def test_accept_terms_records_date_ip_and_user_agent(svc, fake):
    svc.accept_terms("acct_1", "203.0.113.10", "Mozilla/5.0", datetime(2026, 11, 27, 9, 30, 0, tzinfo=UTC))
    params, _ = fake.last("v2.accounts.update")
    assert params["identity"]["attestations"]["terms_of_service"]["account"] == {
        "date": "2026-11-27T09:30:00Z",
        "ip": "203.0.113.10",
        "user_agent": "Mozilla/5.0",
    }


def test_upload_document_uploads_on_connected_account_then_links(svc, fake):
    svc.upload_document("acct_1", ("front.png", b"\x89PNG front"), ("back.png", b"\x89PNG back"))
    files = [(p, o) for name, p, o in fake.calls if name == "v1.files.create"]
    assert len(files) == 2
    assert all(p["purpose"] == "identity_document" for p, _ in files)
    assert all(o == {"stripe_account": "acct_1"} for _, o in files)
    params, _ = fake.last("v2.accounts.update")
    assert params["identity"]["individual"]["documents"]["primary_verification"] == {
        "type": "front_back",
        "front_back": {"front": "file_test_1", "back": "file_test_2"},
    }


def test_upload_document_front_only(svc, fake):
    svc.upload_document("acct_1", ("front.png", b"x"), None)
    params, _ = fake.last("v2.accounts.update")
    assert params["identity"]["individual"]["documents"]["primary_verification"]["front_back"] == {
        "front": "file_test_1"
    }


def test_status_maps_entries_and_capability(svc, fake):
    fake.due("external_account")
    fake.due("identity.individual.date_of_birth.day", error="The date of birth does not match")
    fake.transfers_status = "restricted"
    status = svc.status("acct_1")
    params, _ = fake.last("v2.accounts.retrieve")
    assert params["include"] == ["requirements", "configuration.recipient"]
    assert status.transfers == "restricted"
    assert status.requirements == [
        Requirement("external_account", "currently_due", None),
        Requirement("identity.individual.date_of_birth.day", "currently_due", "The date of birth does not match"),
    ]


def test_status_with_no_requirements_block(svc, fake):
    fake.transfers_status = "active"
    assert svc.status("acct_1").requirements == []


def test_remediation_link_is_account_update(svc, fake):
    url = svc.remediation_link("acct_1", "https://p.example/r", "https://p.example/ok")
    params, _ = fake.last("v2.account_links.create")
    assert url.startswith("https://connect.stripe.com/")
    assert params == {
        "account": "acct_1",
        "use_case": {
            "type": "account_update",
            "account_update": {"refresh_url": "https://p.example/r", "return_url": "https://p.example/ok"},
        },
    }


def test_balance_sums_eur_and_lists_transfers(svc, fake):
    fake.balance = {
        "available": [{"amount": 100, "currency": "eur"}, {"amount": 999, "currency": "usd"}],
        "pending": [{"amount": 2250, "currency": "eur"}],
    }
    fake.transfers = [{"id": "tr_1", "amount": 2250, "created": 1795800000}]
    bal = svc.balance("acct_1")
    _, opts = fake.last("v1.balance.retrieve")
    t_params, _ = fake.last("v1.transfers.list")
    assert opts == {"stripe_account": "acct_1"}
    assert t_params == {"destination": "acct_1", "limit": 5}
    assert (bal.available_cents, bal.pending_cents) == (100, 2250)
    assert bal.transfers == [("tr_1", 2250, 1795800000)]


def test_create_payment_is_destination_charge_with_fee(svc, fake):
    secret = svc.create_payment("acct_1", 2500, "k1")
    params, opts = fake.last("v1.payment_intents.create")
    assert secret == "pi_1_secret_x"
    assert opts == {"idempotency_key": "k1"}
    assert params["amount"] == 2500
    assert params["currency"] == "eur"
    assert params["application_fee_amount"] == 250
    assert params["transfer_data"] == {"destination": "acct_1"}
    assert params["automatic_payment_methods"] == {"enabled": True}
    assert "payment_method_types" not in params


def test_payment_status(svc, fake):
    fake.payment_status = "processing"
    assert svc.payment_status("pi_9") == "processing"


def test_status_reads_who_must_act(svc, fake):
    fake.due("identity.individual.surname", awaiting="stripe", deadline="eventually_due")
    (r,) = svc.status("acct_1").requirements
    assert (r.field, r.status, r.awaiting) == ("identity.individual.surname", "eventually_due", "stripe")
