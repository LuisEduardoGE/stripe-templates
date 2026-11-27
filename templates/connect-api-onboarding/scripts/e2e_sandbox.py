"""Run the whole seller + buyer flow against a real Stripe sandbox, through the app's own routes.

Usage:  make e2e      (reads STRIPE_SECRET_KEY / STRIPE_PUBLISHABLE_KEY from .env or the environment)

Uses Stripe's test values, so verification passes instantly. The connected account it creates is
closed at the end, even when a step fails (pass --keep to leave it open and inspect it in the
Dashboard). Never run this with live keys: it refuses to.

The fee follows PLATFORM_FEE_PERCENT, e.g.  PLATFORM_FEE_PERCENT=1 make e2e
"""

from __future__ import annotations

import os
import re
import secrets
import sys
import tempfile
import time
from pathlib import Path

from fastapi.testclient import TestClient

from app.config import Settings
from app.connect import build_client
from app.main import PRODUCT, create_app
from app.validation import platform_fee_cents

HERE = Path(__file__).resolve().parent.parent
SELLER_IP = "203.0.113.10"  # documentation range; Stripe needs a syntactically valid IP for the ToS record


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


def wait_for(client: TestClient, pattern: str, timeout: float = 45) -> str:
    deadline = time.monotonic() + timeout
    while True:
        body = client.get("/dashboard").text
        if re.search(pattern, body):
            return body
        if time.monotonic() > deadline:
            raise AssertionError(f"dashboard never showed {pattern!r}; last page:\n{body[:2000]}")
        time.sleep(3)


def expect(response, status: int) -> None:
    if response.status_code != status:
        raise AssertionError(
            f"{response.request.method} {response.request.url} -> {response.status_code}\n{response.text[:1500]}"
        )


def main() -> int:
    load_env()
    os.environ.setdefault("SESSION_SECRET", secrets.token_hex(32))
    if not os.environ.get("STRIPE_SECRET_KEY", "").startswith("sk_test_"):
        print("Refusing to run: STRIPE_SECRET_KEY must be a test-mode key (sk_test_...).")
        return 2
    db = Path(tempfile.mkdtemp()) / "e2e.db"
    os.environ["DATABASE_PATH"] = str(db)
    settings = Settings.from_env()
    price = PRODUCT["amount_cents"]
    fee = platform_fee_cents(price, settings.platform_fee_percent)
    seller_net = price - fee
    keep = "--keep" in sys.argv[1:]
    stripe_client = build_client(settings.stripe_secret_key, settings.ca_bundle)
    app = create_app(settings, stripe_client=stripe_client)
    account_id = None
    print("E2E against the Stripe sandbox")
    try:
        with TestClient(app, client=(SELLER_IP, 50000), follow_redirects=False) as c:
            expect(c.post("/sellers/new", data={"email": "e2e-seller@example.com", "display_name": "E2E mugs"}), 303)
            account_id = app.state.store.get(1).stripe_account_id
            step(f"seller signed up, connected account {account_id}")
            expect(c.post("/onboarding/terms", data={"accept": "yes"}, headers={"User-Agent": "e2e-sandbox"}), 303)
            step("Stripe terms accepted (first, so Stripe evaluates a complete account)")
            expect(
                c.post(
                    "/onboarding/details",
                    data={
                        "given_name": "Jenny",
                        "surname": "Rosen",
                        "dob": "1901-01-01",  # test value: identity match
                        "line1": "address_full_match",  # test value: address match
                        "city": "Brussels",
                        "postal_code": "1000",
                        "country": "BE",
                        "business_url": "https://github.com/LuisEduardoGE/stripe-templates",
                    },
                ),
                303,
            )
            step("personal details sent")
            expect(c.post("/onboarding/bank", data={"iban": "BE62 5100 0754 7061", "holder": "Jenny Rosen"}), 303)
            step("test IBAN added")
            wait_for(c, "Ready to sell")
            step("Stripe verified the seller: transfers active, no requirements left")

            r = c.post("/shop/1/pay", headers={"Idempotency-Key": secrets.token_hex(16)})
            expect(r, 200)
            pi_id = r.json()["client_secret"].split("_secret_")[0]
            stripe_client.v1.payment_intents.confirm(
                pi_id, params={"payment_method": "pm_card_visa", "return_url": "https://example.com/return"}
            )
            done = c.get("/shop/1/done", params={"payment_intent": pi_id})
            expect(done, 200)
            assert "Payment received" in done.text, done.text[:1000]
            step(f"buyer paid {eur(price)} EUR ({pi_id})")

            # Check the money split on Stripe's side, not just on our page.
            # Stripe attaches the fee and transfer to the charge a moment after the payment succeeds.
            deadline = time.monotonic() + 30
            while True:
                pi = stripe_client.v1.payment_intents.retrieve(
                    pi_id, params={"expand": ["latest_charge.application_fee", "latest_charge.transfer"]}
                ).to_dict()
                charge = pi["latest_charge"]
                if (charge.get("application_fee") and charge.get("transfer")) or time.monotonic() > deadline:
                    break
                time.sleep(2)
            assert pi["status"] == "succeeded", pi["status"]
            assert pi["application_fee_amount"] == fee, (pi["application_fee_amount"], fee)
            assert pi["transfer_data"]["destination"] == account_id
            assert charge["application_fee"]["amount"] == fee, charge["application_fee"]
            assert charge["transfer"]["destination"] == account_id
            assert charge["transfer"]["amount"] == price, charge["transfer"]["amount"]
            step(
                f"Stripe recorded it: transfer {eur(price)} to {account_id}, "
                f"application fee {eur(fee)} back to the platform ({charge['application_fee']['id']})"
            )
            wait_for(c, "€" + re.escape(eur(seller_net)))
            step(
                f"seller dashboard shows {eur(seller_net)} EUR on the way "
                f"({eur(price)} minus the {settings.platform_fee_percent}% platform fee of {eur(fee)})"
            )
        print("E2E OK")
        return 0
    finally:
        if account_id and keep:
            print(f"  (kept {account_id} open: Dashboard > Connect > Connected accounts)")
        elif account_id:
            stripe_client.v2.core.accounts.close(account_id, params={"applied_configurations": ["recipient"]})
            print(f"  (closed {account_id})")


if __name__ == "__main__":
    sys.exit(main())
