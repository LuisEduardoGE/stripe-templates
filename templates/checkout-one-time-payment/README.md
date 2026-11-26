# Checkout: one-time payment

**Sell a fixed-price product with Stripe Checkout, without ever letting the browser decide the price.**

Part of [stripe-templates](../../README.md).

## Features

- **Server-side catalog**: the client sends a `sku`; the server maps it to a Stripe `price_...` ID.
  Requests carrying `amount`, `price` or any unknown field are rejected with `422`.
- **Idempotent session creation**: an `Idempotency-Key` header is forwarded to Stripe, so a
  double-click or a retried request returns the same Checkout Session instead of creating two.
- **Payment confirmed with Stripe, not with the URL**: the success page retrieves the session and
  only reports success when `payment_status` is `paid` or `no_payment_required`.
- **Safe failure modes**: unknown SKUs and non-`cs_` IDs never reach Stripe; Stripe outages become a
  `502` with a generic message (no provider error text leaks to the browser).
- Tests use real `stripe.checkout.Session` objects, not dicts, so they exercise the SDK's object API.

## Tech Stack

| Layer | Choice |
|---|---|
| Language | Python 3.12 |
| Web framework | FastAPI 0.165, Uvicorn |
| Stripe SDK | stripe-python 17.1.0 (`StripeClient`) |
| Tests / lint | pytest, FastAPI `TestClient`, ruff |

## Architecture

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as This app
    participant S as Stripe
    B->>A: POST /checkout {sku} + Idempotency-Key
    A->>A: sku → price_id (server catalog)
    A->>S: checkout.sessions.create(price_id)
    S-->>A: session {id, url}
    A-->>B: 201 {id, url}
    B->>S: redirect to hosted Checkout, pays
    S-->>B: redirect to /success?session_id=cs_...
    B->>A: GET /success
    A->>S: checkout.sessions.retrieve(cs_...)
    A-->>B: "paid" only if payment_status says so
```

## Quick Start

```bash
cp .env.example .env    # add a test-mode key and one price ID
make install
make run                # http://localhost:8000
```

Pay with the test card `4242 4242 4242 4242`, any future expiry date and any CVC.

## Configuration

| Variable | Purpose | Example |
|---|---|---|
| `STRIPE_SECRET_KEY` | Secret key (test mode while developing) | `sk_test_...` |
| `STRIPE_PRICE_IDS` | Server-side catalog, `sku=price_id` pairs | `ebook=price_1Q...,course=price_1R...` |
| `BASE_URL` | Public URL of the app for Stripe's redirects | `https://shop.example` |

## API

| Method | Path | Description |
|---|---|---|
| `POST` | `/checkout` | Body `{"sku": "ebook", "quantity": 1}` (quantity 1–10). Optional `Idempotency-Key` header. Returns `201 {id, url}` |
| `GET` | `/checkout/{session_id}` | `{id, status, payment_status, fulfillable, amount_total, currency}` |
| `GET` | `/` | Demo page with one buy button per SKU |
| `GET` | `/success` | Result page Stripe redirects to |
| `GET` | `/health` | Liveness check |

## Testing

```bash
make test
make lint
```

The tests replace `StripeClient` with an in-memory fake, so they need no network access or Stripe keys.

## Project Structure

```
app/config.py      Settings from the environment, STRIPE_PRICE_IDS parser
app/main.py        FastAPI app: create session, look up session, demo pages
tests/conftest.py  Fake StripeClient that returns real stripe.checkout.Session objects
tests/             Checkout and config tests
```

## Lessons from production

- **The success URL is not a receipt.** Anyone can open `/success?session_id=...`, and delayed payment
  methods (SEPA Debit, Boleto, bank transfers) finish Checkout with `payment_status: "unpaid"` and
  settle days later. Always ask Stripe.
- **Fulfil from a webhook, not from the success page.** The customer may close the tab before the
  redirect. Listen for `checkout.session.completed` and `checkout.session.async_payment_succeeded`;
  [fastapi-stripe-webhooks](https://github.com/LuisEduardoGE/fastapi-stripe-webhooks) shows how to
  handle them safely (signature check, idempotency, ordering).
- **Never accept prices from the client.** A modified request body is all it takes to buy a course for
  one cent if the server forwards `amount`.
