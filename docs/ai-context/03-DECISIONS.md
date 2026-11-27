# Decisions

Append-only. To change a decision, add a new entry and mark the old one
`Superseded by DEC-nnn` — never edit an accepted entry in place. Only decisions that
constrain future work belong here.

## DEC-001 — One self-contained folder per template, discovered by CI (2026-11-26)
**Context:** the repo grows over time with templates the owner adds occasionally.
**Decision:** each template lives in `templates/<name>/` with its own dependencies, Makefile
(`install`/`lint`/`test`) and README; CI discovers folders and tests each in its own matrix job;
`scaffold/` is tested too; `make check-catalog` fails CI when a template has no README row
(README "Adding a template", initial commit message).
**Consequences:** templates never share an environment or import from each other; adding a
Python template needs no CI edit; a non-Python template must extend the CI setup step.

## DEC-002 — Connect template: Accounts v2, server-side collection, marketplace model (2026-11-27)
**Context:** owner asked for a Connect flow fully inside the platform (no Stripe-hosted or embedded
onboarding). Options: v2 + server-side, v2 + account tokens (Stripe.js), v1 `controller`.
**Decision:** Accounts v2 with server-side collection (owner chose option 1). Sandbox Connect setup:
buyers purchase from the platform, individual payouts (destination charges), build-your-own
onboarding and account management; owner approved the liability acknowledgements for the sandbox.
**Consequences:** platform is liable for refunds/chargebacks/negative balances and must keep
collection current; French platforms would need account tokens (option 2); EU IBANs must use the v1
external-accounts endpoint until v2 supports them; company sellers are a separate follow-up.

## DEC-003 — Ask for Stripe terms before identity and bank details (2026-11-27)
**Context:** measured in the sandbox: terms accepted last → transfers `restricted`, cleared ~1 min
later; terms first → transfers `active` ~10 s after the IBAN.
**Decision:** `STEP_ORDER = ("terms", "details", "bank", "document")`.
**Consequences:** any new onboarding template should collect ToS first.
