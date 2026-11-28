"""In-memory stand-in for ``stripe.StripeClient``.

Every method returns real ``StripeObject``s built with ``construct_from`` (never plain dicts), so code
under test meets the same object API as in production. Each call is recorded as
``(path, params, options)`` for assertions.
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import stripe

KEY = "sk_test_fake"


def obj(values: dict[str, Any]) -> stripe.StripeObject:
    return stripe.StripeObject.construct_from(values, KEY)


class FakeStripe:
    def __init__(self) -> None:
        self.calls: list[tuple[str, dict[str, Any], dict[str, Any]]] = []
        self.raise_on: dict[str, stripe.StripeError] = {}
        self.requirements: list[dict[str, Any]] = []
        self.transfers_status = "pending"
        self.transfers_status_for: dict[str, str] = {}  # per-account override
        self.balance = {"available": [{"amount": 0, "currency": "eur"}], "pending": [{"amount": 0, "currency": "eur"}]}
        self.transfers: list[dict[str, Any]] = []
        self.external_accounts: list[dict[str, Any]] = []  # banks and cards, as v1 returns them
        self.payouts: list[dict[str, Any]] = []
        self.payment_status = "succeeded"
        self.cards: list[dict[str, Any]] = []  # billing payment methods (v1 payment_methods.list data)
        self.default_pm: str | None = None  # configuration.customer.billing.default_payment_method
        self.profile_data: dict[str, Any] = {}  # extra top-level keys of the account: identity, defaults
        self._n = 0

        def endpoint(path: str, result):
            def call(*args: Any, params: dict[str, Any] | None = None, options: dict[str, Any] | None = None):
                params = dict(params or {})
                if args:
                    params["_id"] = args[0]
                if len(args) > 1:
                    params["_sub_id"] = args[1]
                self.calls.append((path, params, dict(options or {})))
                for key in (
                    path,
                    f"{path}:{params.get('_id')}",
                ):  # "v2.accounts.retrieve:acct_test_1" = one account only
                    if key in self.raise_on:
                        raise self.raise_on[key]
                return result(params)

            return call

        accounts_v2 = SimpleNamespace(
            create=endpoint("v2.accounts.create", lambda p: obj({"id": self._next("acct")})),
            update=endpoint("v2.accounts.update", self._update_account),
            retrieve=endpoint("v2.accounts.retrieve", self._account),
            close=endpoint("v2.accounts.close", lambda p: obj({"id": p["_id"]})),
        )
        self.v2 = SimpleNamespace(core=SimpleNamespace(accounts=accounts_v2))
        self.v1 = SimpleNamespace(
            accounts=SimpleNamespace(
                external_accounts=SimpleNamespace(
                    create=endpoint("v1.external_accounts.create", self._external_account),
                    list=endpoint(
                        "v1.external_accounts.list", lambda p: obj({"object": "list", "data": self.external_accounts})
                    ),
                    update=endpoint("v1.external_accounts.update", lambda p: obj({"id": p["_sub_id"]})),
                    delete=endpoint(
                        "v1.external_accounts.delete", lambda p: obj({"id": p["_sub_id"], "deleted": True})
                    ),
                )
            ),
            files=SimpleNamespace(create=endpoint("v1.files.create", lambda p: obj({"id": self._next("file")}))),
            balance=SimpleNamespace(retrieve=endpoint("v1.balance.retrieve", lambda p: obj(self.balance))),
            transfers=SimpleNamespace(
                list=endpoint("v1.transfers.list", lambda p: obj({"object": "list", "data": self.transfers}))
            ),
            payouts=SimpleNamespace(
                create=endpoint(
                    "v1.payouts.create",
                    lambda p: obj(
                        {
                            "id": "po_1",
                            "amount": p["amount"],
                            "status": "paid",
                            "arrival_date": 1796000000,
                            "method": p.get("method", "standard"),
                        }
                    ),
                ),
                list=endpoint("v1.payouts.list", lambda p: obj({"object": "list", "data": self.payouts})),
            ),
            setup_intents=SimpleNamespace(
                create=endpoint(
                    "v1.setup_intents.create",
                    lambda p: obj({"id": "seti_1", "client_secret": "seti_1_secret_x", "status": "requires_action"}),
                )
            ),
            payment_methods=SimpleNamespace(
                list=endpoint("v1.payment_methods.list", lambda p: obj({"object": "list", "data": self.cards})),
                detach=endpoint("v1.payment_methods.detach", lambda p: obj({"id": p["_id"]})),
            ),
            payment_intents=SimpleNamespace(
                create=endpoint(
                    "v1.payment_intents.create",
                    lambda p: obj(
                        {
                            "id": "pi_1",
                            "client_secret": "pi_1_secret_x",
                            "status": "succeeded" if p.get("confirm") else "requires_payment_method",
                        }
                    ),
                ),
                retrieve=endpoint(
                    "v1.payment_intents.retrieve", lambda p: obj({"id": p["_id"], "status": self.payment_status})
                ),
            ),
        )

    def _external_account(self, params: dict[str, Any]) -> stripe.StripeObject:
        ext = params["external_account"]
        if isinstance(ext, str):  # a card token
            return obj(
                {
                    "id": "card_1",
                    "object": "card",
                    "brand": "Visa",
                    "last4": "5556",
                    "funding": "debit",
                    "available_payout_methods": ["instant"],
                    "default_for_currency": False,
                }
            )
        return obj({"id": "ba_1", "object": "bank_account", "last4": ext["account_number"][-4:]})

    def _next(self, prefix: str) -> str:
        self._n += 1
        return f"{prefix}_test_{self._n}"

    def _update_account(self, params: dict[str, Any]) -> stripe.StripeObject:
        # Keep the billing default, like Stripe, so a later retrieve sees it.
        billing = ((params.get("configuration") or {}).get("customer") or {}).get("billing") or {}
        if "default_payment_method" in billing:
            self.default_pm = billing["default_payment_method"]
        return obj({"id": params["_id"]})

    def _account(self, params: dict[str, Any]) -> stripe.StripeObject:
        return obj(
            {
                "id": params["_id"],
                "requirements": {"entries": self.requirements},
                **self.profile_data,
                "configuration": {
                    "customer": {"billing": {"default_payment_method": self.default_pm}},
                    "recipient": {
                        "capabilities": {
                            "stripe_balance": {
                                "stripe_transfers": {
                                    "status": self.transfers_status_for.get(params["_id"], self.transfers_status)
                                }
                            }
                        }
                    },
                },
            }
        )

    def due(
        self, *fields: str, error: str | None = None, deadline: str = "currently_due", awaiting: str = "user"
    ) -> None:
        """Make the fake account report these requirement fields (currently due, on the seller, by default)."""
        for f in fields:
            entry: dict[str, Any] = {
                "description": f,
                "minimum_deadline": {"status": deadline},
                "awaiting_action_from": awaiting,
                "errors": [],
            }
            if error:
                entry["errors"] = [{"code": "verification_failed", "description": error}]
            self.requirements.append(entry)

    def last(self, path: str) -> tuple[dict[str, Any], dict[str, Any]]:
        matches = [(p, o) for name, p, o in self.calls if name == path]
        assert matches, f"no call to {path}; calls: {[c[0] for c in self.calls]}"
        return matches[-1]

    def count(self, path: str) -> int:
        return sum(1 for name, _, _ in self.calls if name == path)
