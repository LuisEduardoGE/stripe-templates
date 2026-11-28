# Stripe Templates

**Small, tested, copy-ready Stripe integrations, each one a single concept learned from running payments in production.**

[![CI](https://github.com/LuisEduardoGE/stripe-templates/actions/workflows/ci.yml/badge.svg)](https://github.com/LuisEduardoGE/stripe-templates/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)
![Python 3.12](https://img.shields.io/badge/python-3.12-3776AB?style=flat-square&logo=python&logoColor=white)
![stripe-python 17.1](https://img.shields.io/badge/stripe--python-17.1-635BFF?style=flat-square&logo=stripe&logoColor=white)

Every template is a self-contained folder with its own app, tests, `Makefile` and README. Copy the folder
into your project, add your test-mode keys and run it. The repo grows one template at a time.

## Templates

| Template | What it shows | Stack |
|---|---|---|
| [checkout-one-time-payment](templates/checkout-one-time-payment) | Stripe Checkout for a fixed-price product: server-side price catalog, idempotent session creation, payment confirmed with Stripe instead of the success URL | FastAPI |
| [connect-api-onboarding](templates/connect-api-onboarding) | Stripe Connect marketplace where sellers onboard entirely on the platform's own pages (Accounts v2, no Stripe-hosted onboarding): identity, IBAN, terms, requirements, destination charges with a platform fee, seller balance | FastAPI |
| [connect-in-app-onboarding](templates/connect-in-app-onboarding) | Stripe Connect where sellers never leave the app: requirement-driven onboarding from a field registry (no account links, no Stripe-hosted pages), IBAN and debit-card payout methods, instant payouts, and a billing card on the same Accounts v2 account (customer configuration) | FastAPI + React |

Related: [fastapi-stripe-webhooks](https://github.com/LuisEduardoGE/fastapi-stripe-webhooks) covers the
webhook side in depth (signature verification, idempotency, out-of-order events, subscription state).

## Features

- **One concept per template**, small enough to read in one sitting.
- **Tested without Stripe access**: each template's tests run against an in-memory fake that returns
  real `stripe-python` objects, so CI needs no keys or network access.
- **"Lessons from production"** in every template README: why each piece of code exists.
- **Self-checking repo**: CI finds every template on its own, tests each one in a separate job and
  fails if a template is missing from the table above.

## Tech Stack

| Layer | Choice |
|---|---|
| Language | Python 3.12 |
| Web framework | FastAPI, Uvicorn |
| Stripe SDK | stripe-python 17.1.0 |
| Front end (where a template has one) | React + TypeScript (Vite), built by `make build` |
| Tests / lint | pytest, ruff; Vitest, ESLint for front ends |
| CI | GitHub Actions (one matrix job per template) |

## Architecture

```mermaid
flowchart LR
    Push["push / PR"] --> D["discover job<br/>make check-catalog<br/>list templates/*"]
    D --> M{{"matrix"}}
    M --> T1["templates/checkout-one-time-payment<br/>install · lint · test"]
    M --> T2["templates/&lt;next&gt;<br/>install · lint · test"]
    M --> SC["scaffold<br/>install · lint · test"]
```

Each template has its own dependencies and runs in its own CI job, so templates never share an
environment and one template's upgrade can't break another.

## Quick Start

```bash
git clone https://github.com/LuisEduardoGE/stripe-templates.git
cd stripe-templates/templates/checkout-one-time-payment
cp .env.example .env    # add your test-mode keys
make install
make run
```

## Adding a template

```bash
make new NAME=subscriptions-with-trial   # copies scaffold/ to templates/subscriptions-with-trial
```

Then write the code and tests, fill in the template's README, and add a row to the
[Templates](#templates) table (CI fails until you do). Templates in other languages are welcome: give the
folder a `Makefile` with `install`, `lint` and `test` targets and extend the CI setup step.

## Testing

```bash
make install   # every template
make lint
make test
make -C templates/checkout-one-time-payment test   # a single template
```

## Project Structure

```
templates/<name>/          One self-contained template (app, tests, Makefile, README)
scaffold/                  Starting point copied by `make new`; tested in CI too
Makefile                   list, new, install, lint, test, check-catalog
.github/workflows/ci.yml   Discovers templates and tests each in its own job
```

## Author

**Luis Eduardo G. Espindola** · [GitHub](https://github.com/LuisEduardoGE) · [LinkedIn](https://www.linkedin.com/in/luisgespindola/)

## License

[MIT](LICENSE) © Luis Eduardo G. Espindola
