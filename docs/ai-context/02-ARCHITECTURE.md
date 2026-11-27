# Architecture

## Stack

Per template (current templates are all Python):
- Python 3.12, FastAPI 0.165.0, Uvicorn 0.54.0, stripe-python 17.1.0 (`StripeClient`, `client.v1.*`)
- pytest 9.2.0, httpx2 2.16.2 (TestClient), ruff 0.17.6 (line length 120, py312)
- Versions pinned in each template's `requirements.txt` / `requirements-dev.txt`.

Repo: GNU make, GitHub Actions. Default branch `main`.

## Components

| Path | Role |
|---|---|
| `templates/<name>/` | Self-contained template: `app/`, `tests/`, `Makefile`, `pyproject.toml`, `.env.example`, `README.md` |
| `templates/checkout-one-time-payment/app/main.py` | `create_app(settings, stripe_client)` factory: `POST /checkout`, `GET /checkout/{id}`, `GET /`, `GET /success`, `GET /health` |
| `templates/checkout-one-time-payment/app/config.py` | `Settings.from_env()`, `parse_price_ids()` |
| `templates/checkout-one-time-payment/tests/conftest.py` | `FakeStripeClient` returning real `stripe.checkout.Session` objects via `construct_from` |
| `scaffold/` | Minimal FastAPI skeleton (health route + test) copied by `make new`; `__NAME__` placeholder replaced by sed |
| `Makefile` | `help` (default), `list`, `new NAME=`, `install`, `lint`, `test` (loop over templates), `check-catalog` |
| `.github/workflows/ci.yml` | `discover` job (check-catalog, list `templates/*` + `scaffold` as JSON) → `test` matrix job per dir: setup-python 3.12, `make -C <dir> install lint test` |

Dependency injection: templates take the Stripe client as a `create_app` argument so tests pass a
fake; production builds `stripe.StripeClient(settings.stripe_secret_key)`.

## Data flows

Checkout template: browser `POST /checkout {sku}` → server maps sku→price →
`client.v1.checkout.sessions.create` → returns hosted Checkout `url` → Stripe redirects to
`/success?session_id=cs_...` → server `sessions.retrieve` → shows paid/processing. No database.

## Run, test, deploy

- Whole repo: `make install && make lint && make test`; `make check-catalog`.
- One template: `make -C templates/<name> install|run|test|lint` (`run` reads `.env`, port 8000).
- New template: `make new NAME=<kebab-name>`, then add the README table row.
- Deploy: none (code repo). CI runs on push/PR to `main` and `workflow_dispatch`.
- On this Windows machine the `gh` token lacks `workflow` scope; push with plain `git push`.
