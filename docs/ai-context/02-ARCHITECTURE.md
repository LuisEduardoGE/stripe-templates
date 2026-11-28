# Architecture

## Stack

Per template (current templates are all Python):
- Python 3.12, FastAPI 0.165.0, Uvicorn 0.54.0, stripe-python 17.1.0 (`StripeClient`, `client.v1.*`)
- pytest 9.2.0, httpx2 2.16.2 (TestClient), ruff 0.17.6 (line length 120, py312)
- Versions pinned in each template's `requirements.txt` / `requirements-dev.txt`.
- Templates with a front end (today `connect-in-app-onboarding`): Vite 8 + React 19 + TypeScript 6,
  Tailwind 4 + shadcn/ui, Vitest 5 + Testing Library, `@stripe/stripe-js` 10.4 / `@stripe/react-stripe-js`
  7.1, in `frontend/` with a committed `package-lock.json` (pinned versions). Node 24 in CI.

Repo: GNU make, GitHub Actions. Default branch `main`.

## Components

| Path | Role |
|---|---|
| `templates/<name>/` | Self-contained template: `app/`, `tests/`, `Makefile`, `pyproject.toml`, `.env.example`, `README.md` |
| `templates/checkout-one-time-payment/app/main.py` | `create_app(settings, stripe_client)` factory: `POST /checkout`, `GET /checkout/{id}`, `GET /`, `GET /success`, `GET /health` |
| `templates/checkout-one-time-payment/app/config.py` | `Settings.from_env()`, `parse_price_ids()` |
| `templates/checkout-one-time-payment/tests/conftest.py` | `FakeStripeClient` returning real `stripe.checkout.Session` objects via `construct_from` |
| `templates/connect-api-onboarding/app/connect.py` | `ConnectService`: every Stripe call (v2 accounts + account links; v1 external accounts, files, balance, transfers, PaymentIntents); `build_client(key, ca_bundle)` |
| `templates/connect-api-onboarding/app/requirements.py` | `plan_steps()`: requirement field prefix → page (`terms`, `details`, `bank`, `document`), unknown → fallback |
| `templates/connect-api-onboarding/app/main.py` | Jinja2 pages, `SessionMiddleware` (seller_id), same-origin POST guard, `call_stripe()` error mapping (InvalidRequest → 400 with Stripe's message, other → 502) |
| `templates/connect-api-onboarding/scripts/e2e_sandbox.py` | `make e2e`: drives the app's routes against a real sandbox, refuses non-`sk_test_` keys, closes the account |
| `templates/connect-in-app-onboarding/app/api.py` | `create_app(settings, stripe_client)`: JSON API under `/api` (sellers, me, onboarding terms/fields/bank/documents, profile, payouts, payout-methods, instant payouts, billing, test-payment), same-origin guard, `call_stripe()` mapping; serves `frontend/dist` when `SERVE_FRONTEND` is set |
| `templates/connect-in-app-onboarding/app/stripe_service.py` | `ConnectService`: every Stripe call (v2 accounts with recipient + customer; v1 external accounts, files, balance, transfers, payouts, PaymentIntents, SetupIntents, payment_methods); `build_client` |
| `templates/connect-in-app-onboarding/app/registry.py` | Field registry, `plan()` (requirements → steps/fields/documents/unknown), `build_update()` |
| `templates/connect-in-app-onboarding/frontend/src/features/payouts/` | Liftable seller feature: screens, `useMe` polling, `createApi`; router-agnostic via `PayoutsNavigationProvider` |
| `templates/connect-in-app-onboarding/scripts/` | `dev.py` (`make run`: uvicorn :8000 + Vite :5173, BASE_URL = Vite origin); `e2e_sandbox.py` (`make e2e`, JSON API vs real sandbox, two sellers, closes both) |
| `scaffold/` | Minimal FastAPI skeleton (health route + test) copied by `make new`; `__NAME__` placeholder replaced by sed |
| `Makefile` | `help` (default), `list`, `new NAME=`, `install`, `lint`, `test` (loop over templates), `check-catalog` |
| `.github/workflows/ci.yml` | `discover` job (check-catalog, list `templates/*` + `scaffold` as JSON) → `test` matrix job per dir: setup-python 3.12, setup-node 24 when `<dir>/frontend/package.json` exists, `make -C <dir> install lint test`, then `build` for front-end templates |

Dependency injection: templates take the Stripe client as a `create_app` argument so tests pass a
fake; production builds `stripe.StripeClient(settings.stripe_secret_key)`.

## Data flows

Checkout template: browser `POST /checkout {sku}` → server maps sku→price →
`client.v1.checkout.sessions.create` → returns hosted Checkout `url` → Stripe redirects to
`/success?session_id=cs_...` → server `sessions.retrieve` → shows paid/processing. No database.

Connect template: seller signs up → v2 account → terms (date/IP/UA) → `identity.individual` →
IBAN via v1 external account → dashboard re-reads requirements + transfers capability on every load
(no webhooks) → buyer `POST /shop/{id}/pay` → PaymentIntent with `transfer_data.destination` +
`application_fee_amount` → Payment Element confirms in the browser → `/done` asks Stripe for status.

In-app Connect template: React app (Vite on :5173 proxies `/api` to FastAPI :8000 in dev; one origin)
→ `POST /api/sellers` (v2 account, recipient + customer) → checklist from `GET /api/me` (polled 3 s,
≤ 60 s) → terms / registry fields / IBAN / documents → debit card: Card Element `createToken` →
`POST /api/payout-methods/card {token}` → v1 external account (instant-only) → instant payout via v1
`payouts.create` on the connected account. Billing: Payment Element confirms a SetupIntent with
`customer_account`; default card at `configuration.customer.billing.default_payment_method`.

Local sandbox: the owner's Stripe sandbox "stripe-templates" (under the W-Tech IT Solutions account)
has Connect configured; its test keys live in the repo-root `.env` (gitignored). This machine
intercepts TLS: set `STRIPE_CA_BUNDLE` to a PEM built from the Windows cert store for `make e2e`.

## Run, test, deploy

- Whole repo: `make install && make lint && make test`; `make check-catalog`.
- One template: `make -C templates/<name> install|run|test|lint` (`run` reads `.env`, port 8000).
- Front-end template: `make install` also runs `npm ci` (locally needs `NODE_OPTIONS=--use-system-ca`);
  `make build` (Vite → `frontend/dist`), `make serve` (FastAPI serves the build), `make e2e`.
- New template: `make new NAME=<kebab-name>`, then add the README table row.
- Deploy: none (code repo). CI runs on push/PR to `main` and `workflow_dispatch`.
- On this Windows machine the `gh` token lacks `workflow` scope; push with plain `git push`.
