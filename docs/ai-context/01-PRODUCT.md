# Product

## Purpose

Public collection (`LuisEduardoGE/stripe-templates`, MIT) of small, tested, copy-ready Stripe
integrations. One template = one concept learned from running payments in production. Grows over
time: the owner adds templates occasionally. Part of the owner's public portfolio, so every
template must look professional (README skeleton, Makefile, green CI).

Companion repo: `LuisEduardoGE/fastapi-stripe-webhooks` (webhook handling in depth). Templates
link to it instead of re-implementing the same webhook hardening.

## Users

- Developers copying a template folder into their own project.
- Recruiters / CTOs reading the repo as a portfolio piece.

## Business rules

Repo-wide:
- Every folder `templates/<name>/` with a `Makefile` is a template (`Makefile:3`); each needs
  `install`, `lint`, `test` targets because CI runs exactly those (`.github/workflows/ci.yml`).
- Every template must have a row in the root `README.md` Templates table, matched by the link
  `](templates/<name>)` — enforced by `make check-catalog` (`Makefile:31`), run in CI.
- Template names are kebab-case (`Makefile:17`).
- Tests never need Stripe keys or network: fakes stand in for `StripeClient`.

`templates/checkout-one-time-payment`:
- The client names a SKU; the server maps it to a `price_...` ID (`app/main.py:56`). Unknown
  fields such as `amount`/`price` are rejected with 422 (`app/main.py:20`).
- Catalog entries must be `sku=price_...` (`app/config.py:18`); missing `STRIPE_SECRET_KEY`
  fails at startup (`app/config.py:34`).
- Quantity is 1..`MAX_QUANTITY`=10 (`app/main.py:13`).
- An `Idempotency-Key` header is forwarded to Stripe (`app/main.py:59`).
- Only `cs_` IDs are looked up at Stripe (`app/main.py:33`).
- "Fulfillable" = `payment_status` in `{paid, no_payment_required}` (`app/main.py:15`); the
  success page asks Stripe, never trusts the URL.
- Stripe errors become a generic 502 (`app/main.py:40`, `app/main.py:73`).

`templates/connect-api-onboarding` (Connect marketplace, sellers onboard only on platform pages):
- Sellers are Accounts v2 with `dashboard: "none"`, recipient `stripe_transfers`, platform is fees and
  losses collector (`app/connect.py`, `create_account`). Individuals in BE/EU, EUR only.
- Onboarding order is terms → details → bank → document (`app/requirements.py` `STEP_ORDER`); pages
  are driven by Stripe's `requirements.entries`; unmapped requirements → v2 account-link fallback.
- Only seller id, email, shop name, Stripe account id are stored (`app/store.py` schema); a test checks
  that name, DOB, address and IBAN never reach SQLite or logs.
- Destination charges: fee = `(amount * PLATFORM_FEE_PERCENT + 50) // 100`
  (`app/validation.py` `platform_fee_cents`); only sellers with transfers `active` can sell.
- Every POST with a foreign `Origin`/`Referer` gets 403 (`app/main.py` `same_origin_posts`).
- Sellers must be 18+, website must be `https://` (`app/validation.py` `parse_details`).

`templates/connect-in-app-onboarding` (Connect, everything inside a React app; JSON API):
- **No Stripe-hosted pages and no `account_links` anywhere** (spec anti-goal); requirements the field
  registry can't satisfy show an in-app support card (`tests/test_onboarding_api.py`
  `test_no_account_links_anywhere`). Only Stripe UI: Elements card fields (iframes).
- Accounts v2 with both `recipient` and `customer` configurations, `dashboard: "none"`, BE individuals,
  EUR (`app/stripe_service.py` `create_account`, `COUNTRY`/`CURRENCY`).
- Field registry (`app/registry.py` `REGISTRY`) maps requirement field → label, kind, validation, v2
  update path; step order terms → details → bank → documents → extra (`STEP_ORDER`). Blocking =
  `currently_due`/`past_due`; `eventually_due` = later; `awaiting_action_from: stripe` = review;
  ready = no blocking entries and transfers `active` (`app/api.py` `me`).
- Card numbers never reach the server: `/api/payout-methods/card` takes only `^tok_[A-Za-z0-9_]+$`
  (`app/api.py` `CARD_TOKEN`); billing cards only via SetupIntent `client_secret`.
- New IBAN is `default_for_currency: true`; a debit card is never the default and can't be made one
  (409, BE cards are instant-only); a default method/card can't be removed (409)
  (`app/stripe_service.py`).
- `/api/test-payment` (€25.00, fee = `platform_fee_cents(2500, PLATFORM_FEE_PERCENT)`) and
  `/api/billing/test-charge` (€9.90 off-session) answer 404 unless the key starts `sk_test_`.
- SQLite columns exactly `id, email, display_name, stripe_account_id, created_at` (`app/store.py`);
  Profile reads details live from Stripe and never stores them.
- Same safety as connect-api-onboarding: same-origin guard on non-GET, 32+ char `SESSION_SECRET`,
  PNG/JPEG uploads ≤ 10 MiB read with `read(MAX+1)`, Stripe error → 400/502/500 mapping.
