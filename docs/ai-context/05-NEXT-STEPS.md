# Next Steps

## Agreed order

To be confirmed with the user. NS-001 (merge the Connect branch) is the natural next step.

## Backlog

- NS-001 — Review and merge `feat/connect-api-onboarding` into `main` (CI green first).
- NS-002 — Connect follow-ups: company sellers (41 requirements incl. owners/directors/representative),
  v2 thin-event webhooks for requirements and capability changes, account tokens variant (French platforms).
- NS-003 — Click through the Connect shop's Payment Element in a browser (only JS path not exercised).
- NS-005 — Connect polish deferred from the final review: bind `/shop/{id}/done` to the seller's
  PaymentIntent and drop "has been notified"; shop.html error handling + `crypto.randomUUID` fallback
  on plain-http LAN; scope/cap the idempotency key; IBAN normalisation for NBSP/hyphens; buyer-facing
  error back link; dashboard text for restricted accounts with no entries; pyproject description;
  redirect tests for POSTs. Proxy body-size limit is documented, not enforced in-app.
- NS-004 — Ideas, not agreed: subscriptions with a free trial; customer portal.
