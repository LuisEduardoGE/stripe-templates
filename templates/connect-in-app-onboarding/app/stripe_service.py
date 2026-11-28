"""Every Stripe call the platform makes, in one place.

This is the only module that knows Stripe's request and response shapes. SDK objects are turned into
plain dicts with ``.to_dict()`` right here, so the rest of the app never touches ``StripeObject``.
"""

from __future__ import annotations

from typing import Any

import stripe

CURRENCY = "eur"
COUNTRY = "be"


def build_client(secret_key: str, ca_bundle: str | None = None) -> stripe.StripeClient:
    if ca_bundle:
        stripe.ca_bundle_path = ca_bundle
    return stripe.StripeClient(secret_key)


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
