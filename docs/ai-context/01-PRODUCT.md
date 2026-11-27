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
