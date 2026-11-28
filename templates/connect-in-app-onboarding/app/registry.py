"""The fields the platform can collect, and how Stripe's requirements map onto them.

Stripe says *what* is missing (``requirements.entries[].description``, e.g.
``identity.individual.surname``). This module decides *where* the seller supplies it (which step),
how it is validated, and where it goes in the Accounts v2 update. Anything not listed here is
something the API cannot satisfy (a risk review, a field added after this template was written) and
is reported as ``unknown`` instead of being guessed at.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Literal

Step = Literal["terms", "details", "bank", "documents", "extra"]
STEP_ORDER: tuple[Step, ...] = ("terms", "details", "bank", "documents", "extra")
ALWAYS_LISTED: tuple[Step, ...] = ("terms", "details", "bank")
Kind = Literal["text", "url", "date", "country", "country_multi", "select", "phone", "id_number", "email"]
BLOCKING = {"currently_due", "past_due"}
MIN_AGE = 18
COUNTRY = "BE"

_PHONE = re.compile(r"^\+[1-9]\d{6,14}$")
_COUNTRY_CODE = re.compile(r"^[A-Za-z]{2}$")
_ADDRESS = ("identity", "individual", "address")


def _text(raw: str) -> str:
    value = raw.strip()
    if not value:
        raise ValueError("This field is required")
    return value


def _url(raw: str) -> str:
    value = _text(raw)
    if not value.startswith("https://"):
        raise ValueError("Website must start with https://")
    return value


def _email(raw: str) -> str:
    value = _text(raw)
    if "@" not in value:
        raise ValueError("Enter a valid email address")
    return value


def _phone(raw: str) -> str:
    value = re.sub(r"[ ().-]", "", _text(raw))
    if not _PHONE.match(value):
        raise ValueError("Enter the number with its country code, for example +32 470 12 34 56")
    return value


def _age(born: date, today: date) -> int:
    return today.year - born.year - ((today.month, today.day) < (born.month, born.day))


def _date_of_birth(raw: str) -> dict[str, int]:
    try:
        born = date.fromisoformat(_text(raw))
    except ValueError:
        raise ValueError("Use the format YYYY-MM-DD") from None
    today = date.today()
    if born > today:
        raise ValueError("Date of birth can't be in the future")
    if _age(born, today) < MIN_AGE:
        raise ValueError(f"Sellers must be at least {MIN_AGE}")
    return {"day": born.day, "month": born.month, "year": born.year}


def _countries(raw: str) -> list[str]:
    codes = [c.strip() for c in _text(raw).split(",") if c.strip()]
    if not codes or not all(_COUNTRY_CODE.match(c) for c in codes):
        raise ValueError("Choose a country")
    return [c.upper() for c in codes]


def _be_nrn(raw: str) -> list[dict[str, str]]:
    digits = re.sub(r"[.\- ]", "", _text(raw))
    if not re.fullmatch(r"\d{11}", digits):
        raise ValueError("A Belgian national register number has 11 digits, for example 85.07.30-033.28")
    return [{"type": "be_nrn", "value": digits}]


@dataclass(frozen=True)
class FieldSpec:
    field: str
    label: str
    kind: Kind
    step: Step
    param: tuple[str, ...]
    options: tuple[tuple[str, str], ...] = ()
    parse: Callable[[str], Any] | None = None  # raises ValueError(message)


def _spec(
    name: str, label: str, kind: Kind, step: Step, parse: Callable[[str], Any] | None = None, **kw: Any
) -> FieldSpec:
    return FieldSpec(name, label, kind, step, tuple(name.split(".")), parse=parse, **kw)


_IND = "identity.individual."
_SPECS = [
    _spec(_IND + "given_name", "First name", "text", "details", _text),
    _spec(_IND + "surname", "Last name", "text", "details", _text),
    _spec(_IND + "date_of_birth", "Date of birth", "date", "details", _date_of_birth),
    _spec(_IND + "address.line1", "Street", "text", "details", _text),
    _spec(_IND + "address.city", "City", "text", "details", _text),
    _spec(_IND + "address.postal_code", "Postal code", "text", "details", _text),
    _spec("defaults.profile.business_url", "Website", "url", "details", _url),
    _spec(_IND + "address.line2", "Address line 2", "text", "extra", _text),
    _spec(_IND + "address.state", "Province", "text", "extra", _text),
    _spec(_IND + "phone", "Phone", "phone", "extra", _phone),
    _spec(_IND + "email", "Email", "email", "extra", _email),
    _spec(_IND + "nationalities", "Nationality", "country_multi", "extra", _countries),
    _spec(
        _IND + "political_exposure",
        "Politically exposed person?",
        "select",
        "extra",
        options=(("none", "No"), ("existing", "Yes")),
    ),
    _spec(
        _IND + "legal_gender",
        "Legal gender",
        "select",
        "extra",
        options=(("female", "Female"), ("male", "Male")),
    ),
    _spec(_IND + "id_numbers", "National register number", "id_number", "extra", _be_nrn),
]
REGISTRY: dict[str, FieldSpec] = {s.field: s for s in _SPECS}

# Upload shape of each document the account update accepts (from the SDK's ...Documents* TypedDicts).
DOCUMENTS: dict[str, Literal["front_back", "files"]] = {
    "primary_verification": "front_back",
    "secondary_verification": "front_back",
    "passport": "files",
    "visa": "files",
    "company_authorization": "files",
}

_DOCUMENTS_PREFIX = _IND + "documents."
_SPECIAL: dict[str, Step] = {
    "external_account": "bank",
    "identity.attestations.terms_of_service.account": "terms",
}


def step_for(field_name: str) -> Step | None:
    """`date_of_birth.day` belongs to `date_of_birth`, `...account.ip` to `...account`, and so on."""
    name = field_name
    while name:
        if name in REGISTRY:
            return REGISTRY[name].step
        if name in _SPECIAL:
            return _SPECIAL[name]
        if name.startswith(_DOCUMENTS_PREFIX) and name.count(".") == _DOCUMENTS_PREFIX.count("."):
            return "documents"
        name = name.rpartition(".")[0]
    return None


def spec_for(field_name: str) -> FieldSpec | None:
    name = field_name
    while name:
        if name in REGISTRY:
            return REGISTRY[name]
        name = name.rpartition(".")[0]
    return None


def field_for_param(param: str | None) -> str | None:
    """Registry field for a Stripe error param, bracketed (`a[b][c]`) or dotted, or None."""
    if not param:
        return None
    dotted = param.replace("]", "").replace("[", ".").strip(".")
    spec = spec_for(dotted)
    return spec.field if spec else None


@dataclass(frozen=True)
class Requirement:
    field: str
    status: str  # minimum_deadline.status: currently_due | past_due | eventually_due
    error: str | None = None
    awaiting: str = "user"  # awaiting_action_from: "user" (the seller) or "stripe" (Stripe is reviewing)


@dataclass
class StepState:
    id: Step
    state: Literal["done", "todo", "review", "later", "problem"]
    errors: list[str] = field(default_factory=list)


@dataclass
class Plan:
    steps: list[StepState] = field(default_factory=list)
    fields: list[FieldSpec] = field(default_factory=list)  # blocking, asked now
    later: list[FieldSpec] = field(default_factory=list)  # eventually_due: shown, not blocking
    documents: list[str] = field(default_factory=list)
    unknown: list[str] = field(default_factory=list)
    reviewing: bool = False  # Stripe is checking something the seller already sent
    field_errors: dict[str, str] = field(default_factory=dict)

    @property
    def blocking(self) -> bool:
        """True while the seller still owes Stripe something."""
        return any(s.state in ("todo", "problem") for s in self.steps) or bool(self.unknown)


def _document_key(field_name: str) -> str | None:
    key = field_name.removeprefix(_DOCUMENTS_PREFIX).split(".")[0]
    return key if key in DOCUMENTS else None


def plan(reqs: list[Requirement]) -> Plan:
    p = Plan()
    now: dict[Step, list[Requirement]] = {}
    review: set[Step] = set()
    later: set[Step] = set()
    for r in reqs:
        step = step_for(r.field)
        if r.awaiting != "user":
            p.reviewing = True
            if step:
                review.add(step)
            continue
        if r.status not in BLOCKING:
            # Unmapped later entries are skipped: Stripe makes them currently_due in time.
            if step:
                later.add(step)
                spec = spec_for(r.field)
                if spec and spec not in p.later:
                    p.later.append(spec)
            continue
        if step is None or (step == "documents" and _document_key(r.field) is None):
            p.unknown.append(r.field)
            continue
        now.setdefault(step, []).append(r)
        if step == "documents":
            key = _document_key(r.field)
            if key and key not in p.documents:
                p.documents.append(key)
        spec = spec_for(r.field)
        if spec:
            if spec not in p.fields:
                p.fields.append(spec)
            if r.error:
                p.field_errors.setdefault(spec.field, r.error)

    order = {s.field: i for i, s in enumerate(REGISTRY.values())}
    p.fields.sort(key=lambda s: order[s.field])
    p.later = [s for s in sorted(p.later, key=lambda s: order[s.field]) if s not in p.fields]

    for step in STEP_ORDER:
        entries = now.get(step, [])
        errors = [r.error for r in entries if r.error]
        if entries:
            state: Literal["done", "todo", "review", "later", "problem"] = "problem" if errors else "todo"
        elif step in review:
            state = "review"
        elif step in later:
            state = "later"
        elif step in ALWAYS_LISTED:
            state = "done"
        else:
            continue
        p.steps.append(StepState(step, state, errors))
    return p


def _put(tree: dict[str, Any], path: tuple[str, ...], value: Any) -> None:
    for key in path[:-1]:
        tree = tree.setdefault(key, {})
    tree[path[-1]] = value


def _has_address(params: dict[str, Any]) -> bool:
    return bool(params.get("identity", {}).get("individual", {}).get("address"))


def build_update(values: dict[str, str]) -> tuple[dict[str, Any], dict[str, str]]:
    """Validate submitted values and nest them into an Accounts v2 update. Returns (params, errors)."""
    params: dict[str, Any] = {}
    errors: dict[str, str] = {}
    for name, raw in values.items():
        spec = REGISTRY.get(name)
        if spec is None:
            errors[name] = "This field can't be set here"
            continue
        try:
            if spec.options:
                value = raw.strip()
                if value not in {v for v, _ in spec.options}:
                    raise ValueError("Choose one of the options")
            else:
                assert spec.parse is not None
                value = spec.parse(raw)
        except ValueError as exc:
            errors[name] = str(exc)
            continue
        _put(params, spec.param, value)
    if not errors and _has_address(params):
        # The platform only serves Belgium, so the seller is never asked for the country.
        _put(params, (*_ADDRESS, "country"), COUNTRY)
    return params, errors
