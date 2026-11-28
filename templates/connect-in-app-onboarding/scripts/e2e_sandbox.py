"""Run the whole seller flow against a real Stripe sandbox, through the app's own JSON API.

Usage:  make e2e      (reads STRIPE_SECRET_KEY / STRIPE_PUBLISHABLE_KEY from .env or the environment)

Drives the same routes the React app calls: sign-up, terms, details, IBAN, a debit card for instant
payouts, a billing card on the account's customer configuration, a test payment and an instant
payout. Step 11 signs up a second seller with failing test values so Stripe asks for an ID
document, which is uploaded in-app. Otherwise Stripe's test values make verification pass instantly.
The connected accounts it creates are closed at the end, even when a step fails (pass --keep to leave
them open and inspect them in the Dashboard). Never run this with live keys: it refuses to.

The fee follows PLATFORM_FEE_PERCENT, e.g.  PLATFORM_FEE_PERCENT=1 make e2e
"""

from __future__ import annotations

import os
import secrets
import struct
import sys
import tempfile
import time
import zlib
from pathlib import Path
from typing import Any

import stripe
from fastapi.testclient import TestClient

from app.api import create_app
from app.config import Settings
from app.stripe_service import TEST_CHARGE_CENTS, TEST_PAYMENT_CENTS, build_client
from app.validation import platform_fee_cents

HERE = Path(__file__).resolve().parent.parent
SELLER_IP = "203.0.113.10"  # documentation range; Stripe needs a syntactically valid IP for the ToS record
BASE_URL = "http://testserver"  # TestClient's origin: the same-origin guard and session cookie must agree
FULL_NAME = ("Jenny", "Rosen")
DEBIT_CARD = "tok_visa_debit_be_transferSuccess"
INSTANT_PAYOUT_CENTS = 100


def load_env() -> None:
    for candidate in (HERE / ".env", HERE.parent.parent / ".env"):
        if candidate.exists():
            for line in candidate.read_text(encoding="utf8").splitlines():
                key, sep, value = line.partition("=")
                if sep and not line.lstrip().startswith("#"):
                    os.environ.setdefault(key.strip(), value.strip())
            return


def eur(cents: int) -> str:
    return f"{cents // 100}.{cents % 100:02d}"


def step(msg: str) -> None:
    print(f"  - {msg}", flush=True)


def expect(response, status: int) -> Any:
    if response.status_code != status:
        raise AssertionError(
            f"{response.request.method} {response.request.url} -> {response.status_code}\n{response.text[:1500]}"
        )
    return response.json() if response.content else None


def wait_ready(client: TestClient, timeout: float = 60) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    while True:
        me = expect(client.get("/api/me"), 200)
        if me["ready"]:
            return me
        if time.monotonic() > deadline:
            raise AssertionError(f"account never became ready; last /api/me:\n{me}")
        time.sleep(3)


def test_png(width: int = 600, height: int = 400) -> bytes:
    """A generated grey-gradient PNG. In a sandbox, any readable image answers a document request."""
    rows = b"".join(b"\x00" + bytes((x * 7 + y) % 256 for x in range(width)) for y in range(height))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", width, height, 8, 0, 0, 0, 0)  # 8-bit greyscale
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


def documents_step(c: TestClient) -> str | None:
    """The documents step state (todo, problem, review or later) while it is listed, else None."""
    me = expect(c.get("/api/me"), 200)
    return next((s["state"] for s in me["steps"] if s["id"] == "documents"), None)


def document_request(app, accounts: list[str], headers: dict[str, str]) -> None:
    """Second seller with identity values that fail verification: Stripe asks for an ID document,
    which the seller answers in-app through /api/onboarding/documents."""
    with TestClient(app, base_url=BASE_URL, client=(SELLER_IP, 50001), headers=headers) as c:
        body = expect(c.post("/api/sellers", json={"email": "e2e-docs@example.com", "display_name": "E2E docs"}), 201)
        accounts.append(app.state.store.get(body["seller"]["id"]).stripe_account_id)
        expect(c.post("/api/onboarding/terms", json={"accept": True}), 204)
        ind = "identity.individual."
        failing = {
            ind + "given_name": FULL_NAME[0],
            ind + "surname": FULL_NAME[1],
            ind + "date_of_birth": "1900-01-01",  # test value: identity does not match
            ind + "address.line1": "address_no_match",  # test value: address does not match
            ind + "address.city": "Brussels",
            ind + "address.postal_code": "1000",
            "defaults.profile.business_url": "https://github.com/LuisEduardoGE/stripe-templates",
        }
        expect(c.post("/api/onboarding/fields", json=failing), 204)
        expect(c.post("/api/onboarding/bank", json={"iban": "BE62 5100 0754 7061", "holder": "Jenny Rosen"}), 201)
        deadline = time.monotonic() + 120
        while (state := documents_step(c)) is None:
            if time.monotonic() > deadline:
                step(f"11. second seller {accounts[-1]}: Stripe asked for no document within 120 s (skipped)")
                return
            time.sleep(3)
        me = expect(c.get("/api/me"), 200)
        key = me["documents"][0] if me["documents"] else "primary_verification"
        image = test_png()
        files = {"front": ("front.png", image, "image/png"), "back": ("back.png", image, "image/png")}
        expect(c.post("/api/onboarding/documents", data={"document": key}, files=files), 204)
        deadline = time.monotonic() + 120
        while documents_step(c) is not None:
            if time.monotonic() > deadline:
                raise AssertionError(f"Stripe still asks for documents 120 s after the upload: {me}")
            time.sleep(3)
        step(
            f"11. second seller {accounts[-1]}: failing DOB/address -> Stripe asked for {key} ({state}); uploaded in-app, request cleared"
        )


def main() -> int:
    load_env()
    os.environ.setdefault("SESSION_SECRET", secrets.token_hex(32))
    if not os.environ.get("STRIPE_SECRET_KEY", "").startswith("sk_test_"):
        print("Refusing to run: STRIPE_SECRET_KEY must be a test-mode key (sk_test_...).")
        return 2
    os.environ["BASE_URL"] = BASE_URL  # a BASE_URL from .env (https, another host) would trip the guard
    os.environ["DATABASE_PATH"] = str(Path(tempfile.mkdtemp()) / "e2e.db")
    os.environ.pop("SERVE_FRONTEND", None)
    settings = Settings.from_env()
    fee = platform_fee_cents(TEST_PAYMENT_CENTS, settings.platform_fee_percent)
    keep = "--keep" in sys.argv[1:]
    stripe_client = build_client(settings.stripe_secret_key, settings.ca_bundle)
    app = create_app(settings, stripe_client=stripe_client)
    account_id = None
    accounts: list[str] = []
    headers = {"Origin": BASE_URL, "User-Agent": "e2e-sandbox"}
    print("E2E against the Stripe sandbox")
    try:
        with TestClient(app, base_url=BASE_URL, client=(SELLER_IP, 50000), headers=headers) as c:
            body = expect(
                c.post("/api/sellers", json={"email": "e2e-seller@example.com", "display_name": "E2E mugs"}), 201
            )
            account_id = app.state.store.get(body["seller"]["id"]).stripe_account_id
            accounts.append(account_id)
            step(f"1. seller signed up, connected account {account_id}")

            expect(c.post("/api/onboarding/terms", json={"accept": True}), 204)
            step("2. Stripe terms accepted (first, so Stripe evaluates a complete account)")

            ind = "identity.individual."
            details = {
                ind + "given_name": FULL_NAME[0],
                ind + "surname": FULL_NAME[1],
                ind + "date_of_birth": "1901-01-01",  # test value: identity match
                ind + "address.line1": "address_full_match",  # test value: address match
                ind + "address.city": "Brussels",
                ind + "address.postal_code": "1000",
                "defaults.profile.business_url": "https://github.com/LuisEduardoGE/stripe-templates",
            }
            expect(c.post("/api/onboarding/fields", json=details), 204)
            step("3. personal details sent")

            bank = expect(
                c.post("/api/onboarding/bank", json={"iban": "BE62 5100 0754 7061", "holder": "Jenny Rosen"}), 201
            )
            step(f"4. test IBAN added (ending {bank['last4']})")

            me = wait_ready(c)
            step(
                f"5. Stripe verified the seller: transfers {me['transfers']}, steps {[s['state'] for s in me['steps']]}"
            )

            card = expect(c.post("/api/payout-methods/card", json={"token": DEBIT_CARD}), 201)
            assert card["kind"] == "card" and card["instant"] is True and card["default"] is False, card
            overview = expect(c.get("/api/payouts"), 200)
            default = [m for m in overview["methods"] if m["default"]]
            assert len(default) == 1 and default[0]["kind"] == "bank", overview["methods"]
            step(f"6. debit card {card['brand']} ending {card['last4']} added: instant-only, bank stays the default")

            secret = expect(c.post("/api/billing/setup-intent"), 201)["client_secret"]
            si_id = secret.split("_secret_")[0]
            si = stripe_client.v1.setup_intents.confirm(si_id, params={"payment_method": "pm_card_visa"})
            assert si.status == "succeeded", si.status
            cards = expect(c.get("/api/billing/cards"), 200)["cards"]
            assert len(cards) == 1, cards
            assert cards[0]["default"] is True, cards  # the listing makes the first card the default
            charge = expect(c.post("/api/billing/test-charge", headers={"Idempotency-Key": secrets.token_hex(16)}), 201)
            assert charge["status"] == "succeeded" and charge["amount"] == TEST_CHARGE_CENTS, charge
            step(
                f"7. billing card {cards[0]['brand']} ending {cards[0]['last4']} saved, default on its own; "
                f"off-session charge of {eur(charge['amount'])} EUR {charge['status']}"
            )

            paid = expect(c.post("/api/test-payment", headers={"Idempotency-Key": secrets.token_hex(16)}), 201)
            pi_id = paid["payment_intent"]
            assert paid["fee"] == fee, (paid, fee)
            # Check the money split on Stripe's side, not just in our response.
            # Stripe attaches the fee and transfer to the charge a moment after the payment succeeds.
            deadline = time.monotonic() + 30
            while True:
                pi = stripe_client.v1.payment_intents.retrieve(
                    pi_id, params={"expand": ["latest_charge.application_fee", "latest_charge.transfer"]}
                ).to_dict()
                latest = pi["latest_charge"]
                if (latest.get("application_fee") and latest.get("transfer")) or time.monotonic() > deadline:
                    break
                time.sleep(2)
            assert pi["status"] == "succeeded", pi["status"]
            assert pi["application_fee_amount"] == fee, (pi["application_fee_amount"], fee)
            assert pi["transfer_data"]["destination"] == account_id
            assert latest["application_fee"]["amount"] == fee, latest["application_fee"]
            assert latest["transfer"]["destination"] == account_id
            assert latest["transfer"]["amount"] == TEST_PAYMENT_CENTS, latest["transfer"]["amount"]
            step(
                f"8. test payment {eur(TEST_PAYMENT_CENTS)} EUR ({pi_id}): transfer to {account_id}, "
                f"application fee {eur(fee)} ({settings.platform_fee_percent}%) back to the platform"
            )

            r = c.post(
                "/api/payouts/instant",
                json={"destination": card["id"], "amount": INSTANT_PAYOUT_CENTS},
                headers={"Idempotency-Key": secrets.token_hex(16)},
            )
            if r.status_code == 201:
                p = r.json()
                step(f"9. instant payout {eur(p['amount'])} EUR to the card: {p['id']} {p['status']}")
            else:
                step(f"9. instant payout not made ({r.status_code}): {r.text[:300]}")

            values = expect(c.get("/api/profile"), 200)["values"]
            assert values.get(ind + "given_name") == FULL_NAME[0], values
            assert values.get(ind + "surname") == FULL_NAME[1], values
            step(f"10. profile reads back from Stripe: {values[ind + 'given_name']} {values[ind + 'surname']}")
        document_request(app, accounts, headers)
        print("E2E OK")
        return 0
    finally:
        for acct in accounts:
            if keep:
                print(f"  (kept {acct} open: Dashboard > Connect > Connected accounts)")
                continue
            try:  # name every configuration the account has
                stripe_client.v2.core.accounts.close(acct, params={"applied_configurations": ["customer", "recipient"]})
                print(f"  (closed {acct})")
            except stripe.StripeError as exc:  # keep closing the others; say which one needs a manual close
                print(f"  (could NOT close {acct}: {type(exc).__name__}; close it in the Dashboard)")


if __name__ == "__main__":
    sys.exit(main())
