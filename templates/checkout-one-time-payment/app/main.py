from __future__ import annotations

import html
from typing import Any

import stripe
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, ConfigDict, Field

from app.config import Settings

MAX_QUANTITY = 10
# Payment states that mean "the money is settled, ship it". A 100%-off coupon gives no_payment_required.
FULFILLABLE = {"paid", "no_payment_required"}


class CheckoutRequest(BaseModel):
    # extra="forbid": a client that sends "amount" or "price" gets a 422 instead of being silently trusted.
    model_config = ConfigDict(extra="forbid")

    sku: str = Field(min_length=1, max_length=64)
    quantity: int = Field(default=1, ge=1, le=MAX_QUANTITY)


def create_app(settings: Settings | None = None, stripe_client: Any = None) -> FastAPI:
    settings = settings or Settings.from_env()
    client = stripe_client or stripe.StripeClient(settings.stripe_secret_key)
    app = FastAPI(title="Stripe Checkout: one-time payment")

    def lookup(session_id: str) -> dict[str, Any]:
        # Only Checkout Session ids reach Stripe; anything else is a 404 without a network call.
        if not session_id.startswith("cs_"):
            raise HTTPException(status_code=404, detail="Unknown checkout session")
        try:
            session = client.v1.checkout.sessions.retrieve(session_id)
        except stripe.InvalidRequestError as exc:
            raise HTTPException(status_code=404, detail="Unknown checkout session") from exc
        except stripe.StripeError as exc:
            raise HTTPException(status_code=502, detail="Payment provider error") from exc
        return {
            "id": session.id,
            "status": session.status,
            "payment_status": session.payment_status,
            "fulfillable": session.payment_status in FULFILLABLE,
            "amount_total": session.amount_total,
            "currency": session.currency,
        }

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/checkout", status_code=201)
    def create_checkout(req: CheckoutRequest, idempotency_key: str | None = Header(default=None)) -> dict[str, str]:
        price_id = settings.price_ids.get(req.sku)
        if price_id is None:
            raise HTTPException(status_code=404, detail="Unknown sku")
        options: dict[str, Any] = {"idempotency_key": idempotency_key} if idempotency_key else {}
        try:
            session = client.v1.checkout.sessions.create(
                params={
                    "mode": "payment",
                    "line_items": [{"price": price_id, "quantity": req.quantity}],
                    # Stripe substitutes {CHECKOUT_SESSION_ID}; the success page then asks Stripe, not the URL.
                    "success_url": f"{settings.base_url}/success?session_id={{CHECKOUT_SESSION_ID}}",
                    "cancel_url": f"{settings.base_url}/",
                    "metadata": {"sku": req.sku},
                },
                options=options,
            )
        except stripe.StripeError as exc:
            raise HTTPException(status_code=502, detail="Payment provider error") from exc
        return {"id": session.id, "url": session.url}

    @app.get("/checkout/{session_id}")
    def checkout_status(session_id: str) -> dict[str, Any]:
        return lookup(session_id)

    @app.get("/", response_class=HTMLResponse)
    def index() -> str:
        buttons = "".join(
            f'<button onclick="buy({html.escape(repr(sku))})">Buy {html.escape(sku)}</button> '
            for sku in sorted(settings.price_ids)
        )
        return f"""<!doctype html><meta charset="utf-8"><title>Checkout demo</title>
<h1>Checkout demo</h1><p>{buttons or "Set STRIPE_PRICE_IDS to list products."}</p>
<script>
async function buy(sku) {{
  const r = await fetch("/checkout", {{method: "POST", headers: {{"Content-Type": "application/json",
    "Idempotency-Key": crypto.randomUUID()}}, body: JSON.stringify({{sku}})}});
  if (r.ok) location.href = (await r.json()).url; else alert("Checkout failed: " + r.status);
}}
</script>"""

    @app.get("/success", response_class=HTMLResponse)
    def success(session_id: str) -> str:
        info = lookup(session_id)
        message = "Payment received, thank you!" if info["fulfillable"] else "Payment is still processing."
        return f"""<!doctype html><meta charset="utf-8"><title>Checkout result</title>
<h1>{message}</h1><p>Session <code>{html.escape(info["id"])}</code>: {html.escape(str(info["payment_status"]))}</p>
<p><a href="/">Back</a></p>"""

    return app
