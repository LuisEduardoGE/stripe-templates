"""Every Stripe call the platform makes, in one place.

This is the only module that knows Stripe's request and response shapes. SDK objects are turned into
plain dicts with ``.to_dict()`` right here, so the rest of the app never touches ``StripeObject``.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import stripe

from app.registry import Requirement

CURRENCY = "eur"
COUNTRY = "be"


def build_client(secret_key: str, ca_bundle: str | None = None) -> stripe.StripeClient:
    if ca_bundle:
        stripe.ca_bundle_path = ca_bundle
    return stripe.StripeClient(secret_key)


@dataclass(frozen=True)
class AccountStatus:
    requirements: list[Requirement]
    transfers: str  # active | pending | restricted | unsupported


class ConnectService:
    def __init__(self, client: Any, fee_percent: int) -> None:
        self.client = client
        self.fee_percent = fee_percent

    def create_account(self, email: str, display_name: str) -> str:
        """Accounts v2: a recipient (receives payouts) that is also a customer (pays the platform)."""
        account = self.client.v2.core.accounts.create(
            params={
                "contact_email": email,
                "display_name": display_name,
                # No Stripe Dashboard for the seller: every screen they see is the platform's.
                "dashboard": "none",
                "identity": {"country": COUNTRY, "entity_type": "individual"},
                "configuration": {
                    "customer": {},
                    "recipient": {"capabilities": {"stripe_balance": {"stripe_transfers": {"requested": True}}}},
                },
                "defaults": {
                    "currency": CURRENCY,
                    "responsibilities": {"fees_collector": "application", "losses_collector": "application"},
                },
            }
        )
        return account.id

    def update_fields(self, account_id: str, params: dict[str, Any]) -> None:
        self.client.v2.core.accounts.update(account_id, params=params)

    def accept_terms(self, account_id: str, ip: str, user_agent: str, when: datetime) -> None:
        stamp = when.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        self.update_fields(
            account_id,
            {
                "identity": {
                    "attestations": {
                        "terms_of_service": {"account": {"date": stamp, "ip": ip, "user_agent": user_agent}}
                    }
                }
            },
        )

    def status(self, account_id: str) -> AccountStatus:
        acct = self.client.v2.core.accounts.retrieve(
            account_id, params={"include": ["requirements", "configuration.recipient"]}
        ).to_dict()
        entries = (acct.get("requirements") or {}).get("entries") or []
        reqs = []
        for e in entries:
            errors = e.get("errors") or []
            error = (errors[0].get("description") or errors[0].get("code")) if errors else None
            deadline = (e.get("minimum_deadline") or {}).get("status", "")
            reqs.append(Requirement(e["description"], deadline, error, e.get("awaiting_action_from") or "user"))
        caps = ((acct.get("configuration") or {}).get("recipient") or {}).get("capabilities") or {}
        transfers = ((caps.get("stripe_balance") or {}).get("stripe_transfers") or {}).get("status", "unsupported")
        return AccountStatus(reqs, transfers)
