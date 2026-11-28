# Project Knowledge Index

Persistent knowledge base for stripe-templates. Plain Markdown — readable by Claude Code,
Obsidian (open `docs/ai-context` as a vault), your editor, and Git.

## Core context

- [[01-PRODUCT]] — Purpose, users, business rules
- [[02-ARCHITECTURE]] — Stack, components, data flows
- [[03-DECISIONS]] — Confirmed decisions (append-only)
- [[04-CURRENT-STATE]] — What exists now, verified
- [[05-NEXT-STEPS]] — Prioritised remaining work
- [[06-KNOWN-ISSUES]] — Bugs, limitations, technical debt

## Reading rules

Read 01, 02, 04 and 05 in full at the start of a session; **grep** 03 and 06 for the area you
are touching. Live repo facts come from `.claude/hooks/context_facts.py`, never from a doc.

## Detailed documentation (read on demand)

| Document | When to read it |
|---|---|
| `README.md` | Template catalog table, how to add a template, repo-wide make targets |
| `templates/checkout-one-time-payment/README.md` | Checkout template: API, config, sequence diagram, lessons from production |
| `templates/connect-api-onboarding/README.md` | Connect template: flow, test values, lessons from the sandbox |
| `docs/superpowers/specs/2026-11-27-connect-api-onboarding-design.md` | Connect design (constraints measured in the sandbox) |
| `templates/connect-in-app-onboarding/README.md` | In-app Connect template (React + JSON API): routes, test values, lift guide, lessons |
| `docs/superpowers/specs/2026-11-28-connect-in-app-onboarding-design.md` | In-app Connect design: goals, anti-goals (no account links), API table |
| `scaffold/README.md` | Starting README copied by `make new` |
| `.github/workflows/ci.yml` | How templates are discovered and tested in CI |

## Session history

`sessions/` holds dated notes — chronological records, **not specifications**. Read them only
to learn *why* something changed.
