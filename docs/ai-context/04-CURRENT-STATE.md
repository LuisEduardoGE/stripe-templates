# Current State

Last updated: 2026-11-28 — Connect in-app onboarding template built on its feature branch, sandbox e2e OK.

A **snapshot, not a changelog** — rewrite lines that changed; history goes in `sessions/`.
Never hand-write HEAD, ahead/behind or test-file counts (`.claude/hooks/context_facts.py`).
Keep under ~200 lines.

## Working

- Repo public at github.com/LuisEduardoGE/stripe-templates (topics: stripe, payments, fastapi,
  python, stripe-checkout, templates).
- `templates/checkout-one-time-payment`: complete. Not yet run against a real Stripe account.
- `templates/connect-api-onboarding`: complete, on `main`. `make e2e` passed against the
  owner's sandbox on 2026-11-27. The Payment Element page has not been clicked through by a person yet.
- `templates/connect-in-app-onboarding`: complete on branch `feat/connect-in-app-onboarding`
  (not merged). React app + JSON API; no account links. `make e2e` passed against the owner's sandbox
  on 2026-11-28 with `PLATFORM_FEE_PERCENT=1`: sign-up → terms → details → IBAN → ready → BE debit
  card (instant-only, not default) → billing card via SetupIntent + €9.90 off-session charge →
  €25.00 test payment (fee €0.25 and transfer checked on Stripe) → €1.00 instant payout accepted
  (`pending`) → profile read back; a second seller with failing DOB/address got an `eventually_due`
  `primary_verification` request that an in-app upload cleared. Every sandbox account made for this (e2e + probes) was
  closed (`closed: true` checked on all five). Browser Elements flows (Card Element, Payment
  Element) not yet clicked through by a person.
- `make new` / `check-catalog` verified (catalog lists all three templates).

## In progress / merged but not deployed

- `feat/connect-in-app-onboarding`: branch pushed, CI green on head 49c53d6 (run 46197423770);
  final-review fixes committed locally on top (not pushed); merge to `main` pending.

## Production

Not applicable (code repo, nothing deployed). Stripe sandbox "stripe-templates" exists under the
W-Tech IT Solutions account with Connect configured (test mode only).

## Tests

| Suite | Command | Result | Date |
|---|---|---|---|
| checkout-one-time-payment | `make -C templates/checkout-one-time-payment test lint` | 29 pass | 2026-11-27 |
| connect-api-onboarding | `make -C templates/connect-api-onboarding test lint` | 112 pass | 2026-11-27 |
| connect-api-onboarding sandbox | `make -C templates/connect-api-onboarding e2e` | E2E OK | 2026-11-27 |
| connect-in-app-onboarding | `make -C templates/connect-in-app-onboarding lint test build` | 127 pytest + 134 Vitest pass, build OK | 2026-11-29 |
| connect-in-app-onboarding sandbox | `make -C templates/connect-in-app-onboarding e2e` | E2E OK | 2026-11-28 |
| scaffold | `make -C scaffold test lint` | 2 pass | 2026-11-27 |
