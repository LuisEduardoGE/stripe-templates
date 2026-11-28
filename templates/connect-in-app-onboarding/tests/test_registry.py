from __future__ import annotations

import typing
from datetime import date

import typing_extensions
from stripe.params.v2.core import AccountUpdateParams

from app.registry import (
    DOCUMENTS,
    REGISTRY,
    Requirement,
    build_update,
    plan,
    step_for,
)


def _typed_dicts(tp: object) -> list[type]:
    """Every TypedDict reachable from an annotation, through NotRequired, List and Union."""
    if typing_extensions.is_typeddict(tp):
        return [tp]  # type: ignore[list-item]
    found: list[type] = []
    for arg in typing.get_args(tp):
        found += _typed_dicts(arg)
    return found


def _resolves(path: tuple[str, ...]) -> bool:
    candidates: list[type] = [AccountUpdateParams]
    for i, key in enumerate(path):
        nxt: list[type] = []
        hit = False
        for td in candidates:
            hints = typing_extensions.get_type_hints(td)
            if key in hints:
                hit = True
                nxt += _typed_dicts(hints[key])
        if not hit:
            return False
        if i < len(path) - 1 and not nxt:
            return False
        candidates = nxt
    return True


def test_every_registry_param_path_exists_in_the_sdk():
    for spec in REGISTRY.values():
        assert _resolves(spec.param), f"{spec.field}: {spec.param} is not in AccountUpdateParams"
    for key in DOCUMENTS:
        assert _resolves(("identity", "individual", "documents", key)), key


def test_step_for_walks_up_to_registry_key():
    assert step_for("identity.individual.date_of_birth.day") == "details"
    assert step_for("identity.individual.address.state") == "extra"
    assert step_for("external_account") == "bank"
    assert step_for("identity.attestations.terms_of_service.account.date") == "terms"
    assert step_for("identity.individual.documents.primary_verification") == "documents"


def test_unknown_fields_have_no_step():
    assert step_for("identity.individual.relationship.title") is None
    assert step_for("risk.review") is None


def _state(p, step):
    return next(s for s in p.steps if s.id == step)


def test_plan_orders_steps_and_marks_states():
    p = plan(
        [
            Requirement("identity.attestations.terms_of_service.account", "currently_due"),
            Requirement("identity.individual.surname", "currently_due", "Name does not match"),
            Requirement("identity.individual.phone", "currently_due"),
        ]
    )
    assert [s.id for s in p.steps] == ["terms", "details", "bank", "extra"]
    assert [s.state for s in p.steps] == ["todo", "problem", "done", "todo"]
    assert _state(p, "details").errors == ["Name does not match"]
    assert [f.field for f in p.fields] == ["identity.individual.surname", "identity.individual.phone"]
    assert p.documents == []


def test_plan_lists_documents_when_requested():
    p = plan([Requirement("identity.individual.documents.primary_verification", "currently_due")])
    assert p.documents == ["primary_verification"]
    assert [s.id for s in p.steps] == ["terms", "details", "bank", "documents"]
    assert _state(p, "documents").state == "todo"


def test_plan_review_and_later():
    p = plan(
        [
            Requirement("identity.individual.given_name", "currently_due", awaiting="stripe"),
            Requirement("identity.individual.phone", "eventually_due"),
        ]
    )
    assert p.reviewing is True
    assert _state(p, "details").state == "review"
    assert _state(p, "extra").state == "later"
    assert p.fields == []
    assert [f.field for f in p.later] == ["identity.individual.phone"]


def test_plan_unknown_blocking_field_listed():
    p = plan(
        [
            Requirement("identity.individual.relationship.title", "currently_due"),
            Requirement("risk.review", "eventually_due"),
        ]
    )
    assert p.unknown == ["identity.individual.relationship.title"]


def test_plan_deduplicates_subfields():
    p = plan(
        [
            Requirement("identity.individual.date_of_birth.day", "currently_due"),
            Requirement("identity.individual.date_of_birth.year", "currently_due"),
        ]
    )
    assert [f.field for f in p.fields] == ["identity.individual.date_of_birth"]


def test_build_update_nests_params_and_country():
    params, errors = build_update(
        {"identity.individual.address.line1": "Rue 1", "identity.individual.address.city": "Liege"}
    )
    assert errors == {}
    assert params == {"identity": {"individual": {"address": {"line1": "Rue 1", "city": "Liege", "country": "BE"}}}}


def test_build_update_collects_field_errors():
    today = date.today()
    _, errors = build_update(
        {
            "identity.individual.phone": "123",
            "identity.individual.date_of_birth": f"{today.year - 10}-01-01",
            "defaults.profile.business_url": "http://shop.example",
            "identity.individual.legal_gender": "other",
            "identity.individual.given_name": "  ",
        }
    )
    assert set(errors) == {
        "identity.individual.phone",
        "identity.individual.date_of_birth",
        "defaults.profile.business_url",
        "identity.individual.legal_gender",
        "identity.individual.given_name",
    }


def test_build_update_valid_values():
    params, errors = build_update(
        {
            "identity.individual.date_of_birth": "1990-02-03",
            "identity.individual.phone": "+32470123456",
            "identity.individual.nationalities": "be",
            "identity.individual.political_exposure": "none",
            "defaults.profile.business_url": "https://shop.example",
        }
    )
    assert errors == {}
    assert params["identity"]["individual"]["date_of_birth"] == {"day": 3, "month": 2, "year": 1990}
    assert params["identity"]["individual"]["nationalities"] == ["BE"]
    assert params["defaults"] == {"profile": {"business_url": "https://shop.example"}}


def test_id_number_is_be_nrn():
    params, errors = build_update({"identity.individual.id_numbers": "85.07.30-033.28"})
    assert errors == {}
    assert params["identity"]["individual"]["id_numbers"] == [{"type": "be_nrn", "value": "85073003328"}]
    _, errors = build_update({"identity.individual.id_numbers": "123"})
    assert "identity.individual.id_numbers" in errors


def test_build_update_rejects_unknown_keys():
    _, errors = build_update({"identity.individual.relationship.title": "x"})
    assert "identity.individual.relationship.title" in errors
