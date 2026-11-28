# Next Steps

## Agreed order

To be confirmed with the user.

## Backlog

- NS-006 — Ship `connect-in-app-onboarding`: push `feat/connect-in-app-onboarding`, CI green
  (Python + Node jobs), merge to `main`.
- NS-007 — Click through the in-app template's browser flows by hand: Card Element debit card
  (needs a debit test card number that works on a BE account in EUR) and the Payment Element billing
  card; both are mocked in Vitest and driven by API only in `make e2e`.
- NS-008 — In-app polish found while documenting: the spec's "Check again" button after polling ends
  is not implemented (`useMe.ts` just stops); a `later` documents step in the checklist has no action
  (the upload lives under Settings → Documents).
- NS-002 — Connect follow-ups: company sellers (41 requirements incl. owners/directors/representative),
  v2 thin-event webhooks for requirements and capability changes, account tokens variant (French
  platforms), countries other than Belgium for the in-app template.
- NS-003 — Click through the connect-api-onboarding shop's Payment Element in a browser (only JS path
  not exercised).
- NS-005 — Connect polish deferred from the final review: bind `/shop/{id}/done` to the seller's
  PaymentIntent and drop "has been notified"; shop.html error handling + `crypto.randomUUID` fallback
  on plain-http LAN; scope/cap the idempotency key; IBAN normalisation for NBSP/hyphens; buyer-facing
  error back link; dashboard text for restricted accounts with no entries; pyproject description;
  redirect tests for POSTs. Proxy body-size limit is documented, not enforced in-app.
- NS-004 — Ideas, not agreed: subscriptions with a free trial; customer portal.
