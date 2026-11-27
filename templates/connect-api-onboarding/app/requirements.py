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
STEP_ORDER: tuple[Step, ...] = ("details", "bank", "terms", "document")

# First matching prefix wins, so the more specific `documents` prefix comes before `identity.individual.`.
_PREFIXES: tuple[tuple[str, Step], ...] = (
    ("identity.individual.documents", "document"),
    ("identity.individual.verification", "document"),
    ("identity.individual.", "details"),
    ("defaults.profile.business_url", "details"),
    ("external_account", "bank"),
    ("identity.attestations.terms_of_service", "terms"),
)


@dataclass(frozen=True)
class Requirement:
    field: str
    status: str
    error: str | None = None


@dataclass
class Plan:
    steps: list[Step] = field(default_factory=list)
    unknown: list[Requirement] = field(default_factory=list)
    errors: dict[Step, list[str]] = field(default_factory=dict)


def step_for(field_name: str) -> Step | None:
    for prefix, step in _PREFIXES:
        if field_name.startswith(prefix):
            return step
    return None


def plan_steps(reqs: list[Requirement]) -> Plan:
    plan = Plan()
    found: set[Step] = set()
    for r in reqs:
        step = step_for(r.field)
        if step is None:
            plan.unknown.append(r)
            continue
        found.add(step)
        if r.error:
            plan.errors.setdefault(step, []).append(r.error)
    plan.steps = [s for s in STEP_ORDER if s in found]
    return plan
