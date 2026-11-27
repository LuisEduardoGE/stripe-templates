# Current State

Last updated: 2026-11-26 — repo created and published with one template; knowledge base bootstrapped.

A **snapshot, not a changelog** — rewrite lines that changed; history goes in `sessions/`.
Never hand-write HEAD, ahead/behind or test-file counts (`.claude/hooks/context_facts.py`).
Keep under ~200 lines.

## Working

- Repo public at github.com/LuisEduardoGE/stripe-templates (topics: stripe, payments, fastapi,
  python, stripe-checkout, templates).
- `templates/checkout-one-time-payment`: complete (code, tests, README). Smoke-run with a fake key
  served `/health` and `/`, and returned 404 for a non-`cs_` ID. Not yet run against a real Stripe
  test-mode account.
- `make new` verified: a valid name scaffolds a passing template, an invalid name is rejected;
  `check-catalog` fails for a template with no README row.

## In progress / merged but not deployed

- Next template being designed with the owner: Stripe Connect flow done entirely inside the
  platform (API onboarding, no Stripe-hosted or embedded onboarding).

## Production

Not applicable (code repo, nothing deployed).

## Tests

| Suite | Command | Result | Date |
|---|---|---|---|
| checkout-one-time-payment | `make -C templates/checkout-one-time-payment test lint` | pass | 2026-11-26 |
| scaffold | `make -C scaffold test lint` | pass | 2026-11-26 |
| GitHub Actions CI | first run on `main` | success (discover, scaffold, checkout) | 2026-11-26 |
