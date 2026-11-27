from __future__ import annotations

import pytest

from app.requirements import Requirement, plan_steps


def req(field: str, error: str | None = None, status: str = "currently_due", awaiting: str = "user") -> Requirement:
    return Requirement(field=field, status=status, error=error, awaiting=awaiting)


@pytest.mark.parametrize(
    ("field", "step"),
    [
        ("identity.individual.given_name", "details"),
        ("identity.individual.date_of_birth.year", "details"),
        ("identity.individual.address.postal_code", "details"),
        ("defaults.profile.business_url", "details"),
        ("external_account", "bank"),
        ("identity.attestations.terms_of_service.account.ip", "terms"),
        ("identity.individual.documents.primary_verification", "document"),
    ],
)
def test_field_maps_to_page(field, step):
    assert plan_steps([req(field)]).steps == [step]


def test_terms_come_first_then_details_bank():
    # Terms first: if Stripe evaluates the account before the ToS arrives, the capability goes
    # "restricted" and recovers only ~1 min later (measured in the sandbox). Terms-first: active in ~10 s.
    plan = plan_steps(
        [
            req("identity.attestations.terms_of_service.account.date"),
            req("external_account"),
            req("identity.individual.surname"),
            req("identity.individual.given_name"),
        ]
    )
    assert plan.steps == ["terms", "details", "bank"]


def test_unmapped_requirement_goes_to_fallback():
    unknown = req("risk.review")
    plan = plan_steps([unknown, req("external_account")])
    assert plan.steps == ["bank"]
    assert plan.unknown == [unknown]


def test_errors_are_grouped_by_step():
    plan = plan_steps([req("identity.individual.date_of_birth.day", error="The date of birth does not match")])
    assert plan.errors == {"details": ["The date of birth does not match"]}


def test_empty_plan():
    plan = plan_steps([])
    assert (plan.steps, plan.unknown, plan.errors) == ([], [], {})


@pytest.mark.parametrize(
    "field",
    [
        "identity.individual.phone",
        "identity.individual.id_numbers",
        "identity.individual.nationalities",
        "identity.individual.address.state",
        "identity.individual.documents.proof_of_address",
        "identity.individual.documents.secondary_verification",
        "identity.individual.verification.document",
    ],
)
def test_fields_no_page_collects_go_to_fallback(field):
    # The details page sends only name, birth date, address line1/city/postal code/country and website;
    # sending the seller there for anything else would loop forever.
    plan = plan_steps([req(field)])
    assert plan.steps == []
    assert [r.field for r in plan.unknown] == [field]


def test_requirement_stripe_is_reviewing_is_not_a_step():
    plan = plan_steps([req("identity.individual.surname", awaiting="stripe"), req("risk.review", awaiting="stripe")])
    assert plan.steps == []
    assert plan.unknown == []
    assert plan.reviewing is True


def test_eventually_due_is_listed_for_later_not_blocking():
    plan = plan_steps([req("external_account", status="eventually_due"), req("risk.review", status="eventually_due")])
    assert plan.steps == []
    assert plan.unknown == []
    assert plan.later == ["bank"]


def test_past_due_blocks():
    assert plan_steps([req("external_account", status="past_due")]).steps == ["bank"]
