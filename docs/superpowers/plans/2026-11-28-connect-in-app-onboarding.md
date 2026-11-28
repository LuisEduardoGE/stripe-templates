# Connect in-app onboarding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A copy-ready template where a Stripe Connect seller onboards and manages everything inside a React app (details, documents, IBAN, payout debit card, billing card), backed by a FastAPI JSON API on Accounts v2. Nothing ever redirects to Stripe.

**Architecture:** `templates/connect-in-app-onboarding/` holds a FastAPI back end (`app/`) with one Stripe service layer and a **field registry**: Stripe requirement field → label, input kind, validation, v2 param path. A Vite + React + TS front end lives in `frontend/`, and every seller screen sits in one liftable folder, `frontend/src/features/payouts/`. In dev, Vite proxies `/api` to uvicorn; `make serve` lets FastAPI serve the built front end on one origin.

**Tech Stack:** Python 3.12, FastAPI 0.165.0, stripe 17.1.0, SQLite, pytest, ruff. Node 24 LTS, Vite 8, React 19, TypeScript 6.0.3, Tailwind 4, shadcn/ui-style components on radix-ui, Vitest 5 + Testing Library, `@stripe/stripe-js` 10 + `@stripe/react-stripe-js` 7.

**Spec:** `docs/superpowers/specs/2026-11-28-connect-in-app-onboarding-design.md`

## Global Constraints

- Never call `v2.core.account_links` or any Stripe-hosted page. Grep check in Task 9: no `account_links` under the template.
- Card numbers never reach the server:
  - `/api/payout-methods/card` accepts only `token` values matching `^tok_[A-Za-z0-9_]+$`; anything else gets 400.
  - Billing cards go through a SetupIntent `client_secret` only.
- Accounts v2 create params, verbatim:
  - `dashboard: "none"`
  - `identity: {country: "be", entity_type: "individual"}`
  - `configuration.recipient.capabilities.stripe_balance.stripe_transfers.requested: true`
  - `configuration.customer: {}`
  - `defaults: {currency: "eur", responsibilities: {fees_collector: "application", losses_collector: "application"}}`
  - `contact_email`, `display_name`
- Country is one constant, `COUNTRY = "be"`; the currency is `"eur"`.
- IBANs and debit cards use v1 `accounts.external_accounts.*`. A new IBAN is created with `default_for_currency: True`; a new card is not.
- Requirement semantics:
  - only `minimum_deadline.status` in `{"currently_due", "past_due"}` blocks;
  - `eventually_due` means "later";
  - `awaiting_action_from == "stripe"` means "review";
  - `ready` = no blocking user entries and transfers status `"active"`.
- Step order: `terms`, `details`, `bank`, `documents`, `extra` (DEC-003).
- Safety, copied behaviour from `connect-api-onboarding`:
  - same-origin guard on non-GET requests (403);
  - `SESSION_SECRET` of 32+ characters and not `replace_me`;
  - uploads: PNG/JPEG only, type checked before reading, `read(MAX+1)`, `MAX_UPLOAD_BYTES = 10 * 1024 * 1024`;
  - error mapping: `InvalidRequestError` → 400; `APIConnectionError`/`APIError`/`RateLimitError` → 502; other `StripeError` → 500, logged with class, code and request ID only.
- SQLite columns are exactly `id, email, display_name, stripe_account_id, created_at`. No personal data is stored or logged.
- Test-mode-only endpoints (`/api/test-payment`, `/api/billing/test-charge`) return 404 unless the secret key starts with `sk_test_`.
- Product and fee: €25.00 = `2500` cents; fee = `platform_fee_cents(2500, PLATFORM_FEE_PERCENT)` (half-up). The test billing charge is `990` cents.
- Pin exact versions: `requirements*.txt` pins and `frontend/package-lock.json` committed. Locally, `npm` runs with `NODE_OPTIONS=--use-system-ca` (TLS interception).
- Self-contained (DEC-001): copy code from `templates/connect-api-onboarding`, never import from it.
- Commits never mention Claude, Anthropic or AI assistance.

## Review Focus

1. A Stripe 400 on one registry field (e.g. an invalid phone) → `{errors: {<field>: <Stripe message>}}`. The front end shows it under that input and keeps the other values typed.
2. Removing the default payout method or the default billing card → 409 with a message; nothing is removed on Stripe.
3. An instant payout when the platform or card isn't eligible → Stripe's message is shown in the dialog as a 400, with no crash and no automatic retry.
4. A session cookie lost mid-flow (401 from any call) → the front end routes to `/signup` and doesn't loop on the request.
5. Stripe asks again for a field whose step was done (e.g. `external_account` with an error) → that step goes back to `problem`, showing Stripe's reason, and its form opens pre-pointed at the right fields.

---

## File Structure

```
templates/connect-in-app-onboarding/
  Makefile  README.md  pyproject.toml  requirements.txt  requirements-dev.txt  .env.example
  app/config.py        Settings (+ test_mode)                       [copied + extended]
  app/store.py         SellerStore                                    [copied]
  app/validation.py    normalize_iban, iban_country, platform_fee_cents [copied subset]
  app/registry.py      FieldSpec, REGISTRY, DOCUMENTS, step_for, plan, build_update
  app/stripe_service.py ConnectService: every Stripe call
  app/api.py           create_app(): routes, session, guard, error mapping, static serving
  scripts/dev.py       runs uvicorn + vite together for `make run`
  scripts/e2e_sandbox.py
  tests/fakes.py  tests/conftest.py  tests/test_*.py
  frontend/package.json  package-lock.json  vite.config.ts  tsconfig*.json  eslint.config.js  index.html
  frontend/src/main.tsx  App.tsx  index.css
  frontend/src/shell/AppShell.tsx  Sidebar.tsx
  frontend/src/components/ui/*      button, card, input, label, badge, sheet, dialog, select, alert
  frontend/src/features/payouts/    api.ts  types.ts  useMe.ts  StripeProvider.tsx
                                    Checklist.tsx  TermsStep.tsx  FieldsForm.tsx  BankStep.tsx  DocumentsStep.tsx
                                    PayoutsPage.tsx  PayoutMethods.tsx  InstantPayoutDialog.tsx
                                    BillingCards.tsx  ProfilePage.tsx  HomeSummary.tsx  SignupPage.tsx  index.ts
  frontend/src/**/*.test.tsx
```

---

### Task 1: Back-end foundation (config, store, guard, errors, sign-up)

**Files:**
- Create: `templates/connect-in-app-onboarding/{Makefile,pyproject.toml,requirements.txt,requirements-dev.txt,.env.example}`. Copy them from `connect-api-onboarding`, replace the name, and drop `jinja2`.
- Create: `app/__init__.py`, `app/config.py`, `app/store.py`, `app/validation.py` (only `normalize_iban`, `iban_country`, `platform_fee_cents`, `ValidationError`), `app/stripe_service.py`, `app/api.py`.
- Test: `tests/__init__.py`, `tests/fakes.py`, `tests/conftest.py`, `tests/test_config.py`, `tests/test_store.py`, `tests/test_validation.py`, `tests/test_api_basics.py`, `tests/test_make_run.py`.

**Interfaces:**
- Produces:
  - `Settings` fields: the copied ones plus `@property test_mode -> bool`. `Settings.from_env()` keeps every check from the copy.
  - `build_client(secret_key: str, ca_bundle: str | None) -> StripeClient`.
  - `ConnectService(client, fee_percent: int)` with `create_account(email: str, display_name: str) -> str`. Later tasks add methods.
  - `create_app(settings: Settings | None = None, stripe_client: Any = None) -> FastAPI`, plus these helpers inside `api.py`:
    - `call_stripe(fn) -> Any`. It raises `StripeProblem(message, status_code, field: str | None = None)`.
    - `require_seller(request) -> Seller`, a FastAPI dependency that raises HTTP 401 `{"error": "Not signed in"}`.
- `FakeStripe` (in `tests/fakes.py`) is copied, and Tasks 2–5 extend it. It supports:
  - `raise_on[path]` and `raise_on[f"{path}:{id}"]`;
  - `due(*fields, error=None, deadline="currently_due", awaiting="user")`;
  - `transfers_status` and `transfers_status_for`;
  - `last(path)` and `count(path)`.
- Fixtures in `tests/conftest.py`:
  - `settings`: `base_url="https://platform.example"`, `publishable_key="pk_test_fake"`, `secret_key="sk_test_fake"`;
  - `client`: `TestClient(app, base_url="https://testserver", client=("203.0.113.10", 50000))`;
  - `seller`: an already signed-up client.

- [ ] **Step 1: Copy the pure modules and their tests** from `templates/connect-api-onboarding`: `config.py`, `store.py`, the subset of `validation.py`, `fakes.py` and `test_make_run.py`. Also copy their test files, minus any `parse_details` tests.
  - Add a test to `tests/test_config.py`:

```python
def test_test_mode_follows_secret_key_prefix():
    assert Settings("sk_test_x", "pk_test_x", "s" * 32).test_mode is True
    assert Settings("sk_live_x", "pk_live_x", "s" * 32).test_mode is False
```

- [ ] **Step 2: Write `tests/test_api_basics.py`**

```python
def test_health(client): assert client.get("/health").json() == {"status": "ok"}

def test_signup_creates_recipient_and_customer_account(client, fake):
    r = client.post("/api/sellers", json={"email": "a@example.com", "display_name": "A shop"})
    assert r.status_code == 201 and r.json()["seller"]["display_name"] == "A shop"
    params, _ = fake.last("v2.accounts.create")
    assert params["dashboard"] == "none" and params["identity"] == {"country": "be", "entity_type": "individual"}
    assert params["configuration"]["customer"] == {}
    assert params["configuration"]["recipient"]["capabilities"]["stripe_balance"]["stripe_transfers"] == {"requested": True}
    assert params["defaults"]["responsibilities"] == {"fees_collector": "application", "losses_collector": "application"}
    assert "set-cookie" in r.headers

def test_signup_validates(client): # 400 {errors: {email:..., display_name:...}} for "" / "not-an-email"
def test_api_without_session_is_401(client):           # GET /api/me -> 401 {"error": "Not signed in"}
def test_cross_site_post_is_403(client, fake):         # Origin https://evil.example -> 403, no accounts.create
def test_outage_is_502_json(client, fake):             # raise_on v2.accounts.create = APIConnectionError -> 502 {"error": OUTAGE}
def test_misconfigured_key_is_logged_500(client, fake, caplog):  # AuthenticationError(headers={"request-id": "req_x"}) -> 500, "req_x" in log, email not in log
```

- [ ] **Step 3: Run the tests and confirm they fail.** Run `cd templates/connect-in-app-onboarding && python -m pytest -q`. Expected: `test_api_basics` fails on import, because `app.api` doesn't exist yet. The copied tests pass.
- [ ] **Step 4: Implement `app/stripe_service.py` (`build_client`, `create_account`) and `app/api.py`.**
  - `api.py` holds the same-origin middleware (`origin_of` copied), `SessionMiddleware` (`same_site="lax"`, `https_only` when `base_url` is https), `call_stripe`, `require_seller`, and the routes `/health` and `POST /api/sellers`.
  - JSON error body: `{"error": message}`, or `{"errors": {field: message}}` when the error is tied to a field.
- [ ] **Step 5: Run the tests and confirm they pass.** Run `python -m pytest -q && python -m ruff check . && python -m ruff format --check .`. Expected: all pass.
- [ ] **Step 6: Commit** with message `feat(connect-in-app): API foundation with sign-up, guard and error mapping`.

### Task 2: Field registry, `/api/me`, terms and fields endpoints

**Files:**
- Create: `app/registry.py`.
- Modify: `app/stripe_service.py`, `app/api.py`, `tests/fakes.py`.
- Test: `tests/test_registry.py`, `tests/test_onboarding_api.py`.

**Interfaces:**
- Consumes: Task 1's `ConnectService`, `call_stripe`, `require_seller` and `FakeStripe`.
- Produces in `app/registry.py`:
  - `Step = Literal["terms", "details", "bank", "documents", "extra"]` and `STEP_ORDER`.
  - `Kind = Literal["text", "url", "date", "country", "country_multi", "select", "phone", "id_number", "email"]`.
  - `@dataclass(frozen=True) FieldSpec(field: str, label: str, kind: Kind, step: Step, param: tuple[str, ...], options: tuple[tuple[str, str], ...] = (), parse: Callable[[str], Any] | None = None)`. `parse` raises `ValueError(message)`.
  - `REGISTRY: dict[str, FieldSpec]`, keyed by requirement field name.
  - `DOCUMENTS: dict[str, Literal["front_back", "files"]]`, mapping each Stripe document key to its upload shape.
  - `step_for(field) -> Step | None`. It walks the dotted field name up to the nearest registry key; special keys are `external_account` → bank, `identity.attestations.terms_of_service.account` → terms, and `identity.individual.documents.<key>` → documents.
  - `@dataclass Plan(steps: list[StepState], fields: list[FieldSpec], later: list[FieldSpec], documents: list[str], unknown: list[str], reviewing: bool)`.
  - `StepState(id: Step, state: Literal["done", "todo", "review", "later", "problem"], errors: list[str])`.
  - `plan(reqs: list[Requirement]) -> Plan`.
  - `build_update(values: dict[str, str]) -> tuple[dict, dict[str, str]]`: returns `(v2 update params, field errors)`.
  - `Requirement(field: str, status: str, error: str | None = None, awaiting: str = "user")`.
- Produces on `ConnectService`:
  - `status(account_id) -> AccountStatus(requirements: list[Requirement], transfers: str)`, copied, including the `awaiting_action_from` parsing.
  - `update_fields(account_id, params: dict) -> None`.
  - `accept_terms(account_id, ip: str, user_agent: str, when: datetime) -> None`.
- `GET /api/me` returns this JSON:
  - `{seller: {id, email, display_name}, steps: [{id, state, errors}], fields: [FieldJSON], later: [FieldJSON], documents: [str], unknown: [str], ready: bool, transfers: str, test_mode: bool, publishable_key: str}`;
  - `FieldJSON = {field, label, kind, step, options: [[value, label]], error: str | null}`.

Registry contents:

| field | label | kind | step | param |
|---|---|---|---|---|
| `identity.individual.given_name` | First name | text | details | `identity.individual.given_name` |
| `identity.individual.surname` | Last name | text | details | `…surname` |
| `identity.individual.date_of_birth` | Date of birth | date | details | `…date_of_birth` → `{day, month, year}`, 18+ |
| `identity.individual.address.line1` · `.city` · `.postal_code` | Street · City · Postal code | text | details | `…address.<x>` |
| `defaults.profile.business_url` | Website | url | details | `defaults.profile.business_url` (https only) |
| `identity.individual.address.line2` · `.state` | Address line 2 · Province | text | extra | `…address.<x>` |
| `identity.individual.phone` | Phone | phone | extra | `…phone` (E.164 `^\+[1-9]\d{6,14}$`) |
| `identity.individual.email` | Email | email | extra | `…email` |
| `identity.individual.nationalities` | Nationality | country_multi | extra | `…nationalities` (list of ISO-2, lower → upper as SDK expects) |
| `identity.individual.political_exposure` | Politically exposed person? | select (`none` No, `existing` Yes) | extra | `…political_exposure` |
| `identity.individual.legal_gender` | Legal gender | select (`female`, `male`) | extra | `…legal_gender` |
| `identity.individual.id_numbers` | National register number | id_number | extra | `…id_numbers` → `[{type: "be_nrn", value}]` (11 digits after stripping `.`, `-` and spaces) |

`address.country` is sent as `"BE"` with every address update and is never asked. `DOCUMENTS`: read each shape from the SDK `AccountUpdateParamsIdentityIndividualDocuments*` TypedDicts; `primary_verification` is `front_back`.

- [ ] **Step 1: Write `tests/test_registry.py`**

```python
def test_every_registry_param_path_exists_in_the_sdk():
    # walk stripe.params.v2.core.AccountUpdateParams with typing.get_type_hints; every spec.param must resolve
def test_step_for_walks_up_to_registry_key():   # "identity.individual.date_of_birth.day" -> "details"; ".address.state" -> "extra"
def test_unknown_fields_have_no_step():         # "identity.individual.relationship.title", "risk.review" -> None
def test_plan_orders_steps_and_marks_states():   # terms todo, details problem (error), bank done, extra todo; documents omitted when not requested
def test_plan_review_and_later():                # awaiting="stripe" -> state "review", not in fields; eventually_due -> later, not blocking
def test_plan_unknown_blocking_field_listed():   # "identity.individual.relationship.title" currently_due -> unknown == [that field]
def test_build_update_nests_params_and_country():  # line1+city -> {"identity":{"individual":{"address":{"line1":..,"city":..,"country":"BE"}}}}
def test_build_update_collects_field_errors():   # phone "123" -> errors["identity.individual.phone"]; dob under 18 -> error; url http -> error
def test_id_number_is_be_nrn():                  # "85.07.30-033.28" -> [{"type":"be_nrn","value":"85073003328"}]
```

- [ ] **Step 2: Write `tests/test_onboarding_api.py`**

```python
def test_me_lists_steps_fields_and_flags(seller, fake):   # due details+terms -> steps/fields; test_mode True; publishable_key "pk_test_fake"; ready False
def test_me_ready_when_active_and_nothing_blocking(seller, fake)  # transfers active + eventually_due only -> ready True, later non-empty
def test_terms_records_ip_and_user_agent(seller, fake)     # POST {"accept": true} UA "pytest-ua" -> ip "203.0.113.10", user_agent, date
def test_terms_requires_accept_true(seller, fake)          # {"accept": false} -> 400, no update call
def test_fields_sends_nested_update(seller, fake)          # POST {"identity.individual.given_name": "Jenny", ...} -> 204, v2.accounts.update params nested
def test_fields_rejects_unknown_keys(seller, fake)         # {"identity.individual.relationship.title": "x"} -> 400 errors[that key]
def test_fields_maps_stripe_400_to_the_field(seller, fake) # Review Focus 1: InvalidRequestError(param="identity.individual.phone") -> 400 errors["identity.individual.phone"] == Stripe msg
def test_step_reopens_when_stripe_asks_again(seller, fake) # Review Focus 5: external_account due with error -> bank state "problem", errors [msg]
def test_no_account_links_anywhere(seller, fake)           # after /api/me with unknown fields: fake.count("v2.account_links.create") == 0
```

- [ ] **Step 3: Run the tests and confirm they fail.** Run `python -m pytest -q tests/test_registry.py tests/test_onboarding_api.py`. Expected: they fail because `app.registry` and the routes don't exist yet.
- [ ] **Step 4: Implement `registry.py`, the service methods, and the routes** `GET /api/me`, `POST /api/onboarding/terms` and `POST /api/onboarding/fields` (204 on success).
  - Map a Stripe 400 to a field by matching `exc.param`, dotted or bracketed, against the registry params.
- [ ] **Step 5: Run the full suite and lint, and confirm they pass.** Expected: all pass.
- [ ] **Step 6: Commit** with message `feat(connect-in-app): field registry and requirement-driven onboarding API`.

### Task 3: Bank and document uploads

**Files:**
- Modify: `app/stripe_service.py`, `app/api.py`, `tests/fakes.py`.
- Test: `tests/test_bank_documents_api.py`.

**Interfaces:**
- Consumes: `REGISTRY`, `DOCUMENTS`, `call_stripe`, `require_seller`, and `normalize_iban`/`iban_country`.
- Produces on `ConnectService`:
  - `add_bank_account(account_id, iban, holder) -> str`, which returns the last 4 digits. It passes `default_for_currency: True`.
  - `upload_document(account_id, key: str, front: tuple[str, bytes], back: tuple[str, bytes] | None) -> None`, which uses Files API `purpose="identity_document"` with `stripe_account`.

- [ ] **Step 1: Write the tests**

```python
def test_bank_normalizes_iban_and_sets_default(seller, fake)  # "be62 5100 0754 7061" -> account_number "BE62510007547061", default_for_currency True, 201 {"last4":"7061"}
def test_bank_bad_checksum_is_field_error(seller, fake)       # 400 errors["iban"] contains "check digits", no Stripe call
def test_document_front_back_upload(seller, fake)             # multipart document=primary_verification front/back png -> 2 files.create with stripe_account, update documents.primary_verification front_back
def test_document_files_shape_for_passport(seller, fake)      # document=passport front only -> {"type":"files","files":[id]}
def test_document_rejects_unknown_key(seller, fake)           # document=selfie -> 400, no files.create
def test_document_rejects_type_and_size(seller, fake)         # text/plain -> 400 "PNG or JPEG"; 10 MB + 1 -> 400 "10 MB"; no files.create
def test_document_requires_back_for_front_back(seller, fake)  # primary_verification without back -> 400 errors["back"]
```

- [ ] **Step 2: Run the tests and confirm they fail.** Expected: 404s on the missing routes.
- [ ] **Step 3: Implement `POST /api/onboarding/bank` and `POST /api/onboarding/documents`.** The upload check is copied from the sibling: content type first, then `await f.read(MAX_UPLOAD_BYTES + 1)`.
- [ ] **Step 4: Run the full suite and lint, and confirm they pass.**
- [ ] **Step 5: Commit** with message `feat(connect-in-app): IBAN and identity document uploads`.

### Task 4: Payouts API (balance, methods, debit card, instant payout, test payment)

**Files:**
- Modify: `app/stripe_service.py`, `app/api.py`, `tests/fakes.py`.
- Test: `tests/test_payouts_api.py`.

**Interfaces:**
- Produces on `ConnectService`:
  - `payouts_overview(account_id) -> dict`, returning `{available, pending, instant_available, transfers: [{id, amount, created}], payouts: [{id, amount, status, arrival_date, method, destination_last4}], methods: [{id, kind: "bank"|"card", last4, brand, default, instant}]}`. Amounts are EUR cents. It calls v1 `balance.retrieve`, `transfers.list(destination, limit=5)`, `payouts.list(limit=10)` and `external_accounts.list(limit=20)`, all with `stripe_account` where applicable.
  - `add_payout_card(account_id, token) -> dict`, the method dict for the new card.
  - `set_default_payout_method(account_id, method_id) -> None`.
  - `remove_payout_method(account_id, method_id) -> None`.
  - `instant_payout(account_id, destination, amount_cents, idempotency_key) -> dict`.
  - `create_test_payment(account_id, idempotency_key) -> dict`, returning `{payment_intent, amount: 2500, fee, net}`. It creates and confirms with `pm_card_visa`, `transfer_data.destination`, `application_fee_amount` and `automatic_payment_methods: {enabled: true, allow_redirects: "never"}`.
- Routes:
  - `GET /api/payouts`, which returns 409 `{"error": ...}` when transfers isn't active;
  - `POST /api/payout-methods/card`;
  - `POST /api/payout-methods/{id}/default`;
  - `DELETE /api/payout-methods/{id}`;
  - `POST /api/payouts/instant`;
  - `POST /api/test-payment`.

- [ ] **Step 1: Write the tests**

```python
def test_overview_shapes_balance_and_methods(seller, fake)       # active; fake balance/transfers/payouts/external accounts -> exact JSON
def test_overview_409_until_active(seller, fake)
def test_add_card_accepts_token_only(seller, fake)               # {"token":"tok_visa_debit_be_transferSuccess"} -> 201; {"token":"4242424242424242"} -> 400, no Stripe call
def test_add_card_is_not_default(seller, fake)                   # external_accounts.create params has no default_for_currency
def test_set_default(seller, fake)                               # external_accounts.update(acct, id, default_for_currency=True)
def test_remove_default_is_409(seller, fake)                     # Review Focus 2: default method -> 409, external_accounts.delete count 0
def test_remove_non_default(seller, fake)                        # -> 204, delete called
def test_instant_payout_params(seller, fake)                     # {"destination": card_id, "amount": 1000} + Idempotency-Key k -> payouts.create method instant, destination, amount 1000, currency eur, stripe_account, key "payout:<seller>:k"
def test_instant_payout_rejects_bank_destination(seller, fake)   # destination is the IBAN -> 400, no payouts.create
def test_instant_payout_ineligible_shows_stripe_message(seller, fake)  # Review Focus 3: InvalidRequestError("not eligible") -> 400 {"error": msg}
def test_test_payment_fee_split(seller, fake)                    # PLATFORM_FEE_PERCENT 1 -> application_fee_amount 25, net 2475, destination acct
def test_test_payment_404_with_live_key(live_seller, fake)       # live_seller: a fixture with secret sk_live_x -> 404, no PI
```

- [ ] **Step 2: Run the tests and confirm they fail.**
- [ ] **Step 3: Implement it.** Only bank vs card is stored per method; `instant` is true when `"instant" in available_payout_methods`.
  - `remove` and `instant_payout` look the method up in `external_accounts.list`.
  - The idempotency key is `f"{purpose}:{seller.id}:{header}"[:255]`; without the header it is `uuid4().hex`.
- [ ] **Step 4: Run the full suite and lint, and confirm they pass.**
- [ ] **Step 5: Commit** with message `feat(connect-in-app): payouts, debit-card payout methods and instant payouts`.

### Task 5: Billing cards and profile

**Files:**
- Modify: `app/stripe_service.py`, `app/api.py`, `tests/fakes.py`.
- Test: `tests/test_billing_profile_api.py`.

**Interfaces:**
- Produces on `ConnectService`:
  - `billing_setup_intent(account_id) -> str`, the `client_secret`. Params: `customer_account`, `usage: "off_session"`, `automatic_payment_methods: {enabled: True, allow_redirects: "never"}`.
  - `billing_cards(account_id) -> list[dict]`, each `{id, brand, last4, exp_month, exp_year, default}`. It uses `payment_methods.list(customer_account, type="card")` and takes the default from `v2.accounts.retrieve(include=["configuration.customer"])`.
  - `set_default_billing_card(account_id, pm_id) -> None`, via a v2 update of `configuration.customer.billing.default_payment_method`.
  - `remove_billing_card(account_id, pm_id) -> None`, via `payment_methods.detach`.
  - `test_charge(account_id, idempotency_key) -> dict`, returning `{payment_intent, amount: 990, status}`. It charges the default card off-session.
  - `profile(account_id) -> dict[str, str]`: registry field → current value, for whatever Stripe returns (`include=["identity", "defaults"]`). Missing values are omitted.
- Routes:
  - `POST /api/billing/setup-intent`;
  - `GET /api/billing/cards`;
  - `POST /api/billing/cards/{id}/default`;
  - `DELETE /api/billing/cards/{id}`;
  - `POST /api/billing/test-charge`;
  - `GET /api/profile`.

- [ ] **Step 1: Write the tests**

```python
def test_setup_intent_params(seller, fake)                   # customer_account acct_test_1, usage off_session -> {"client_secret": ...}
def test_cards_list_marks_default(seller, fake)
def test_set_default_card_updates_v2_customer_config(seller, fake)
def test_remove_card_ownership_checked(seller, fake)        # pm not in this account's list -> 404, no detach
def test_remove_default_card_is_409(seller, fake)           # Review Focus 2
def test_test_charge_uses_default_card(seller, fake)        # amount 990, customer_account, payment_method default, off_session, confirm
def test_test_charge_without_card_is_409(seller, fake)
def test_profile_reads_stripe_and_stores_nothing(seller, fake, tmp_path)  # values returned; sqlite has only 5 columns; given_name not in caplog
```

- [ ] **Step 2: Run the tests and confirm they fail.**
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run the full suite and lint, and confirm they pass.**
- [ ] **Step 5: Commit** with message `feat(connect-in-app): billing cards on the account's customer configuration, profile`.

### Task 6: Front-end foundation, app shell, dev/serve tooling, CI

**Files:**
- Create: everything under `frontend/` except the feature screens: `package.json`, the lockfile, `vite.config.ts`, the tsconfigs, `eslint.config.js`, `index.html`, `src/main.tsx`, `App.tsx`, `index.css`, `shell/*`, `components/ui/*`, `features/payouts/{api.ts,types.ts,SignupPage.tsx,HomeSummary.tsx,index.ts}`, `src/test/setup.ts`.
- Create: `scripts/dev.py`.
- Modify: `app/api.py` (serve `frontend/dist` when `SERVE_FRONTEND` is set), `Makefile`, `.github/workflows/ci.yml`.
- Test: `frontend/src/shell/AppShell.test.tsx`, `frontend/src/features/payouts/api.test.ts`, `frontend/src/features/payouts/SignupPage.test.tsx`, `tests/test_static_serving.py`.

**Interfaces:**
- Produces:
  - `createApi(baseUrl = "/api", onUnauthorized: () => void) -> Api`, with one typed method per API route above. It throws `ApiError {status, message, fieldErrors: Record<string,string>}`.
  - `types.ts` mirrors the JSON shapes from Tasks 2–5 (`Me`, `StepState`, `FieldSpec`, `PayoutsOverview`, `PayoutMethod`, `BillingCard`).
  - `<AppShell>` routes: `/` Home, `/payouts`, `/payouts/step/:step`, `/settings/profile`, `/settings/payout-methods`, `/settings/billing`, `/settings/documents`, `/signup`.
- Dependency pins in `package.json`:
  - Regular dependencies: `react@19.3.1`, `react-dom@19.3.1`, `react-router-dom@7.18.7`, `@stripe/stripe-js@10.4.0`, `@stripe/react-stripe-js@7.1.0`, `radix-ui@1.8.1`, `lucide-react@1.83.0`, `clsx@2.1.1`, `tailwind-merge@3.7.1`, `class-variance-authority@0.7.1`.
  - Dev dependencies: `vite@8.4.0`, `@vitejs/plugin-react@6.3.0`, `typescript@6.0.3`, `tailwindcss@4.3.5`, `@tailwindcss/vite@4.3.5`, `vitest@5.1.2`, `jsdom@31.0.1`, `@testing-library/react@16.3.3`, `@testing-library/user-event@14.6.13`, `@testing-library/jest-dom@8.0.0`, `eslint@10.16.0`, `@eslint/js@10.0.1`, `typescript-eslint@8.74.0`, `eslint-plugin-react-hooks@7.1.1`, `globals@17.14.0`, `@types/react@19.3.3`, `@types/react-dom@19.3.0`.
  - If `npm ci` reports a peer conflict, rule on the smallest pin change and record it in the ledger.
- npm scripts: `dev`, `build` (`tsc -b && vite build`), `lint` (`eslint . && tsc -b --noEmit`), `test` (`vitest run`).
- Makefile targets:
  - `install`: pip plus `npm --prefix frontend ci`;
  - `run`: `python scripts/dev.py`, which runs uvicorn on :8000 with `--env-file .env` and vite on :5173 proxying `/api` → `http://127.0.0.1:8000`;
  - `build`;
  - `serve`: build, then uvicorn with `SERVE_FRONTEND=frontend/dist` on :8000;
  - `test`: pytest plus `npm --prefix frontend test`;
  - `lint`: ruff plus `npm --prefix frontend run lint`;
  - `e2e`.
- CI: add `actions/setup-node@v4` (node `24`, npm cache on `${{ matrix.dir }}/frontend/package-lock.json`) under `if: hashFiles(format('{0}/frontend/package.json', matrix.dir)) != ''`, placed before `make install`.

- [ ] **Step 1: Write the tests.**
  - `AppShell.test.tsx`:
    - the sidebar shows Home, Payouts and Settings;
    - the collapse button switches to the icon rail (`data-collapsed="true"`, 64 px class);
    - at mobile width the menu button opens a Sheet drawer with the same links.
  - `api.test.ts`:
    - a 401 calls `onUnauthorized` once and rejects (Review Focus 4);
    - a 400 `{errors}` becomes `ApiError.fieldErrors`;
    - non-GET requests send `Content-Type: application/json` and same-origin credentials.
  - `SignupPage.test.tsx`: submit posts `{email, display_name}`, then navigates to `/payouts`; field errors appear under their inputs.
  - `tests/test_static_serving.py`: with `SERVE_FRONTEND` pointing at a tmp dir containing `index.html`, `GET /payouts/step/terms` returns that `index.html` (SPA fallback), and `/api/me` still returns 401 JSON.
- [ ] **Step 2: Install, run the tests, and confirm they fail.** Run `NODE_OPTIONS=--use-system-ca npm --prefix frontend install`, then `npm --prefix frontend test` and `python -m pytest -q tests/test_static_serving.py`. Expected: they fail because the modules don't exist yet.
- [ ] **Step 3: Implement the shell, the UI primitives, the api client, Signup, Home and static serving.**
  - The shell follows the owner's dashboard rule: a toggleable left sidebar that collapses to a 64 px icon rail, and a mobile slide-out Sheet drawer; no horizontal tabs.
  - Numbers use the sans font.
- [ ] **Step 4: Run `make lint test`, and run `make build` once. Confirm they pass.** Expected: all pass, and `frontend/dist/index.html` exists. `dist` is git-ignored.
- [ ] **Step 5: Commit** with message `feat(connect-in-app): React app shell, API client, dev/serve tooling and CI node setup`.

### Task 7: Onboarding screens (checklist, terms, generated fields, bank, documents, polling)

**Files:**
- Create: `frontend/src/features/payouts/{useMe.ts,Checklist.tsx,TermsStep.tsx,FieldsForm.tsx,BankStep.tsx,DocumentsStep.tsx,PayoutsPage.tsx}`, with tests next to each.

**Interfaces:**
- Consumes: `createApi`, `types.ts` and the shell routes.
- Produces:
  - `useMe(api, {poll: boolean}) -> {me, error, refresh}`. While `poll` is on and the document is visible, it refetches every 3000 ms and stops after 60000 ms, or as soon as `ready` turns true or a step becomes `todo`.
  - `<FieldsForm fields step onSubmitted>` renders one input per `kind`:
    - `date`: three labelled number inputs or a native date input;
    - `country`/`country_multi`: a select or multi-select of EU countries plus "Other…" text;
    - `select`: from `options`;
    - `phone`: `inputMode="tel"` with E.164 placeholder `+32…`;
    - `id_number`: placeholder `85.07.30-033.28`.

- [ ] **Step 1: Write the tests.**
  - `Checklist.test.tsx`:
    - each state renders its badge (Done, To do, Being reviewed, Later, Problem) and its errors;
    - the documents and extra rows appear only when present;
    - a `todo` row links to `/payouts/step/<id>`;
    - `unknown` non-empty shows the "We need to check one more thing with you" card with **no** link to stripe.com.
  - `FieldsForm.test.tsx`:
    - one input per kind;
    - submitting posts `{field: value}`;
    - a 400 `fieldErrors` shows the message under the matching input and keeps the other values (Review Focus 1).
  - `TermsStep.test.tsx`: the submit button stays disabled until the checkbox is ticked; both agreement links are present.
  - `BankStep.test.tsx`: the IBAN error appears under its input.
  - `DocumentsStep.test.tsx`:
    - one picker per requested document;
    - files over 10 MB or not PNG/JPEG are blocked client-side;
    - the upload is sent as multipart with `document` set.
  - `useMe.test.ts` (fake timers):
    - polls every 3 s;
    - stops at 60 s;
    - stops when `ready`;
    - pauses when `document.visibilityState` is `"hidden"`.
- [ ] **Step 2: Run `npm --prefix frontend test` and confirm the tests fail.**
- [ ] **Step 3: Implement the screens.** `PayoutsPage` shows the checklist until `ready`, then a "Ready to get paid" banner with the earnings and payout-method summary (Task 8 fills those).
- [ ] **Step 4: Run `make lint test` and confirm they pass.**
- [ ] **Step 5: Commit** with message `feat(connect-in-app): onboarding checklist and generated step forms`.

### Task 8: Payouts and Settings screens (Elements for both cards)

**Files:**
- Create: `frontend/src/features/payouts/{StripeProvider.tsx,PayoutMethods.tsx,InstantPayoutDialog.tsx,BillingCards.tsx,ProfilePage.tsx}` plus their tests.
- Modify: `PayoutsPage.tsx`, `App.tsx` (the settings routes).

**Interfaces:**
- `StripeProvider` loads `loadStripe(me.publishable_key)` once and provides it through `<Elements>`.
- **Payout debit card:** a `CardElement` and `stripe.createToken(card, {currency: "eur"})`, then `api.addPayoutCard(token.id)`.
- **Billing card:** `api.billingSetupIntent()` returns a `clientSecret`. The UI renders `<Elements options={{clientSecret}}><PaymentElement/>`, calls `stripe.confirmSetup({elements, redirect: "if_required"})`, then refreshes the card list.

- [ ] **Step 1: Write the tests, with `@stripe/react-stripe-js` and `@stripe/stripe-js` mocked through `vi.mock`.**
  - `PayoutMethods.test.tsx`:
    - lists the IBAN and cards with last 4 digits and a Default badge;
    - "Add debit card" sends only `token.id`, and no card number ever appears in the fetch body;
    - Remove is disabled for the default method, and a 409 message is shown if it is triggered anyway;
    - "Make default" calls the default route.
  - `InstantPayoutDialog.test.tsx`:
    - before confirming, it shows a notice that Stripe charges an instant-payout fee (linking Stripe's pricing page), plus the fee from the payout response when Stripe returns one;
    - the amount input is capped at `instant_available`;
    - Stripe's 400 message is shown in the dialog with no retry (Review Focus 3);
    - success shows the payout id and status.
  - `BillingCards.test.tsx`:
    - add-card flow: setup-intent, then `confirmSetup` with `redirect: "if_required"`, then the list refreshes;
    - removing the default is blocked;
    - "Charge test fee" appears only when `me.test_mode`.
  - `ProfilePage.test.tsx`: shows the values from `/api/profile`; edits submit through `FieldsForm`; a field Stripe doesn't return shows "On file".
  - `/settings/documents` reuses `DocumentsStep`, listing every document key in `me.documents` plus a "Send a new document" picker for `primary_verification` (re-send after a rejection).
  - `PayoutsPage.test.tsx`: when ready, it shows available/pending/instant-available amounts in EUR, the recent transfers and payout history; "Send test payment" is test mode only and shows amount, fee and net.
- [ ] **Step 2: Run the tests and confirm they fail.**
- [ ] **Step 3: Implement the screens.**
- [ ] **Step 4: Run `make lint test && make build` and confirm they pass.**
- [ ] **Step 5: Commit** with message `feat(connect-in-app): payout methods, instant payouts, billing cards and profile screens`.

### Task 9: Sandbox e2e, docs, catalog, CI green

**Files:**
- Create: `scripts/e2e_sandbox.py`, `README.md` (template).
- Modify: root `README.md` (catalog row), `docs/ai-context/{01,02,04,05}`, `docs/ai-context/03-DECISIONS.md` (a `DEC-004` entry if a decision constrains future work), and the spec status.

**Interfaces:**
- Consumes: every API route.
- The e2e drives the JSON API with `TestClient(create_app())` and a real `StripeClient`. It refuses keys that don't start with `sk_test_`. `--keep` leaves the account open. It honours `PLATFORM_FEE_PERCENT` and `STRIPE_CA_BUNDLE`.

- [ ] **Step 1: Write `scripts/e2e_sandbox.py`** following the steps below. Each step prints a line; the script ends with `E2E OK`.
  1. Sign up.
  2. Accept terms.
  3. Post the details fields: Jenny Rosen, DOB `1901-01-01`, line1 `address_full_match`, Brussels, `1000`, and website `https://github.com/LuisEduardoGE/stripe-templates`.
  4. Add the IBAN `BE62 5100 0754 7061`.
  5. Poll `/api/me` until `ready`, for at most 60 s.
  6. Add the debit card `tok_visa_debit_be_transferSuccess`. Assert it isn't the default and has `instant: true`.
  7. Set up a billing card: create the SetupIntent through the API, confirm it with `stripe_client.v1.setup_intents.confirm(id, {payment_method: "pm_card_visa"})`, make that card the default, then run `test-charge`. Assert the status is `succeeded` and the amount `990`.
  8. Send a test payment. Assert on Stripe that the fee equals `platform_fee_cents(2500, pct)` and the transfer goes to the account, with polling as in the sibling's e2e.
  9. Attempt an instant payout of 100 cents to the card. Print Stripe's answer whether it succeeds or comes back with an eligibility message; neither fails the run.
  10. Check `/api/profile` returns the given name.
  11. Close the account in `finally` unless `--keep` was passed.
- [ ] **Step 2: Run it:**

  ```
  PLATFORM_FEE_PERCENT=1 STRIPE_CA_BUNDLE=<pem> make -C templates/connect-in-app-onboarding e2e
  ```

  Expected: `E2E OK`.
  - If a step fails because Stripe's real behaviour differs from the fake, that's a finding: fix the service code test-first, fix the fake to match, and record a ruling.
  - Probe once for a sandbox value that forces a document or extra-field request, for example a failing ID number. If one exists, add a step that answers it. If none does, the README says those steps are covered by the fake only.
- [ ] **Step 3: Write the template README** following the repo skeleton: features, stack table, mermaid architecture, Quick Start, test values table (IBAN, debit cards `tok_visa_debit_be_*`, billing card 4242, DOB/address values), configuration, routes table, testing, project structure, and Lessons (debit cards are instant-only for BE, the v2 customer configuration, no account links). Add the root catalog row and run `make check-catalog`.
- [ ] **Step 4: Run the final checks.**
  - `grep -rn "account_links" templates/connect-in-app-onboarding` → no matches outside tests asserting absence.
  - `make -C templates/connect-in-app-onboarding lint test build`.
  - Root `make check-catalog`.
  - Push the branch and run `gh workflow run ci.yml --ref feat/connect-in-app-onboarding`. All jobs must be green.
- [ ] **Step 5: Update `docs/ai-context`** (04 snapshot, 05 backlog, 01/02 entries, session note) and set the spec status to "built". Commit with message `docs(connect-in-app): README, sandbox e2e and knowledge base`.
