# Current State

Last updated: 2026-11-27 — Connect API-onboarding template built on branch `feat/connect-api-onboarding`, verified against the sandbox.

A **snapshot, not a changelog** — rewrite lines that changed; history goes in `sessions/`.
Never hand-write HEAD, ahead/behind or test-file counts (`.claude/hooks/context_facts.py`).
Keep under ~200 lines.

## Working

- Repo public at github.com/LuisEduardoGE/stripe-templates (topics: stripe, payments, fastapi,
  python, stripe-checkout, templates).
- `templates/checkout-one-time-payment`: complete. Not yet run against a real Stripe account.
- `templates/connect-api-onboarding`: complete on the feature branch. `make e2e` passed against the
  owner's sandbox on 2026-11-27 (sign-up → terms → details → IBAN → transfers active → €25 payment →
  €22.50 pending for the seller). Identity-document upload verified against the sandbox separately.
  The Payment Element page (browser JS) has not been clicked through by a person yet.
- `make new` / `check-catalog` verified.

## In progress / merged but not deployed

- `feat/connect-api-onboarding` — pushed for CI; not merged to `main` yet.

## Production

Not applicable (code repo, nothing deployed). Stripe sandbox "stripe-templates" exists under the
W-Tech IT Solutions account with Connect configured (test mode only).

## Tests

| Suite | Command | Result | Date |
|---|---|---|---|
| checkout-one-time-payment | `make -C templates/checkout-one-time-payment test lint` | 29 pass | 2026-11-27 |
| connect-api-onboarding | `make -C templates/connect-api-onboarding test lint` | 112 pass | 2026-11-27 |
| connect-api-onboarding sandbox | `make -C templates/connect-api-onboarding e2e` | E2E OK | 2026-11-27 |
| scaffold | `make -C scaffold test lint` | 2 pass | 2026-11-27 |
