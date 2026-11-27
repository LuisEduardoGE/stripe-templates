# Connect API Onboarding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `templates/connect-api-onboarding`: a FastAPI marketplace where individual EU sellers onboard to Stripe Connect entirely on platform pages (Accounts v2), buyers pay with a platform fee, and sellers see requirements, balance and transfers.

**Architecture:** Server-rendered FastAPI + Jinja2. A thin `ConnectService` wraps every Stripe call and is the only module that knows Stripe shapes; routes talk to it and to a tiny SQLite `SellerStore`. Requirement strings from Stripe are mapped to platform pages by a pure function; unknown ones trigger a v2 account-link fallback.

**Tech Stack:** Python 3.12, FastAPI 0.165.0, Jinja2, Starlette `SessionMiddleware` (itsdangerous), python-multipart, stripe-python 17.1.0, SQLite (stdlib), pytest, ruff.

**Spec:** `docs/superpowers/specs/2026-11-27-connect-api-onboarding-design.md`

## Global Constraints

- Template folder `templates/connect-api-onboarding`, created with `make new NAME=connect-api-onboarding`; same Makefile targets (`install`, `run`, `test`, `lint`, `clean`) plus `e2e`.
- Pins: `fastapi==0.165.0`, `stripe==17.1.0`, `uvicorn==0.54.0`, `httpx2==2.16.2`, `pytest==9.2.0`, `ruff==0.17.6`; pin jinja2 / itsdangerous / python-multipart to the exact versions pip resolves at install.
- Accounts v2 on the SDK default API version (`2026-11-18.endive`); no preview headers.
- Account create params: `dashboard: "none"`, `identity: {country: "be", entity_type: "individual"}`, `configuration.recipient.capabilities.stripe_balance.stripe_transfers.requested: True`, `defaults: {currency: "eur", responsibilities: {fees_collector: "application", losses_collector: "application"}}`.
- IBAN goes through v1 `client.v1.accounts.external_accounts.create(account_id, params={"external_account": {"object": "bank_account", "country": <from IBAN>, "currency": "eur", "account_number": iban, "account_holder_name": holder}})`.
- PaymentIntent: `transfer_data.destination`, `application_fee_amount`, `automatic_payment_methods: {"enabled": True}`; never `payment_method_types`.
- Persist only seller id, email, display name, Stripe account id, created_at. Never log or store name/DOB/address/IBAN/documents.
- `PLATFORM_FEE_PERCENT` default 10; fee = `(amount_cents * percent + 50) // 100` (round half up).
- Terms page links: Stripe Services Agreement `https://stripe.com/legal/ssa` and Connected Account Agreement `https://stripe.com/connect-account/legal/full`.
- Optional `STRIPE_CA_BUNDLE` → `stripe.ca_bundle_path` (TLS-intercepting networks).
- Tests use fakes returning real `StripeObject`s (`construct_from`), never plain dicts.

## Review Focus

- A Stripe error on an onboarding step (e.g. `Invalid URL` for an `example.com` website) → form re-rendered with Stripe's message and HTTP 400, never a 500. Test in Task 4.
- IBAN typed with spaces/lowercase (`be62 5100 0754 7061`) → accepted and normalized; bad checksum → field error. Test in Task 1.
- Requirement entries that carry `errors` (Stripe rejected a value) → dashboard shows the reason next to the step. Test in Task 2 + Task 4.
- Onboarding/dashboard page without a seller session → redirect to `/sellers/new`. Test in Task 4.
- Buying from a seller whose transfers capability isn't `active` → 409, no PaymentIntent created. Test in Task 5.

---

### Task 1: Scaffold, config, store, validation

**Files:**
- Create (via `make new`): `templates/connect-api-onboarding/` ; then `app/config.py`, `app/store.py`, `app/validation.py`
- Test: `tests/test_store.py`, `tests/test_validation.py`, `tests/test_config.py`

**Interfaces:**
- Produces:
  - `Settings(stripe_secret_key: str, stripe_publishable_key: str, database_path: str = "connect.db", base_url: str = "http://localhost:8000", platform_fee_percent: int = 10, session_secret: str = ..., ca_bundle: str | None = None)` + `Settings.from_env()` (requires `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `SESSION_SECRET`).
  - `@dataclass Seller(id: int, email: str, display_name: str, stripe_account_id: str, created_at: str)`; `SellerStore(path)` with `create(email, display_name, stripe_account_id) -> Seller`, `get(seller_id: int) -> Seller | None`, `list() -> list[Seller]`.
  - `normalize_iban(raw: str) -> str` (raises `ValueError`), `iban_country(iban: str) -> str`, `@dataclass IndividualDetails(given_name, surname, dob: date, line1, city, postal_code, country, business_url)` + `parse_details(form: Mapping[str, str], today: date) -> IndividualDetails` (raises `ValidationError(errors: dict[str, str])`), `platform_fee_cents(amount_cents: int, percent: int) -> int`.

- [ ] **Step 1:** `make new NAME=connect-api-onboarding`, add README row, add deps to `requirements.txt`, `make -C templates/connect-api-onboarding install test` → scaffold test passes.
- [ ] **Step 2: Write failing tests**
  - `normalize_iban("be62 5100 0754 7061") == "BE62510007547061"`; `iban_country(...) == "BE"`; `normalize_iban("BE00510007547061")` raises `ValueError` (mod-97).
  - `parse_details` errors: missing `given_name` → `{"given_name": ...}`; dob in future or age < 18 → `"dob"`; `business_url` without `https://` → `"business_url"`.
  - `platform_fee_cents(2500, 10) == 250`, `(999, 10) == 100`, `(1, 10) == 0`, `(5, 10) == 1`.
  - `SellerStore`: create → get round-trips; table has exactly columns `id, email, display_name, stripe_account_id, created_at`.
  - `Settings.from_env` raises `RuntimeError` when `STRIPE_SECRET_KEY` missing.
- [ ] **Step 3:** Run `make -C templates/connect-api-onboarding test` → FAIL (missing modules).
- [ ] **Step 4:** Implement the three modules (sqlite3 stdlib, `CREATE TABLE IF NOT EXISTS`).
- [ ] **Step 5:** `make -C templates/connect-api-onboarding test lint` → PASS. Commit `feat(connect): scaffold template with config, seller store and validation`.

### Task 2: Requirement → step mapping

**Files:** Create `app/requirements.py`; Test `tests/test_requirements.py`

**Interfaces:**
- Produces: `Step = Literal["details", "bank", "terms", "document"]`; `@dataclass Requirement(field: str, status: str, error: str | None)`; `@dataclass Plan(steps: list[Step], unknown: list[Requirement], errors: dict[Step, list[str]])`; `plan_steps(reqs: list[Requirement]) -> Plan` (steps de-duplicated, in order details, bank, terms, document).

- [ ] **Step 1: Failing tests**
  - `identity.individual.given_name` and `defaults.profile.business_url` → `details`; `external_account` → `bank`; `identity.attestations.terms_of_service.account.ip` → `terms`; `identity.individual.documents.primary_verification` → `document`.
  - `["external_account", "identity.individual.surname"]` → `steps == ["details", "bank"]`.
  - `risk.review` (anything unmapped) → in `unknown`, not in `steps`.
  - Requirement with `error="The date of birth does not match"` on a details field → `errors["details"] == [that message]`.
  - `[]` → empty plan.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement prefix table. **Step 4:** Run → PASS. Commit `feat(connect): map Stripe requirements to onboarding pages`.

### Task 3: `ConnectService` + fakes

**Files:** Create `app/connect.py`, `tests/fakes.py`; Test `tests/test_connect.py`

**Interfaces:**
- Consumes: `IndividualDetails`, `Requirement`, `iban_country`, `platform_fee_cents`.
- Produces `ConnectService(client, fee_percent: int)`:
  - `create_account(email: str, display_name: str) -> str`
  - `update_details(account_id: str, d: IndividualDetails) -> None`
  - `add_bank_account(account_id: str, iban: str, holder: str) -> str` (returns last4)
  - `accept_terms(account_id: str, ip: str, user_agent: str, now: datetime) -> None` (date as `YYYY-MM-DDTHH:MM:SSZ`)
  - `upload_document(account_id: str, front: tuple[str, bytes], back: tuple[str, bytes] | None) -> None` (Files API `purpose="identity_document"`, then `identity.individual.documents.primary_verification = {"type": "front_back", "front_back": {...}}`)
  - `status(account_id: str) -> AccountStatus(requirements: list[Requirement], transfers: str)` (retrieve with `include=["requirements", "configuration.recipient"]`; `field` = entry `description`, `status` = `minimum_deadline.status`, `error` = first error's `description`/`code`)
  - `remediation_link(account_id: str, refresh_url: str, return_url: str) -> str` (v2 account link `use_case.type="account_update"`)
  - `balance(account_id: str) -> Balance(pending_cents: int, available_cents: int, transfers: list[tuple[str, int, int]])` (v1 balance with `options={"stripe_account": id}`; `transfers.list(destination=id, limit=5)` → `(id, amount, created)`; EUR only)
  - `create_payment(account_id: str, amount_cents: int, idempotency_key: str) -> str` (returns `client_secret`)
- `tests/fakes.py`: `FakeStripe` recording every call `(path, params, options)` and returning `StripeObject.construct_from(...)`; configurable `account_state` (requirements entries, transfers status) and `raise_on: dict[str, StripeError]`.

- [ ] **Step 1: Failing tests** — one per method asserting the exact params from Global Constraints (create params; ToS `date` ends with `Z` and carries ip + user_agent; bank call goes to v1 external accounts with `country == "BE"`; `create_payment(acct, 2500, "k1")` sends `application_fee_amount == 250`, `transfer_data.destination == acct`, `automatic_payment_methods.enabled is True`, idempotency key `k1`, no `payment_method_types`); `status` maps an entry with errors; `balance` sums EUR pending/available.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement (all SDK objects converted with `.to_dict()` at this boundary). **Step 4:** Run → PASS. Commit `feat(connect): Stripe service layer for v2 accounts, payouts and payments`.

### Task 4: Seller pages

**Files:** Modify `app/main.py`; Create `app/templates/{base,new_seller,details,bank,terms,document,dashboard}.html`, `app/static/style.css`; Test `tests/test_seller_pages.py`

**Interfaces:**
- Consumes: Tasks 1–3. `create_app(settings: Settings | None = None, stripe_client: Any = None) -> FastAPI`; session key `seller_id`.
- Routes: `GET/POST /sellers/new`, `GET/POST /onboarding/details`, `GET/POST /onboarding/bank`, `GET/POST /onboarding/terms`, `GET/POST /onboarding/document`, `GET /dashboard`, `POST /dashboard/verify-with-stripe` (303 to account link), `GET /health`. Every POST success → 303 to `/dashboard`, which renders the next step from `plan_steps`.

- [ ] **Step 1: Failing tests**
  - `POST /sellers/new` → one account create + seller row + 303 `/dashboard`.
  - Dashboard with requirements for details+bank lists both as links, in that order; with none and transfers `active` → "Ready to sell" + shop link; with an unknown requirement → "Verify with Stripe" button; `POST /dashboard/verify-with-stripe` → 303 to fake link URL.
  - Details POST with valid form → update call with given_name etc.; Stripe `InvalidRequestError("Invalid URL")` → 400 with "Invalid URL" in body.
  - Terms POST without checkbox → 400, no Stripe call; with checkbox → ToS uses request client IP and `User-Agent` header; terms page contains both agreement URLs.
  - Bank POST `be62 5100 0754 7061` → v1 call with normalized IBAN; bad IBAN → 400 field error.
  - Document POST uploads file then updates documents.
  - `/onboarding/details` without session → 303 `/sellers/new`.
  - PII guard: after the full POST sequence, SQLite dump contains none of `Rosen`, `1901`, `BE62510007547061`, `address_full_match`; `caplog` text contains none of them.
  - Requirement error "does not match" shows on dashboard next to Details.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement routes + plain accessible templates (labels, `autocomplete` attributes, one CSS file). **Step 4:** Run → PASS. Commit `feat(connect): platform-hosted seller onboarding pages`.

### Task 5: Buyer shop + payment

**Files:** Modify `app/main.py`; Create `app/templates/{shop,pay}.html`; Test `tests/test_shop.py`

**Interfaces:**
- Routes: `GET /` (list sellers with transfers active), `GET /shop/{seller_id}` (demo product "Handmade mug", 2500 cents EUR), `POST /shop/{seller_id}/pay` → JSON `{client_secret, publishable_key}` (header `Idempotency-Key` forwarded), `GET /shop/{seller_id}/done` (reads `payment_intent` query → status via `v1.payment_intents.retrieve`).
- `pay.html` mounts Stripe.js Payment Element from `https://js.stripe.com/v3/` with the publishable key.

- [ ] **Step 1: Failing tests** — pay for active seller → 200 with client_secret and fee 250 sent; seller with transfers `pending` → 409 and no PaymentIntent call; unknown seller → 404; `/` lists only active sellers; done page shows "Payment received" for `succeeded`, "processing" otherwise.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS. Commit `feat(connect): buyer checkout with destination charge and platform fee`.

### Task 6: Sandbox E2E, docs, CI

**Files:** Create `scripts/e2e_sandbox.py`, template `README.md`, `.env.example`; Modify template `Makefile` (`e2e` target), root `README.md` (row), `docs/ai-context/{01,02,04,05}.md`, `docs/superpowers/specs/...` status → approved.

- [ ] **Step 1:** `e2e_sandbox.py` drives the real app via `TestClient(create_app())` (reads `.env` from template folder or repo root; honours `STRIPE_CA_BUNDLE`): sellers/new → details (Jenny Rosen, 1901-01-01, `address_full_match`, Brussels 1000, `https://github.com/LuisEduardoGE/stripe-templates`) → bank `BE62510007547061` → terms → poll dashboard ≤ 30 s for "Ready to sell" → confirm a PaymentIntent server-side with `pm_card_visa` for 2500 → wait, assert seller pending balance 2250 → close the account in `finally`. Exit code non-zero on any failure.
- [ ] **Step 2:** Run `make -C templates/connect-api-onboarding e2e` against the sandbox → prints each step and `E2E OK`.
- [ ] **Step 3:** README (standard skeleton + Mermaid sequence + test values table + "Lessons from production": example.com URL rejected, v2 has no EU bank vault, `payment_method_types` removed, transfers activation delay, liability/6-month review, France needs account tokens); `make check-catalog`, root `make lint test` → PASS.
- [ ] **Step 4:** Update ai-context docs, commit `docs(connect): README, sandbox e2e and knowledge base`, push, confirm CI green (`gh run watch`).
