# Connect: platform-hosted onboarding (Accounts v2)

**A Stripe Connect marketplace where sellers never see Stripe: the platform's own pages collect identity,
bank account and terms acceptance through the API, then the platform takes payments and pays sellers out.**

Part of [stripe-templates](../../README.md).

## Features

- **Onboarding entirely on platform pages**: sign-up, Stripe terms, personal details, IBAN, and an
  identity-document upload that appears only if Stripe asks for one. No Stripe-hosted onboarding, no
  embedded onboarding components, no Stripe Dashboard for sellers (`dashboard: "none"`).
- **Requirements-driven**: the seller dashboard reads `requirements.entries` live from Stripe and maps
  each field to the page that collects it, with Stripe's rejection reason next to it. Only fields a
  page really sends are mapped; entries Stripe is reviewing (`awaiting_action_from: stripe`) aren't
  shown as to-dos, and `eventually_due` ones are listed as "later" without blocking sales.
- **Honest fallback**: anything the API can't satisfy (risk reviews, liveness checks, fields added after
  this template) gets one "Continue with Stripe" button backed by a v2 account link. That's the only
  Stripe-hosted screen, and only when it's needed.
- **Destination charges with a platform fee**: the buyer pays the platform, which keeps
  `PLATFORM_FEE_PERCENT` and transfers the rest. Only sellers whose transfers capability is `active`
  can sell.
- **No personal data on the platform**: name, birth date, address, IBAN and ID photos go straight to
  Stripe. SQLite holds only the seller ID, email, shop name and Stripe account ID, and a test checks
  that the app never writes them to SQLite or its own logs. Stripe errors are logged by class, code
  and request ID only. (The Stripe SDK itself logs full request bodies at debug level: never run
  with `STRIPE_LOG=debug` in production.)
- **Safe by default**: same-origin check on every POST (blocks login CSRF on sign-up), session secret
  must be 32+ random characters, ID photos capped at 10 MB each in memory, idempotency keys on
  payments, a 502 when Stripe is down and a logged 500 when the platform's Stripe setup is wrong.
  Multipart forms are spooled to disk before the cap applies, so set a body-size limit at your
  proxy (e.g. nginx `client_max_body_size 25m;`).
- **Two kinds of tests**: 112 tests run against an in-memory fake that returns real `StripeObject`s;
  `make e2e` runs the whole flow against your own Stripe sandbox.

## Tech Stack

| Layer | Choice |
|---|---|
| Language | Python 3.12 |
| Web | FastAPI 0.165, Jinja2 (server-rendered), Starlette sessions |
| Stripe | stripe-python 17.1.0: Accounts **v2** for sellers; v1 for IBANs, files, balance, PaymentIntents |
| Buyer card form | Stripe.js Payment Element (card data never touches the platform) |
| Storage | SQLite (stdlib) |
| Tests / lint | pytest, FastAPI `TestClient`, ruff |

## Architecture

```mermaid
sequenceDiagram
    participant S as Seller
    participant P as Platform (this app)
    participant St as Stripe
    participant B as Buyer
    S->>P: sign up (email, shop name)
    P->>St: v2 accounts.create (dashboard none, recipient, platform liable)
    S->>P: accept Stripe terms
    P->>St: identity.attestations.terms_of_service (date, IP, user agent)
    S->>P: name, birth date, address, website
    P->>St: v2 accounts.update (identity.individual)
    S->>P: IBAN
    P->>St: v1 external_accounts.create
    P->>St: retrieve requirements + transfers capability
    St-->>P: nothing due, transfers active
    B->>P: buy (Payment Element)
    P->>St: PaymentIntent: transfer_data.destination + application_fee_amount
    St-->>S: 25.00 € minus 2.50 € fee = 22.50 € pending
```

| Module | Responsibility |
|---|---|
| `app/connect.py` | Every Stripe call. SDK objects become dicts here and nowhere else |
| `app/requirements.py` | Maps Stripe requirement fields to platform pages; unknown ones go to the fallback |
| `app/validation.py` | Form parsing, IBAN mod-97 check, fee rounding (pure functions) |
| `app/store.py` | Seller registry (no personal data) |
| `app/main.py` | Routes, session, same-origin guard, error handling |

## Quick Start

1. In a Stripe **sandbox**, set up Connect (Dashboard > Connect > Get started) with: *Buyers will
   purchase from you* → *paid out individually* → *Build your own onboarding* → *Build your own with
   our API*. You acknowledge the platform's responsibilities there; read them first.
2. Run it:

```bash
cp .env.example .env    # add the sandbox's test keys and a SESSION_SECRET
make install
make run                # http://localhost:8000/sellers/new
```

Onboard with the test values below, then buy from the shop with card `4242 4242 4242 4242`.

## Test values (sandbox only)

| Field | Value | Effect |
|---|---|---|
| Date of birth | `1901-01-01` | identity matches |
| Street | `address_full_match` | address matches (use a real city and postal code, e.g. Brussels 1000) |
| Website | any real `https://` URL | `https://example.com/...` is rejected with `Invalid URL` |
| IBAN | `BE62 5100 0754 7061` | payouts succeed |
| Card | `4242 4242 4242 4242` | payment succeeds |

## Configuration

| Variable | Purpose |
|---|---|
| `STRIPE_SECRET_KEY` / `STRIPE_PUBLISHABLE_KEY` | Platform keys (test mode while developing) |
| `SESSION_SECRET` | Signs the seller session cookie |
| `BASE_URL` | Public origin; Stripe redirects here, and POSTs from other origins get `403` |
| `PLATFORM_FEE_PERCENT` | Platform's share of each sale, `0`–`100` (default `10`), rounded half up in cents |
| `DATABASE_PATH` | SQLite seller registry (default `connect.db`) |
| `STRIPE_CA_BUNDLE` | Optional PEM bundle for networks that intercept TLS |

Behind a reverse proxy, run uvicorn with `--proxy-headers` so the IP recorded for the terms acceptance
is the seller's, not the proxy's.

## Routes

| Method | Path | Description |
|---|---|---|
| `GET/POST` | `/sellers/new` | Sign up; creates the v2 connected account |
| `GET/POST` | `/onboarding/terms` · `/details` · `/bank` · `/document` | One page per requirement group |
| `GET` | `/dashboard` | What Stripe still needs, earnings and recent transfers |
| `POST` | `/dashboard/verify-with-stripe` | Fallback: redirect to a v2 account link |
| `GET` | `/` · `/shop/{id}` | Shops that can sell · product page with the Payment Element |
| `POST` | `/shop/{id}/pay` | Creates the destination-charge PaymentIntent (`Idempotency-Key` header) |
| `GET` | `/shop/{id}/done` | Result page; asks Stripe for the PaymentIntent status |

## Testing

```bash
make test    # 112 tests, no keys or network needed
make lint
make e2e     # full flow against your sandbox; refuses live keys; closes the account it creates
PLATFORM_FEE_PERCENT=1 make e2e E2E_ARGS=--keep   # 1% fee; keep the seller to inspect in the Dashboard
```

## Project Structure

```
app/connect.py         Stripe service layer (v2 accounts, v1 bank/files/balance/payments)
app/requirements.py    requirement field -> onboarding page
app/validation.py      details form, IBAN, platform fee
app/store.py           seller registry
app/main.py            FastAPI app
app/templates/         Jinja2 pages
scripts/e2e_sandbox.py end-to-end run against a real sandbox
tests/fakes.py         FakeStripe returning real StripeObjects
```

## Lessons from production

All measured against a real sandbox while building this template:

- **Ask for the terms first.** If Stripe evaluates the account before the terms acceptance arrives,
  the transfers capability goes `restricted`. It recovered only about a minute after the terms came in.
  Sending terms first, then details, then the IBAN made transfers `active` about 10 s after the last step.
- **Accounts v2 has no EU bank-account endpoint.** The v2 vault only has GB and US accounts, so IBANs
  go through v1 `accounts/{id}/external_accounts`, which works on v2 accounts.
- **`payment_method_types` is gone** on current API versions; use `automatic_payment_methods`.
- **Requirements lag behind updates.** Right after an update, `requirements` can still list what you
  just sent. Re-read them on the next page load (or from webhooks), never immediately after a write.
- **Map requirement fields exactly, never by prefix.** A catch-all `identity.individual.` rule would
  send a seller to the details page for `phone` or `id_numbers`, which that page doesn't send:
  an endless loop. Unknown fields belong in the Stripe-hosted fallback.
- **Make a new IBAN the default.** Adding a bank account without `default_for_currency: true`
  leaves payouts on the old (rejected) one.
- **`example.com` is not a business URL.** Stripe answers `Invalid URL`, so show Stripe's message
  next to the field instead of a generic error.
- **You own the compliance.** With "build your own onboarding" the platform is liable for refunds,
  chargebacks and negative balances, must screen sellers, and must update what it collects at least
  every six months. French platforms must use account tokens so personal data never reaches their server.
- **Webhooks next.** This template reads status live to stay small. In production, listen for
  `v2.core.account[requirements].updated` and capability events, and harden the endpoint like
  [fastapi-stripe-webhooks](https://github.com/LuisEduardoGE/fastapi-stripe-webhooks) does.

## Not included (yet)

Company sellers (owners, directors, representative, tax ID), webhooks, real authentication (the demo
session cookie is not login), refunds and disputes UI, split payouts.
