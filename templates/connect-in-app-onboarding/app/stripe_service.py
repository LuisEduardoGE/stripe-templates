"""Every Stripe call the platform makes, in one place.

This is the only module that knows Stripe's request and response shapes. SDK objects are turned into
plain dicts with ``.to_dict()`` right here, so the rest of the app never touches ``StripeObject``.
"""

from __future__ import annotations

import io
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import stripe

from app.registry import DOCUMENTS, REGISTRY, Requirement
from app.validation import iban_country, platform_fee_cents

CURRENCY = "eur"
COUNTRY = "be"
TEST_PAYMENT_CENTS = 2500
TEST_CHARGE_CENTS = 990


class PayoutRuleError(Exception):
    """A payout request the platform refuses before calling Stripe (unknown method, bad destination...)."""

    def __init__(self, message: str, status_code: int, field: str | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.field = field


def _eur(entries: list[dict[str, Any]] | None) -> int:
    return sum(e["amount"] for e in entries or [] if e.get("currency") == CURRENCY)


def _method(ext: dict[str, Any]) -> dict[str, Any]:
    is_card = ext.get("object") == "card"
    return {
        "id": ext["id"],
        "kind": "card" if is_card else "bank",
        "last4": ext.get("last4", ""),
        "brand": ext.get("brand") if is_card else None,
        "default": bool(ext.get("default_for_currency")),
        "instant": "instant" in (ext.get("available_payout_methods") or []),
    }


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

    def add_bank_account(self, account_id: str, iban: str, holder: str) -> str:
        """Attach an IBAN payout destination; returns its last 4 digits."""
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

    def _upload(self, account_id: str, upload: tuple[str, bytes]) -> str:
        name, content = upload
        fh = io.BytesIO(content)
        fh.name = name
        created = self.client.v1.files.create(
            params={"purpose": "identity_document", "file": fh},
            options={"stripe_account": account_id},
        )
        return created.id

    def upload_document(
        self, account_id: str, key: str, front: tuple[str, bytes], back: tuple[str, bytes] | None
    ) -> None:
        """Upload the photo(s) to Stripe's Files API, then attach them under ``key`` on the account."""
        ids = [self._upload(account_id, front)]
        if back:
            ids.append(self._upload(account_id, back))
        if DOCUMENTS[key] == "front_back":
            document: dict[str, Any] = {"type": "front_back", "front_back": {"front": ids[0], "back": ids[1]}}
        else:
            document = {"type": "files", "files": ids}
        self.update_fields(account_id, {"identity": {"individual": {"documents": {key: document}}}})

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

    # --- payouts ---------------------------------------------------------------------------------

    def _methods(self, account_id: str) -> list[dict[str, Any]]:
        listing = self.client.v1.accounts.external_accounts.list(account_id, params={"limit": 20}).to_dict()
        return [_method(e) for e in listing.get("data", [])]

    def _find_method(self, account_id: str, method_id: str) -> dict[str, Any]:
        for m in self._methods(account_id):
            if m["id"] == method_id:
                return m
        raise PayoutRuleError("No such payout method", 404)

    def payouts_overview(self, account_id: str) -> dict[str, Any]:
        opts = {"stripe_account": account_id}
        bal = self.client.v1.balance.retrieve(options=opts).to_dict()
        transfers = self.client.v1.transfers.list(params={"destination": account_id, "limit": 5}).to_dict()["data"]
        payouts = self.client.v1.payouts.list(params={"limit": 10}, options=opts).to_dict()["data"]
        methods = self._methods(account_id)
        last4 = {m["id"]: m["last4"] for m in methods}
        return {
            "available": _eur(bal.get("available")),
            "pending": _eur(bal.get("pending")),
            "instant_available": _eur(bal.get("instant_available")),
            "transfers": [{"id": t["id"], "amount": t["amount"], "created": t["created"]} for t in transfers],
            "payouts": [
                {
                    "id": p["id"],
                    "amount": p["amount"],
                    "status": p["status"],
                    "arrival_date": p.get("arrival_date"),
                    "method": p.get("method"),
                    "destination_last4": last4.get(p.get("destination") or ""),
                }
                for p in payouts
            ],
            "methods": methods,
        }

    def add_payout_card(self, account_id: str, token: str) -> dict[str, Any]:
        """Attach a debit card (from a Stripe.js token) as a payout method. Never the default."""
        card = self.client.v1.accounts.external_accounts.create(account_id, params={"external_account": token})
        return _method(card.to_dict())

    def set_default_payout_method(self, account_id: str, method_id: str) -> None:
        # Belgian debit cards only take instant payouts, so scheduled payouts stay on a bank account.
        if self._find_method(account_id, method_id)["kind"] == "card":
            raise PayoutRuleError("Debit cards receive instant payouts only.", 409)
        self.client.v1.accounts.external_accounts.update(account_id, method_id, params={"default_for_currency": True})

    def remove_payout_method(self, account_id: str, method_id: str) -> None:
        if self._find_method(account_id, method_id)["default"]:
            raise PayoutRuleError("Choose another default payout method first.", 409)
        self.client.v1.accounts.external_accounts.delete(account_id, method_id)

    def instant_payout(
        self, account_id: str, destination: str, amount_cents: int, idempotency_key: str
    ) -> dict[str, Any]:
        method = next((m for m in self._methods(account_id) if m["id"] == destination), None)
        if method is None or method["kind"] != "card" or not method["instant"]:
            raise PayoutRuleError("Choose a debit card that supports instant payouts", 400, "destination")
        payout = self.client.v1.payouts.create(
            params={"amount": amount_cents, "currency": CURRENCY, "method": "instant", "destination": destination},
            options={"stripe_account": account_id, "idempotency_key": idempotency_key},
        ).to_dict()
        return {
            "id": payout["id"],
            "amount": payout["amount"],
            "status": payout["status"],
            "arrival_date": payout.get("arrival_date"),
        }

    def create_test_payment(self, account_id: str, idempotency_key: str) -> dict[str, Any]:
        """Test mode only: charge Stripe's test Visa so the seller has money to pay out."""
        fee = platform_fee_cents(TEST_PAYMENT_CENTS, self.fee_percent)
        intent = self.client.v1.payment_intents.create(
            params={
                "amount": TEST_PAYMENT_CENTS,
                "currency": CURRENCY,
                "payment_method": "pm_card_visa",
                "confirm": True,
                "automatic_payment_methods": {"enabled": True, "allow_redirects": "never"},
                "application_fee_amount": fee,
                "transfer_data": {"destination": account_id},
            },
            options={"idempotency_key": idempotency_key},
        )
        return {"payment_intent": intent.id, "amount": TEST_PAYMENT_CENTS, "fee": fee, "net": TEST_PAYMENT_CENTS - fee}

    # --- billing: cards the seller pays the platform with (the account's customer configuration) ----

    def billing_setup_intent(self, account_id: str) -> str:
        """A SetupIntent the browser confirms with the Payment Element; card numbers never reach us."""
        intent = self.client.v1.setup_intents.create(
            params={
                "customer_account": account_id,
                "usage": "off_session",
                "automatic_payment_methods": {"enabled": True, "allow_redirects": "never"},
            }
        )
        return intent.client_secret

    def _default_billing_card(self, account_id: str) -> str | None:
        acct = self.client.v2.core.accounts.retrieve(
            account_id, params={"include": ["configuration.customer"]}
        ).to_dict()
        billing = ((acct.get("configuration") or {}).get("customer") or {}).get("billing") or {}
        return billing.get("default_payment_method")

    def billing_cards(self, account_id: str) -> list[dict[str, Any]]:
        listing = self.client.v1.payment_methods.list(params={"customer_account": account_id, "type": "card"}).to_dict()
        default = self._default_billing_card(account_id)
        cards = listing.get("data", [])
        if default is None and cards:
            # Stripe doesn't make the first saved card the default: do it, so it can be charged.
            default = cards[0]["id"]
            self._set_billing_default(account_id, default)
        return [
            {
                "id": pm["id"],
                "brand": pm["card"]["brand"],
                "last4": pm["card"]["last4"],
                "exp_month": pm["card"]["exp_month"],
                "exp_year": pm["card"]["exp_year"],
                "default": pm["id"] == default,
            }
            for pm in cards
        ]

    def _set_billing_default(self, account_id: str, pm_id: str) -> None:
        self.update_fields(account_id, {"configuration": {"customer": {"billing": {"default_payment_method": pm_id}}}})

    def _find_card(self, account_id: str, pm_id: str) -> dict[str, Any]:
        for card in self.billing_cards(account_id):
            if card["id"] == pm_id:
                return card
        raise PayoutRuleError("No such card", 404)

    def set_default_billing_card(self, account_id: str, pm_id: str) -> None:
        self._find_card(account_id, pm_id)
        self._set_billing_default(account_id, pm_id)

    def remove_billing_card(self, account_id: str, pm_id: str) -> None:
        if self._find_card(account_id, pm_id)["default"]:
            raise PayoutRuleError("Choose another default card first.", 409)
        self.client.v1.payment_methods.detach(pm_id)

    def test_charge(self, account_id: str, idempotency_key: str) -> dict[str, Any]:
        """Test mode only: charge the default card off-session, as a platform subscription would."""
        cards = self.billing_cards(account_id)
        default = next((c for c in cards if c["default"]), None)
        if default is None:
            raise PayoutRuleError("Choose a default card first." if cards else "Add a card first.", 409)
        intent = self.client.v1.payment_intents.create(
            params={
                "amount": TEST_CHARGE_CENTS,
                "currency": CURRENCY,
                "customer_account": account_id,
                "payment_method": default["id"],
                "off_session": True,
                "confirm": True,
            },
            options={"idempotency_key": idempotency_key},
        )
        return {"payment_intent": intent.id, "amount": TEST_CHARGE_CENTS, "status": intent.status}

    def profile(self, account_id: str) -> dict[str, str]:
        """Current values of the registry fields, read from Stripe on demand. Nothing is stored."""
        acct = self.client.v2.core.accounts.retrieve(account_id, params={"include": ["identity", "defaults"]}).to_dict()
        values: dict[str, str] = {}
        for spec in REGISTRY.values():
            if spec.kind == "id_number":
                continue  # Stripe never returns the number
            node: Any = acct
            for key in spec.param:
                node = node.get(key) if isinstance(node, dict) else None
            text = _profile_text(spec.kind, node)
            if text:
                values[spec.field] = text
        return values


def _profile_text(kind: str, node: Any) -> str:
    if node in (None, "", [], {}):
        return ""
    if kind == "date" and isinstance(node, dict):
        return f"{node['year']:04d}-{node['month']:02d}-{node['day']:02d}"
    if kind == "country_multi" and isinstance(node, list):
        return ",".join(str(c).upper() for c in node)
    return str(node)
