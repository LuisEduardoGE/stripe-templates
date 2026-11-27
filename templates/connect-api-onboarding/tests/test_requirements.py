from __future__ import annotations

import pytest

from app.requirements import Requirement, plan_steps


def req(field: str, error: str | None = None) -> Requirement:
    return Requirement(field=field, status="currently_due", error=error)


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


def test_steps_are_deduplicated_and_ordered():
    plan = plan_steps(
        [
            req("identity.attestations.terms_of_service.account.date"),
            req("external_account"),
            req("identity.individual.surname"),
            req("identity.individual.given_name"),
        ]
    )
    assert plan.steps == ["details", "bank", "terms"]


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
