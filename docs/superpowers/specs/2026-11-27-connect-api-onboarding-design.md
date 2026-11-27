# Design: `templates/connect-api-onboarding`

Date: 2026-11-27 · Status: approved 2026-11-27 (built; see the template README for what changed during the build)

## Intent

A Stripe Connect marketplace where **the platform's own pages do the whole seller flow**: account
creation, identity details, bank account, Stripe terms acceptance, follow-up requirements, getting
paid and seeing the balance. Sellers never see a Stripe-hosted page or an embedded Stripe onboarding
component. Public, copy-ready template in `stripe-templates`, same standard as
`checkout-one-time-payment` (tests without keys, README with lessons from production, green CI).

## Goals

- Individual sellers in Belgium/EU (EUR) complete onboarding entirely in platform pages.
- Buyers pay a seller's product on a platform page; the platform keeps a fee; the seller is paid out.
- Seller dashboard on the platform: what Stripe still needs, balance, recent transfers.
- One command runs the whole flow against the real `stripe-templates` sandbox.

## Non-goals (follow-ups)

- Company sellers (41 requirements: owners, directors, executives, representative, tax ID).
- Webhooks (`v2.core.account[requirements].updated` thin events) — status is read live from Stripe
  on each page load; README points to `fastapi-stripe-webhooks` for the hardening.
- Real authentication, refunds/disputes UI, split payouts, multi-currency, account tokens (option 2).

## Anti-goals

- Storing or logging seller personal data (name, birth date, address, IBAN). Only the Stripe
  account ID, contact email and display name are persisted.
- Stripe-hosted onboarding as the main path. It exists only as a fallback for requirements the API
  cannot satisfy.

## Constraints (verified 2026-11-27 against sandbox `acct_1UgB7MPx3kYAUmE7`)

- Platform setup (done in Dashboard): buyers purchase from the platform, individual payouts
  (destination charges), "build your own onboarding", account management via API; platform liable
  for refunds, chargebacks and negative balances.
- Accounts v2 on SDK default API version `2026-11-18.endive` (stripe-python 17.1.0).
- BE individual requirements: `defaults.profile.business_url`, `external_account`,
  ToS `date` + `ip`, `identity.individual.{given_name, surname, date_of_birth.*, address.line1/city/postal_code}`.
- `business_url` must be a real URL: `https://example.com/...` → `Invalid URL`.
- v2 vault has only GB/US bank accounts → IBAN goes through **v1** `accounts.external_accounts.create`
  (works on v2 accounts).
- `payment_method_types` is rejected; use `automatic_payment_methods`.
- Transfers capability went `pending` → `active` ~9 s after the last requirement.
- Destination charge: `transfer_data.destination` + `application_fee_amount`; 25.00 € with 2.50 € fee
  → seller pending balance 22.50 €.
- v2 account link: `use_case.type = account_update` with `refresh_url`/`return_url` only.
- Stripe docs: platform must present the Stripe Services Agreement + Connected Account Agreement and
  get express consent; update collection at least every 6 months; risk reviews / liveness checks
  can't be answered via API (→ fallback link).

## Approaches considered

1. **Accounts v2, server-side collection** — chosen by the owner (2026-11-27). Stripe's recommended API;
   simplest to read; verified end to end. Personal data transits the platform server (fine outside France).
2. Accounts v2 + account tokens via Stripe.js — PII never reaches the server; more JS, harder to test;
   required only for French platforms. Possible later variant.
3. Accounts v1 with `controller` — most examples online, but the SDK warns against it for new integrations.

## Design

**Stack:** FastAPI + Jinja2 server-rendered pages (no SPA), stripe-python 17.1.0, SQLite (stdlib),
pytest + ruff. Stripe client injected into `create_app()` so tests use fakes returning real
`StripeObject`s. Optional `STRIPE_CA_BUNDLE` setting for TLS-intercepting networks.

**Seller flow (platform pages):**
1. `/sellers/new` — email + display name → `v2.core.accounts.create` (`dashboard: none`,
   `identity.country: be`, `entity_type: individual`, recipient `stripe_transfers` requested,
   `fees_collector`/`losses_collector: application`, `currency: eur`). Seller row saved; session cookie set.
2. `/onboarding/details` — name, birth date, address, website → `v2.core.accounts.update`.
3. `/onboarding/bank` — IBAN + holder name → v1 external account (server-side IBAN format check).
4. `/onboarding/terms` — checkbox + links to both Stripe agreements → ToS attestation with server
   time, client IP, User-Agent.
5. `/onboarding/document` — shown only if an identity-document requirement appears: upload to Files
   API (`purpose=identity_document`), then `identity.individual.documents.primary_verification`.
6. `/dashboard` — live requirements from Stripe mapped to friendly labels, each linking to the page
   that collects it; any requirement the app can't map → "Stripe needs to verify this directly" button
   that creates a v2 account link (the only Stripe-hosted screen). Shows transfers capability status,
   balance (`v1.balance` with `stripe_account`) and recent transfers.

**Buyer flow:** `/shop/{seller_id}` lists a demo product; checkout page uses Stripe's Payment Element
(card fields must come from Stripe.js for PCI — this is the buyer side, not seller onboarding).
Server creates the PaymentIntent with `transfer_data.destination`, `application_fee_amount`
(`PLATFORM_FEE_PERCENT`, default 10), `automatic_payment_methods`, idempotency key. Only sellers
whose transfers capability is active can be bought from.

**Tests (CI, no keys):** account create params; requirement → page mapping, unknown → fallback;
ToS records date/IP/UA; IBAN validation + v1 call; fee math (rounding in cents); inactive seller
can't sell; PII never written to SQLite or logs.

**Sandbox E2E (`make e2e`, local only):** runs the spike's flow through the app's own service layer
with Stripe test values (DOB 1901-01-01, `address_full_match`, IBAN `BE62510007547061`,
`pm_card_visa`), asserts transfers active + 22.50 € pending, then closes the account.

## Left to the builder

Page styling (plain, accessible HTML + one small CSS file), friendly labels per requirement, exact
validation messages, module layout inside `app/`.
