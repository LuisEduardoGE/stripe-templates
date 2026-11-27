"""Map Stripe's requirement fields to the platform page that collects them.

Stripe tells the platform *what* is missing (`requirements.entries[].description`, e.g.
`identity.individual.surname`); the platform decides *where* the seller fixes it. Anything this
table doesn't know is something the API can't satisfy (risk review, liveness check, a field
added after this template was written) and goes to the Stripe-hosted fallback.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

Step = Literal["details", "bank", "terms", "document"]
STEP_ORDER: tuple[Step, ...] = ("terms", "details", "bank", "document")

# Only the fields a page really sends. A prefix like `identity.individual.` would also catch phone,
# id_numbers or proof_of_address, which no page collects: the seller would resubmit forever.
_DETAILS = {
    "identity.individual.given_name",
    "identity.individual.surname",
    "identity.individual.date_of_birth",
    "identity.individual.address.line1",
    "identity.individual.address.city",
    "identity.individual.address.postal_code",
    "identity.individual.address.country",
    "defaults.profile.business_url",
}
_FIELDS: dict[str, Step] = {
    **dict.fromkeys(_DETAILS, "details"),
    "external_account": "bank",
    "identity.attestations.terms_of_service.account": "terms",
    "identity.individual.documents.primary_verification": "document",
}
BLOCKING = {"currently_due", "past_due"}


@dataclass(frozen=True)
class Requirement:
    field: str
    status: str  # minimum_deadline.status: currently_due | past_due | eventually_due
    error: str | None = None
    awaiting: str = "user"  # awaiting_action_from: "user" (the seller) or "stripe" (Stripe is reviewing)


@dataclass
class Plan:
    steps: list[Step] = field(default_factory=list)
    unknown: list[Requirement] = field(default_factory=list)
    errors: dict[Step, list[str]] = field(default_factory=dict)
    later: list[Step] = field(default_factory=list)  # eventually_due: shown, but not blocking
    reviewing: bool = False  # Stripe is checking something the seller already sent


def step_for(field_name: str) -> Step | None:
    """`date_of_birth.day` belongs to `date_of_birth`, `...account.ip` to `...account`, and so on."""
    name = field_name
    while name:
        if name in _FIELDS:
            return _FIELDS[name]
        name = name.rpartition(".")[0]
    return None


def plan_steps(reqs: list[Requirement]) -> Plan:
    plan = Plan()
    now: set[Step] = set()
    later: set[Step] = set()
    for r in reqs:
        if r.awaiting != "user":
            plan.reviewing = True
            continue
        step = step_for(r.field)
        if r.status not in BLOCKING:
            # Not needed yet. Unmapped ones are skipped: Stripe makes them currently_due in time,
            # and then they reach the fallback.
            if step:
                later.add(step)
            continue
        if step is None:
            plan.unknown.append(r)
            continue
        now.add(step)
        if r.error:
            plan.errors.setdefault(step, []).append(r.error)
    plan.steps = [s for s in STEP_ORDER if s in now]
    plan.later = [s for s in STEP_ORDER if s in later and s not in now]
    return plan
