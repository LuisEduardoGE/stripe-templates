"""Every Stripe call the platform makes, in one place.

This is the only module that knows Stripe's request and response shapes. SDK objects are turned into
plain dicts with ``.to_dict()`` right here, so the rest of the app never touches ``StripeObject``.

Accounts v2 (``/v2/core/accounts``) for the seller; v1 for the pieces v2 doesn't cover yet: EU bank
accounts (the v2 vault only has GB/US), file uploads, balance, transfers and PaymentIntents.
"""

from __future__ import annotations

import io
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import stripe

from app.requirements import Requirement
from app.validation import IndividualDetails, iban_country, platform_fee_cents

CURRENCY = "eur"


def build_client(secret_key: str, ca_bundle: str | None = None) -> stripe.StripeClient:
    if ca_bundle:
        stripe.ca_bundle_path = ca_bundle
    return stripe.StripeClient(secret_key)


@dataclass(frozen=True)
class AccountStatus:
    requirements: list[Requirement]
    transfers: str  # active | pending | restricted | unsupported


@dataclass(frozen=True)
class Balance:
    available_cents: int
    pending_cents: int
    transfers: list[tuple[str, int, int]]  # (transfer id, amount in cents, created unix time)


def _eur(entries: list[dict[str, Any]]) -> int:
    return sum(e.get("amount", 0) for e in entries if e.get("currency") == CURRENCY)


class ConnectService:
    def __init__(self, client: Any, fee_percent: int) -> None:
        self.client = client
        self.fee_percent = fee_percent

    # --- seller account -------------------------------------------------------------------------

    def create_account(self, email: str, display_name: str) -> str:
        account = self.client.v2.core.accounts.create(
            params={
                "contact_email": email,
                "display_name": display_name,
                # No Stripe Dashboard for the seller: every screen they see is the platform's.
                "dashboard": "none",
                "identity": {"country": "be", "entity_type": "individual"},
                "configuration": {
                    "recipient": {"capabilities": {"stripe_balance": {"stripe_transfers": {"requested": True}}}}
                },
                "defaults": {
                    "currency": CURRENCY,
                    "responsibilities": {"fees_collector": "application", "losses_collector": "application"},
                },
            }
        )
        return account.id

    def update_details(self, account_id: str, d: IndividualDetails) -> None:
        self.client.v2.core.accounts.update(
            account_id,
            params={
                "defaults": {"profile": {"business_url": d.business_url}},
                "identity": {
                    "individual": {
                        "given_name": d.given_name,
                        "surname": d.surname,
                        "date_of_birth": {"day": d.dob.day, "month": d.dob.month, "year": d.dob.year},
                        "address": {
                            "line1": d.line1,
                            "city": d.city,
                            "postal_code": d.postal_code,
                            "country": d.country.lower(),
                        },
                    }
                },
            },
        )

    def add_bank_account(self, account_id: str, iban: str, holder: str) -> str:
        bank = self.client.v1.accounts.external_accounts.create(
            account_id,
            params={
                "external_account": {
                    "object": "bank_account",
                    "country": iban_country(iban),
                    "currency": CURRENCY,
                    "account_number": iban,
                    "account_holder_name": holder,
                },
                # Without this, a replacement IBAN is added next to the rejected one and never paid out to.
                "default_for_currency": True,
            },
        )
        return bank.to_dict().get("last4", "")

    def accept_terms(self, account_id: str, ip: str, user_agent: str, now: datetime) -> None:
        stamp = now.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        self.client.v2.core.accounts.update(
            account_id,
            params={
                "identity": {
                    "attestations": {
                        "terms_of_service": {"account": {"date": stamp, "ip": ip, "user_agent": user_agent}}
                    }
                }
            },
        )

    def _upload(self, account_id: str, upload: tuple[str, bytes]) -> str:
        name, content = upload
        fh = io.BytesIO(content)
        fh.name = name
        f = self.client.v1.files.create(
            params={"purpose": "identity_document", "file": fh},
            options={"stripe_account": account_id},
        )
        return f.id

    def upload_document(self, account_id: str, front: tuple[str, bytes], back: tuple[str, bytes] | None) -> None:
        front_back = {"front": self._upload(account_id, front)}
        if back:
            front_back["back"] = self._upload(account_id, back)
        self.client.v2.core.accounts.update(
            account_id,
            params={
                "identity": {
                    "individual": {
                        "documents": {"primary_verification": {"type": "front_back", "front_back": front_back}}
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

    def remediation_link(self, account_id: str, refresh_url: str, return_url: str) -> str:
        link = self.client.v2.core.account_links.create(
            params={
                "account": account_id,
                "use_case": {
                    "type": "account_update",
                    "account_update": {"refresh_url": refresh_url, "return_url": return_url},
                },
            }
        )
        return link.url

    def balance(self, account_id: str) -> Balance:
        bal = self.client.v1.balance.retrieve(options={"stripe_account": account_id}).to_dict()
        transfers = self.client.v1.transfers.list(params={"destination": account_id, "limit": 5}).to_dict()["data"]
        return Balance(
            available_cents=_eur(bal.get("available", [])),
            pending_cents=_eur(bal.get("pending", [])),
            transfers=[(t["id"], t["amount"], t["created"]) for t in transfers],
        )

    # --- buyer payment --------------------------------------------------------------------------

    def create_payment(self, account_id: str, amount_cents: int, idempotency_key: str) -> str:
        """Destination charge: the platform charges the buyer, keeps its fee, transfers the rest."""
        intent = self.client.v1.payment_intents.create(
            params={
                "amount": amount_cents,
                "currency": CURRENCY,
                "automatic_payment_methods": {"enabled": True},
                "application_fee_amount": platform_fee_cents(amount_cents, self.fee_percent),
                "transfer_data": {"destination": account_id},
            },
            options={"idempotency_key": idempotency_key},
        )
        return intent.client_secret

    def payment_status(self, payment_intent_id: str) -> str:
        return self.client.v1.payment_intents.retrieve(payment_intent_id).status
