# Connect: in-app onboarding and account management (Accounts v2 + React)

**A Stripe Connect platform where sellers never leave the app: onboarding, documents, payout methods,
instant payouts and the card the seller pays the platform with all happen on the app's own React
screens, backed by a FastAPI JSON API.**

Part of [stripe-templates](../../README.md). The server-rendered predecessor is
[connect-api-onboarding](../connect-api-onboarding).

## Features

- **No Stripe-hosted pages, anywhere.** No hosted or embedded onboarding, no account links (not even
  as a fallback), no Stripe Dashboard for sellers (`dashboard: "none"`). A test checks that an
  unknown requirement never creates an account link. The only Stripe UI is the card fields of Stripe Elements, iframes inside
  the app's own page, which keep card numbers off the server.
- **A checklist driven by Stripe's requirements.** Payouts shows terms → details → bank → documents →
  extra info, each *done*, *to do*, *being reviewed*, *later* or *problem*, with Stripe's rejection
  reason next to the step. Only `currently_due`/`past_due` entries block; `eventually_due` is "later";
  `awaiting_action_from: stripe` is "being reviewed". While Payouts is open the app polls `/api/me`
  every 3 s (tab visible, at most 60 s) until the seller is ready or a step needs them, then offers
  a "Check again" button.
- **A field registry instead of hard-coded forms.** `app/registry.py` maps each Stripe requirement
  field to a label, an input kind (text, date, country, phone, Belgian national register number...),
  validation and the Accounts v2 update path. The API returns the fields Stripe wants and the front end
  renders them, so supporting a new field is one registry entry. A requirement the registry doesn't
  know shows "We need to check one more thing with you" with a support contact, never a Stripe link.
- **Payouts managed in-app.** Earnings (pending/available balance, last transfers), payout history, an
  IBAN as the default payout destination, and debit cards added through a Stripe Elements card field
  (`stripe.createToken`, the server only ever sees a `tok_...`). Belgian debit cards take instant
  payouts only, so a card is used by **Pay out now**; Stripe's instant-payout fee is pointed out in the
  dialog with a link to Stripe's pricing, and Stripe's own message is shown when the platform or the
  card isn't eligible. The payout screens open once Stripe has verified the seller (transfers
  `active`); before that the API answers `409` and the app says payouts start after verification.
- **The seller is also a customer.** The same v2 account gets the `customer` configuration: Settings →
  Billing saves cards through the Payment Element (SetupIntent with `customer_account`), sets the
  default and charges a €9.90 test fee off-session.
- **Settings is real account management.** Profile reads the current details live from Stripe (never
  stored) and edits them through the same registry; Documents re-sends an ID; payout methods and
  billing cards can be set as default or removed.
- **Safe by default** (carried over from connect-api-onboarding): same-origin check on every non-GET
  request, 32+ character session secret, uploads type-checked before reading and capped at 10 MB in
  memory, idempotency keys on payments and payouts, a 502 when Stripe is down and a logged 500
  (class, code, request id only) when the platform's setup is wrong. SQLite holds only id, email, shop
  name and Stripe account id. Test-only endpoints answer 404 unless the key is `sk_test_`.
- **Three kinds of tests**: 127 pytest tests against an in-memory fake returning real `StripeObject`s,
  134 Vitest tests with Stripe.js mocked, and `make e2e` against your own Stripe sandbox.

## Tech Stack

| Layer | Choice |
|---|---|
| API | Python 3.12, FastAPI 0.165, Starlette sessions, SQLite (stdlib) |
| Stripe (server) | stripe-python 17.1.0: Accounts **v2** for sellers; v1 for IBANs, debit cards, files, balance, payouts, PaymentIntents, SetupIntents |
| Front end | React 19, TypeScript 6, Vite 8, Tailwind CSS 4, shadcn/ui components (Radix), react-router 7 |
| Stripe (browser) | `@stripe/stripe-js` 10.4 + `@stripe/react-stripe-js` 7.1: Card Element (payout cards), Payment Element (billing cards) |
| Tests / lint | pytest, FastAPI `TestClient`, ruff; Vitest, Testing Library, ESLint, `tsc` |

## Architecture

```mermaid
sequenceDiagram
    participant S as Seller (React app)
    participant P as Platform API (FastAPI)
    participant St as Stripe
    S->>P: POST /api/sellers
    P->>St: v2 accounts.create (dashboard none, recipient + customer)
    S->>P: terms, details, IBAN (one step each)
    P->>St: v2 accounts.update · v1 external_accounts.create
    S->>P: GET /api/me (polls)
    P->>St: retrieve requirements + transfers capability
    P-->>S: steps, fields to fill, ready
    S->>St: Card Element: createToken (card number stays at Stripe)
    S->>P: POST /api/payout-methods/card {token}
    P->>St: v1 external_accounts.create (debit card, instant only)
    S->>St: Payment Element confirms a SetupIntent (billing card)
    S->>P: POST /api/payouts/instant {destination, amount}
    P->>St: v1 payouts.create method=instant (on the connected account)
```

| Module | Responsibility |
|---|---|
| `app/stripe_service.py` | Every Stripe call. SDK objects become dicts here and nowhere else |
| `app/registry.py` | Field registry, requirement → step mapping, validation, v2 update builder |
| `app/api.py` | JSON routes, session, same-origin guard, Stripe error mapping, serves the built app |
| `app/validation.py` · `app/store.py` · `app/config.py` | IBAN and fee helpers · seller registry (no personal data) · settings |
| `frontend/src/features/payouts/` | Every seller screen, hooks and the API client: the part you lift |
| `frontend/src/shell/`, `App.tsx` | Sidebar shell and routes of this demo app |

## Quick Start

1. In a Stripe **sandbox**, set up Connect (Dashboard > Connect > Get started) with: *Buyers will
   purchase from you* → *paid out individually* → *Build your own onboarding* → *Build your own with
   our API*. You acknowledge the platform's responsibilities there; read them first.
2. Run it (needs Python 3.12 and Node 24+):

```bash
cp .env.example .env    # add the sandbox's test keys and a SESSION_SECRET
make install
make run                # API on :8000 + Vite on :5173; open http://localhost:5173
```

`make serve` builds the front end and serves app and API together from FastAPI on `:8000`.

## Test values (sandbox only)

| Where | Value | Effect |
|---|---|---|
| Date of birth | `1901-01-01` | identity matches |
| Street | `address_full_match` | address matches (use a real city and postal code, e.g. Brussels 1000) |
| Date of birth + street | `1900-01-01` + `address_no_match` | Stripe asks for an ID document (as "later", ~50 s after verification); any PNG/JPEG answers it in a sandbox |
| Website | any real `https://` URL | `https://example.com/...` is rejected with `Invalid URL` |
| IBAN | `BE62 5100 0754 7061` | becomes the default payout destination |
| Debit card (API token) | `tok_visa_debit_be_transferSuccess` | Belgian Visa debit, `available_payout_methods: ["instant"]` (used by `make e2e`) |
| Billing card | `4242 4242 4242 4242`, any future date, any CVC | saved off-session; the €9.90 test charge succeeds |

Of Stripe's `tok_visa_debit_be_*` test tokens, only `transferSuccess` was run against this template. In the browser the Card Element needs a debit card number from Stripe's testing docs.

## Configuration

| Variable | Purpose |
|---|---|
| `STRIPE_SECRET_KEY` / `STRIPE_PUBLISHABLE_KEY` | Platform keys (test mode while developing; test-only routes need `sk_test_`) |
| `SESSION_SECRET` | Signs the seller session cookie (32+ random characters) |
| `BASE_URL` | Public origin; non-GET requests from other origins get `403`. `make run` sets it to the Vite origin |
| `PLATFORM_FEE_PERCENT` | Platform's share of each sale, `0`–`100` (default `10`), rounded half up in cents |
| `DATABASE_PATH` | SQLite seller registry (default `connect.db`) |
| `STRIPE_CA_BUNDLE` | Optional PEM bundle for networks that intercept TLS |
| `SERVE_FRONTEND` | Folder of the built app for FastAPI to serve (`make serve` sets `frontend/dist`) |

Behind a reverse proxy, run uvicorn with `--proxy-headers` so the IP recorded for the terms acceptance
is the seller's, not the proxy's, and set a body-size limit for document uploads at the proxy.

## Routes

All `/api` routes except sign-up answer `401` without a session.

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | `{"status": "ok"}` for uptime checks |
| `POST` | `/api/sellers` | `{email, display_name}`: creates the v2 account (recipient + customer), starts the session |
| `GET` | `/api/me` | Seller, checklist steps, fields to fill, `ready`, `transfers`, `test_mode`, publishable key |
| `POST` | `/api/onboarding/terms` · `/fields` · `/bank` | `{accept: true}` · `{field: value}` (registry fields) · `{iban, holder}` |
| `POST` | `/api/onboarding/documents` | Multipart `document`, `front`, `back` (PNG/JPEG, 10 MB each) |
| `GET` | `/api/profile` | Current details, read live from Stripe |
| `GET` | `/api/payouts` | Balance, recent transfers, payout history, payout methods (`409` until verified) |
| `POST` | `/api/payout-methods/card` | `{token}` from `stripe.createToken`; raw card numbers are rejected |
| `POST` · `DELETE` | `/api/payout-methods/{id}/default` · `/api/payout-methods/{id}` | Set default (bank accounts only) · remove (non-default only) |
| `POST` | `/api/payouts/instant` | `{destination, amount}` in cents, to a debit card; `Idempotency-Key` header |
| `POST` | `/api/billing/setup-intent` | `client_secret` for the Payment Element |
| `GET` · `POST` · `DELETE` | `/api/billing/cards` · `/{id}/default` · `/{id}` | List, set default, remove billing cards |
| `POST` | `/api/test-payment` · `/api/billing/test-charge` | Test mode only: €25.00 destination charge · €9.90 off-session charge |

## Testing

```bash
make test    # 127 pytest + 134 Vitest tests, no keys or network needed
make lint    # ruff, ESLint, tsc
make build
make e2e     # full flow against your sandbox; refuses live keys; closes the accounts it creates
PLATFORM_FEE_PERCENT=1 make e2e E2E_ARGS=--keep   # 1% fee; keep the accounts to inspect in the Dashboard
```

`make e2e` drives the same JSON API the React app calls: sign-up, terms, details, IBAN, wait until
ready, a debit card (not the default, `instant: true`), a billing card saved through a SetupIntent and
charged €9.90 off-session, a €25.00 test payment whose fee and transfer it checks on Stripe's side, an
instant payout of €1.00 to the card (Stripe's answer is printed either way), the profile read back,
and a second seller whose failing test values make Stripe ask for an ID document, answered through
`/api/onboarding/documents`. Extra-info fields (phone, ID number, nationality...) are covered by the
fake-backed tests only: no sandbox value was found that makes Stripe ask for them. The Elements card
fields run in the browser and are mocked in Vitest.

## Lifting the seller screens into your app

`frontend/src/features/payouts/` is self-contained and router-agnostic. To use it in another React
or Next.js app:

1. Copy `src/features/payouts/`, plus `src/components/ui/` and `src/lib/utils.ts` (the shadcn/ui
   components and the `cn` helper it imports), and install the dependencies from `package.json`.
2. Create the API client once, outside render (as `main.tsx` does) or in a `useMemo`:
   `createApi("/api", onUnauthorized)`, where `onUnauthorized` sends a lost session to sign-up. The
   `api` object must be stable across renders: the hooks refetch whenever it changes.
3. Wrap the screens in `<PayoutsNavigationProvider navigate={...} LinkComponent={...}>`, passing your
   router (react-router's `useNavigate` + `Link` as in `App.tsx`, or `useRouter().push` + `next/link`).
   In Next.js, mount the screens under a `"use client"` boundary; nothing reads `window` or storage
   during render, and Stripe.js loads lazily from an effect.
4. Serve the API on the same origin (proxy `/api`), so the same-origin guard and the Lax session
   cookie keep working.

Profile's field labels and grouping (`ProfilePage.tsx`, `PROFILE_SECTIONS`) mirror `app/registry.py`:
a new field is added in both places (the API validates every value again).

## Project Structure

```
app/api.py                    JSON API (create_app factory)
app/stripe_service.py         Stripe service layer (v2 accounts, v1 external accounts/files/payouts/payments)
app/registry.py               field registry and requirement -> step mapping
app/validation.py             IBAN and platform fee helpers
app/store.py                  seller registry
scripts/dev.py                `make run`: API + Vite together
scripts/e2e_sandbox.py        end-to-end run against a real sandbox
tests/fakes.py                FakeStripe returning real StripeObjects
frontend/src/features/payouts screens, hooks, API client (liftable)
frontend/src/components/ui    shadcn/ui components
frontend/src/shell            sidebar shell of the demo app
```

## Lessons from production

All measured against a real sandbox while building this template:

- **Belgian debit cards are instant-only.** A BE debit card added as an external account comes back
  with `available_payout_methods: ["instant"]`, so it can't receive scheduled payouts. The IBAN stays
  the default, the API refuses to make a card the default (`409`), and cards get "Pay out now".
- **Instant payouts worked right after the transfer.** In the sandbox, a €1.00 instant payout to the
  card was accepted (`pending`) seconds after the €25.00 destination charge, without waiting for
  funds to become available. When Stripe refuses one (platform or card not eligible), the app shows
  Stripe's message instead of a generic error.
- **One account, two roles.** Adding the `customer` configuration at creation lets the platform bill
  the seller's own account: SetupIntents and PaymentIntents take `customer_account` (no separate
  `cus_` object), saved cards are listed with `payment_methods.list(customer_account=...)`, and the
  default card lives at `configuration.customer.billing.default_payment_method` (the first saved card
  becomes the default when there is none). Closing the account
  names both configurations: `applied_configurations: ["customer", "recipient"]`.
- **No account links means owning every requirement.** Without the hosted fallback, every field
  Stripe can ask for needs a registry entry. Unknown ones are surfaced, logged and routed to support
  instead of a link; keep the registry current as Stripe adds fields.
- **A failed identity check asks for a document later, not now.** With a non-matching birth date and
  address, transfers still went `active`; about 50 s later Stripe added
  `identity.individual.documents.primary_verification` as `eventually_due` with
  `verification_failed_keyed_identity`. Uploading a photo cleared it ~30 s later. Show "later"
  items, or sellers meet them as a sudden block.
- **Ask for the terms first** (DEC-003, from the previous template): terms → details → IBAN made
  transfers `active` within about 10 s here too.
- **Card numbers stay in Stripe's iframes.** Payout cards are tokenised with `createToken` and the API
  accepts only `tok_...` strings; billing cards go through a SetupIntent `client_secret`, so card
  data never reaches the platform's server.
- **Webhooks next.** This template polls `/api/me` to stay small. In production, listen for
  `v2.core.account[requirements].updated` and capability events, and harden the endpoint like
  [fastapi-stripe-webhooks](https://github.com/LuisEduardoGE/fastapi-stripe-webhooks) does.

## Not included (yet)

Company sellers (owners, directors, representative), countries other than Belgium, webhooks, real
authentication (the demo session cookie is not login), a buyer storefront (the test payment stands in
for it), changing the payout schedule, refunds and disputes UI.
