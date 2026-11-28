# Connect in-app onboarding — design

Status: built 2026-11-28 (approved 2026-11-28)
Template folder: `templates/connect-in-app-onboarding`

## Intent

The owner wants everything a seller does with Stripe Connect to happen **entirely inside the app,
never on Stripe**. That covers onboarding and everything managed afterwards: details, documents,
bank account, a debit card for payouts, and a card the seller pays the platform with. There is no
Stripe-hosted onboarding, no embedded Stripe *onboarding* components, and no redirect to Stripe,
even as a fallback.

The existing template `connect-api-onboarding` already collects most things through the API, but it
uses server-rendered pages and keeps a "Continue with Stripe" fallback (a v2 account link). This
template removes that fallback and puts the flow in a real app interface. It is a neutral,
copy-ready template ("just a template for now"). The owner will later lift it into his own products,
which use a React + TypeScript front end with a FastAPI back end; some are Next.js.

Card numbers are the one thing the platform never handles itself. The app uses Stripe Elements
card fields, which are iframes rendered *inside the app's own page*. The seller never leaves the
app, and card numbers never touch the platform's server, so card-security (PCI) scope stays minimal.

Success: a developer runs `make install && make run` and then, without ever leaving the app:
- signs up as a seller and finishes onboarding until "Ready to get paid";
- adds a payout debit card and a billing card;
- presses "Send test payment" and sees the earnings and the platform fee arrive.

All of it runs against a Stripe sandbox.

## Goals

### App shell
- A collapsible left sidebar (**Home, Payouts, Settings**) collapses to a 64 px icon rail; on mobile
  it is a slide-out drawer.
- **Home**: one summary card: setup status with the next step's button, balance once active, and
  the shop name.

### Onboarding (under Payouts)
- **Payouts overview is a checklist.** One card lists each step with its state: done, to do, being
  reviewed by Stripe, needed later, or problem, plus Stripe's rejection reason next to the step.
  Each "to do" step opens its form in the app.
- **Steps** come in the order terms → details → bank → documents → extra info (DEC-003: terms
  first):
  - *Stripe terms*: links to the Connected Account Agreement and the Stripe Services Agreement, an
    explicit checkbox, and date, IP and user agent recorded server-side.
  - *Your details*: name, date of birth, address and website.
  - *Bank account*: IBAN and account holder. It becomes the default payout destination
    (`default_for_currency: true`).
  - *Documents*: only when Stripe asks. Front and back photos are uploaded from the app's own page
    to the Files API with the `Stripe-Account` header, then attached to the document Stripe
    requested (`primary_verification`, `secondary_verification`, `passport` or `visa`).
  - *Extra info*: **generated** from anything else Stripe asks for, such as phone, ID numbers,
    nationalities, political exposure or address line 2. Each field renders its own input.
- **Field registry (the core of "never on Stripe").** One back-end table maps each Stripe
  requirement field to:
  - its label;
  - its input kind (text, date, country, country-multi, select, phone, id-number, file pair);
  - its validation;
  - the v2 `accounts.update` parameter path that satisfies it.
  The API returns the fields to fill and the front end renders them. Supporting a new Stripe field
  means adding one registry entry.
- **A requirement not in the registry** shows an in-app card, "We need to check one more thing
  with you", with a support contact. The back end logs the field name. **There are no
  `account_links` calls anywhere.**
- **Requirement semantics**, carried over from the last template's review:
  - `awaiting_action_from: stripe` means "being reviewed".
  - `eventually_due` means "needed later" and never blocks.
  - Only `currently_due` and `past_due` block.
  - "Ready to get paid" means no blocking entries and transfers `active`.
- **Status refresh without webhooks.** After the last step, the app polls `GET /api/me` every 3 s
  for up to 60 s while the tab is visible, then shows a "Check again" button.

### Payouts (verified in the sandbox on 2026-11-28)
- **Earnings**: pending and available balance and the last 5 transfers (EUR), once transfers is
  active.
- **Payout methods**: the IBAN and any debit cards, each shown with its last 4 digits.
  - Add a debit card through a Stripe Elements card field in the app. The front end calls
    `stripe.createToken(card, {currency: "eur"})`, sends the token to the back end, and the back end
    calls v1 `accounts.external_accounts.create`.
  - Belgian debit cards come back with `available_payout_methods: ["instant"]`. So **the IBAN stays
    the default destination for scheduled payouts**, and a card is used by a **"Pay out now"**
    instant payout: v1 `payouts.create` with `method: instant` and `destination: card`, on the
    connected account.
  - Show Stripe's instant-payout fee before confirming, and Stripe's message when the platform or
    the card isn't eligible yet (Stripe requires a platform instant-payout limit).
  - Set default and remove (non-default only). Both were verified in the sandbox, including
    switching the default between an IBAN and a card.
- **Payout history**: v1 `payouts.list` on the connected account (last 10: amount, status, arrival
  date, method).

### Billing card (the seller pays the platform)
- The seller's v2 Account also gets the **`customer` configuration**, so the same account is both
  the recipient of sales and the customer the platform bills. Verified in the sandbox: a SetupIntent
  with `customer_account`, confirmed off-session, then a €9.90 off-session charge that succeeded.
- **Settings → Billing**: add a card through the Stripe Payment Element (SetupIntent,
  `usage: off_session`, `customer_account`), list saved cards (brand, last 4, expiry), set the
  default (`configuration.customer.billing.default_payment_method`) and remove one.
- A test-mode-only **"Charge test fee"** button charges €9.90 off-session to the default card, to
  show the billing path works.

### Settings (account management, all in-app)
- **Profile**: the current details, read live from Stripe (`include: identity`) and never stored,
  editable through the same registry fields. Edits re-enter the checklist if Stripe asks again.
- **Payout methods** and **Billing** as above.
- **Documents**: re-send any document Stripe has rejected or requested again.

### Test payment and safety
- **Test payment button**: test mode only (a key starting `sk_test_`, else 404). It creates and
  confirms a €25.00 destination-charge PaymentIntent with `pm_card_visa` and
  `application_fee_amount = platform_fee_cents(2500, PLATFORM_FEE_PERCENT)`, then shows the amount
  sent, the fee kept and the seller's net.
- **Safety** carried over from `connect-api-onboarding`:
  - same-origin check on every non-GET request;
  - session secret of 32+ characters, with `replace_me` rejected;
  - uploads: type checked before reading, then `read(MAX+1)`; PNG or JPEG, 10 MB each;
  - Stripe errors:
    - InvalidRequest → 400 with Stripe's message attached to the right field;
    - connection, API or rate-limit errors → 502;
    - anything else → a 500, logged with error class, code and request ID only;
  - idempotency keys on payments and payouts;
  - SQLite stores only the seller's id, email, display name and Stripe account id.

## Non-goals

- A buyer storefront or checkout UI; the test payment button stands in for it.
- Company sellers (owners, directors, representative).
- Real authentication; a demo session cookie is used, as before.
- Webhooks, internationalisation, a native mobile app (the web app is responsive), and changing
  the payout schedule (read-only display at most).

## Anti-goals (a failure even if it works)

- Any redirect to a Stripe page or embedded Stripe *onboarding* component, including as a fallback.
  Stripe Elements card fields inside the app are allowed: they are how card numbers stay off the
  server.
- Card numbers reaching the platform's server.
- Personal data stored on the platform or written to its logs. Data read from Stripe for display
  (Profile) passes through and is never persisted.
- A UI that only works with fake data. `make e2e` must pass against the real sandbox.
- A seller sent to a step that can't satisfy what Stripe asked for (the prefix-mapping loop).

## Constraints

- **Stripe setup:** Accounts v2 with server-side collection, stripe-python 17.1.0, SDK default API
  version.
  - Account creation uses the params verified in the sandbox: `dashboard: none`, recipient
    `stripe_transfers` requested, `fees_collector` and `losses_collector` set to `application`,
    and the `customer` configuration.
- **Belgium only for now** (a builder call, see below): `identity.country: be`, EUR. The country is a
  single constant, so another EU country means changing it and adding registry rules.
- **Bank accounts:** IBANs and debit cards go through v1 `accounts.external_accounts`; the v2 vault
  has no EU banks.
- **Self-contained folder (DEC-001):** it has its own copy of the Stripe service layer and never
  imports from `connect-api-onboarding`.
- **CI:** DEC-001 says a non-Python template must extend the CI setup step. CI therefore installs
  Node (LTS) and runs the front end's lint, type check, tests and build for this folder.
- **TLS on this machine:** Node HTTPS needs `NODE_OPTIONS=--use-system-ca` because TLS is
  intercepted. That matters for `npm ci`; the browser only talks to localhost.
- **Front-end stack:** pinned versions; Vite + React + TypeScript, Tailwind + shadcn/ui, Vitest +
  Testing Library, and `@stripe/stripe-js` + `@stripe/react-stripe-js` for Elements.
- **One origin:** in dev, Vite proxies `/api` to FastAPI; in "prod" (`make serve`), FastAPI serves the
  built front end. The same-origin guard and the Lax session cookie work unchanged.

## Approaches

1. **React app + JSON API.** **The owner chose this one.** It matches his real stack, the
   front end can be lifted into another app, and the flow becomes an API a mobile app could also
   use. Most work.
2. An app-style restyle of the server-rendered pages: quickest, but not a component a React app can
   reuse.
3. A static clickable prototype: cheap for settling the look, but it fails "must work against
   Stripe" and would be thrown away.

## API (decided)

All paths return 401 without a session.

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/sellers` | `{email, display_name}`. Creates the v2 account (recipient + customer) and sets the session |
| `GET` | `/api/me` | seller, `steps[]` (id, state, errors), `fields[]` to fill, `ready`, `transfers`, `test_mode`, `publishable_key` |
| `POST` | `/api/onboarding/terms` | `{accept: true}` |
| `POST` | `/api/onboarding/fields` | `{field: value, …}` for registry fields, used by details, extra info and profile edits. 400 → `{errors: {field: message}}` |
| `POST` | `/api/onboarding/bank` | `{iban, holder}` |
| `POST` | `/api/onboarding/documents` | multipart: `document`, `front`, `back` (optional for passport) |
| `GET` | `/api/profile` | current details read live from Stripe (not stored) |
| `GET` | `/api/payouts` | balance, recent transfers, payout history, payout methods |
| `POST` | `/api/payout-methods/card` | `{token}` from `stripe.createToken`. Adds a debit card |
| `POST` | `/api/payout-methods/{id}/default` · `DELETE /api/payout-methods/{id}` | set default / remove (non-default only) |
| `POST` | `/api/payouts/instant` | `{destination, amount}`. Instant payout to a card, with `Idempotency-Key` |
| `POST` | `/api/billing/setup-intent` | returns a `client_secret` for the Payment Element |
| `GET` · `POST /{id}/default` · `DELETE /{id}` | `/api/billing/cards` | list, set default, remove saved cards |
| `POST` | `/api/test-payment` · `/api/billing/test-charge` | test mode only (else 404) |

## Testing

- **pytest** against a FakeStripe that returns real `StripeObject`s. It covers:
  - every endpoint;
  - the registry: every entry maps to a valid v2 param path;
  - the requirement semantics;
  - "unknown field → support card, never an account link";
  - card tokens only (a raw card number is rejected);
  - the default and remove rules.
- **Vitest + Testing Library**:
  - each checklist step state;
  - one generated input per registry kind;
  - API errors shown next to the right field;
  - polling stops after 60 s;
  - the payout methods list;
  - the Elements flows, with Stripe.js mocked.
- **`make e2e`**: a Python script drives the JSON API against the real sandbox:
  1. sign up, terms, details, IBAN, then wait for ready;
  2. add a debit card (`tok_visa_debit_be_transferSuccess`);
  3. save a billing card (`pm_card_visa`) and charge the test fee;
  4. send a test payment and check the fee on Stripe's side for any `PLATFORM_FEE_PERCENT`;
  5. try an instant payout, and report Stripe's answer whether or not the platform is eligible.

  The script closes the account unless `--keep` is passed. Browser Elements flows are clicked
  through by hand once, using the card values in the README.

## Builder calls (made while writing this; the owner can override)

- **Belgium only**, with the country as one constant. Multi-country means sign-up asks for a
  country and the registry gains per-country rules: a follow-up.
- **Documents and extra info in e2e:** if a sandbox test value forces a document or an extra field
  request, the e2e covers it. If none does, the fake covers those steps and the README says so.
- **Lift form:** the seller features live in one self-contained `src/features/payouts/` folder:
  components, hooks, and an API client with an injectable base URL. A thin Vite shell (routing,
  sidebar) hosts it. Components are client-only, read no `window` or storage during render, and can
  be mounted under a Next.js `"use client"` boundary.
- **Home and Settings:** Home is a summary card. Settings is real account management, as above.

## Left to the builder

- Component breakdown, copy, and a neutral colour palette (sans-serif throughout, numbers in sans).
- The `id_numbers` type values for Belgium, read from the SDK's literal types.
- How the date and country inputs are built (accessible and keyboard-usable).
- README structure: the repo's template skeleton plus a "Lessons" section.
