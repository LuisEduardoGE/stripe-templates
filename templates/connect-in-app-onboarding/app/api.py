"""JSON API for the platform. The React front end is its only client."""

from __future__ import annotations

import logging
import re
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any
from urllib.parse import urlsplit

import stripe
from fastapi import Depends, FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from starlette.datastructures import UploadFile
from starlette.middleware.sessions import SessionMiddleware

from app.config import Settings
from app.registry import DOCUMENTS, FieldSpec, Plan, build_update, field_for_param, plan
from app.store import Seller, SellerStore
from app.stripe_service import ConnectService, PayoutRuleError, build_client
from app.validation import normalize_iban

log = logging.getLogger("connect_platform")
PLATFORM_ERROR = "Something is wrong with this platform's payment setup. Nothing was saved; please contact us."
MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # Stripe's limit for identity documents
UPLOAD_TYPES = {"image/png", "image/jpeg"}
UPLOAD_ERROR = "Upload a PNG or JPEG photo of 10 MB or less"
# Fixed types for the built app: guessing reads the OS (the Windows registry often says text/plain for
# .js, and browsers refuse module scripts served that way).
ASSET_TYPES = {".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml"}
OUTAGE = "Stripe can't be reached right now. Nothing was saved; please try again in a minute."


def origin_of(url: str) -> str:
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}".lower()


class StripeProblem(Exception):
    def __init__(self, message: str, status_code: int, field: str | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.field = field


def error_response(message: str, status_code: int, field: str | None = None) -> JSONResponse:
    body = {"errors": {field: message}} if field else {"error": message}
    return JSONResponse(body, status_code=status_code)


def call_stripe(fn: Callable[[], Any]) -> Any:
    """Run a Stripe call; turn its errors into a message the seller can act on."""
    try:
        return fn()
    except stripe.CardError as exc:
        # The card was declined: an expected outcome the seller can act on, not a platform bug.
        log.info("Card declined: code=%s request=%s", exc.code, exc.request_id)
        raise StripeProblem(exc.user_message or "The card was declined.", 402) from exc
    except stripe.InvalidRequestError as exc:
        # Stripe rejected a value (e.g. "Invalid URL."): the seller can fix it, so show Stripe's words.
        raise StripeProblem(exc.user_message or str(exc), 400, field_for_param(exc.param)) from exc
    except (stripe.APIConnectionError, stripe.APIError, stripe.RateLimitError) as exc:
        log.warning("Stripe unavailable: %s (request %s)", type(exc).__name__, exc.request_id)
        raise StripeProblem(OUTAGE, 502) from exc
    except stripe.StripeError as exc:
        # Wrong key, Connect not enabled, idempotency clash...: a platform bug, not something to retry.
        # Log the error class, code and request id only: never params, which hold personal data.
        log.error("Stripe call failed: %s code=%s request=%s", type(exc).__name__, exc.code, exc.request_id)
        raise StripeProblem(PLATFORM_ERROR, 500) from exc


class NotSignedIn(Exception):
    pass


def require_seller(request: Request) -> Seller:
    """FastAPI dependency: the signed-in seller, or a 401 {"error": "Not signed in"}."""
    seller_id = request.session.get("seller_id")
    seller = request.app.state.store.get(seller_id) if seller_id else None
    if seller is None:
        raise NotSignedIn
    return seller


def seller_json(seller: Seller) -> dict[str, Any]:
    return {"id": seller.id, "email": seller.email, "display_name": seller.display_name}


def field_json(spec: FieldSpec, error: str | None) -> dict[str, Any]:
    return {
        "field": spec.field,
        "label": spec.label,
        "kind": spec.kind,
        "step": spec.step,
        "options": [list(o) for o in spec.options],
        "error": error,
    }


def plan_json(p: Plan) -> dict[str, Any]:
    return {
        "steps": [{"id": s.id, "state": s.state, "errors": s.errors} for s in p.steps],
        "fields": [field_json(f, p.field_errors.get(f.field)) for f in p.fields],
        "later": [field_json(f, None) for f in p.later],
        "documents": p.documents,
        "unknown": p.unknown,
    }


async def json_object(request: Request) -> dict[str, Any] | None:
    try:
        body = await request.json()
    except ValueError:
        return None
    return body if isinstance(body, dict) else None


CARD_TOKEN = re.compile(r"^tok_[A-Za-z0-9_]+$")


def idempotency_key(purpose: str, seller: Seller, request: Request) -> str:
    header = request.headers.get("idempotency-key")
    return f"{purpose}:{seller.id}:{header}"[:255] if header else uuid.uuid4().hex


def create_app(settings: Settings | None = None, stripe_client: Any = None) -> FastAPI:
    settings = settings or Settings.from_env()
    connect = ConnectService(
        stripe_client or build_client(settings.stripe_secret_key, settings.ca_bundle), settings.platform_fee_percent
    )
    store = SellerStore(settings.database_path)

    app = FastAPI(title="Stripe Connect: in-app onboarding")
    app.add_middleware(
        SessionMiddleware,
        secret_key=settings.session_secret,
        same_site="lax",
        https_only=settings.base_url.startswith("https://"),
    )
    own_origin = origin_of(settings.base_url)

    @app.middleware("http")
    async def same_origin_posts(request: Request, call_next: Callable[[Request], Any]) -> Response:
        # CSRF guard. SameSite=Lax already keeps the session cookie off cross-site POSTs, but sign-up
        # needs no session: without this check a hostile page could sign a visitor into an account it
        # created (login CSRF) and collect their ID and IBAN into it. Browsers always send Origin on
        # cross-site POSTs; non-browser clients that send neither header are let through.
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            source = request.headers.get("origin") or request.headers.get("referer")
            if source is not None and origin_of(source) != own_origin:
                return error_response("Cross-site request blocked", 403)
        return await call_next(request)

    @app.exception_handler(StripeProblem)
    async def stripe_problem(_: Request, exc: StripeProblem) -> Response:
        return error_response(exc.message, exc.status_code, exc.field)

    @app.exception_handler(PayoutRuleError)
    async def payout_rule(_: Request, exc: PayoutRuleError) -> Response:
        return error_response(exc.message, exc.status_code, exc.field)

    @app.exception_handler(NotSignedIn)
    async def not_signed_in(_: Request, __: NotSignedIn) -> Response:
        return error_response("Not signed in", 401)

    app.state.settings = settings
    app.state.connect = connect
    app.state.store = store

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/api/sellers")
    async def signup(request: Request) -> Response:
        try:
            body = await request.json()
        except ValueError:
            body = None
        if not isinstance(body, dict):
            return error_response("Send a JSON object with email and display_name", 400)
        values = {k: str(body.get(k) or "").strip() for k in ("email", "display_name")}
        errors = {}
        if "@" not in values["email"]:
            errors["email"] = "Enter your email address"
        if not values["display_name"]:
            errors["display_name"] = "Enter the shop name buyers will see"
        if errors:
            return JSONResponse({"errors": errors}, status_code=400)
        account_id = call_stripe(lambda: connect.create_account(values["email"], values["display_name"]))
        seller = store.create(values["email"], values["display_name"], account_id)
        request.session["seller_id"] = seller.id
        return JSONResponse({"seller": seller_json(seller)}, status_code=201)

    @app.get("/api/me")
    def me(seller: Annotated[Seller, Depends(require_seller)]) -> dict[str, Any]:
        status = call_stripe(lambda: connect.status(seller.stripe_account_id))
        p = plan(status.requirements)
        if p.unknown:
            # Field names only, never values: add a registry entry to handle them in-app.
            log.warning("Unhandled Stripe requirements: %s", sorted(p.unknown))
        return {
            "seller": seller_json(seller),
            **plan_json(p),
            "ready": status.transfers == "active" and not p.blocking,
            "transfers": status.transfers,
            "test_mode": settings.test_mode,
            "publishable_key": settings.stripe_publishable_key,
        }

    @app.post("/api/onboarding/terms")
    async def accept_terms(request: Request, seller: Annotated[Seller, Depends(require_seller)]) -> Response:
        body = await json_object(request)
        if body is None or body.get("accept") is not True:
            return error_response("Accept the terms of service to continue", 400)
        # Behind a reverse proxy run uvicorn with --proxy-headers (and --forwarded-allow-ips set to the
        # proxy) so this is the seller's real IP, which Stripe requires for the terms attestation.
        ip = request.client.host if request.client else ""
        if not ip:
            log.error("Terms not recorded: the client IP is unknown")
            return error_response("We couldn't determine your network address, so nothing was saved.", 500)
        user_agent = request.headers.get("user-agent", "")
        call_stripe(lambda: connect.accept_terms(seller.stripe_account_id, ip, user_agent, datetime.now(UTC)))
        return Response(status_code=204)

    @app.post("/api/onboarding/fields")
    async def submit_fields(request: Request, seller: Annotated[Seller, Depends(require_seller)]) -> Response:
        body = await json_object(request)
        if body is None:
            return error_response("Send a JSON object of field values", 400)
        params, errors = build_update({k: str(v) if v is not None else "" for k, v in body.items()})
        if errors:
            return JSONResponse({"errors": errors}, status_code=400)
        call_stripe(lambda: connect.update_fields(seller.stripe_account_id, params))
        return Response(status_code=204)

    @app.post("/api/onboarding/bank")
    async def add_bank(request: Request, seller: Annotated[Seller, Depends(require_seller)]) -> Response:
        body = await json_object(request)
        if body is None:
            return error_response("Send a JSON object with iban and holder", 400)
        errors: dict[str, str] = {}
        iban = ""
        try:
            iban = normalize_iban(str(body.get("iban") or ""))
        except ValueError as exc:
            errors["iban"] = str(exc)
        holder = str(body.get("holder") or "").strip()
        if not holder:
            errors["holder"] = "Enter the name on the bank account"
        if errors:
            return JSONResponse({"errors": errors}, status_code=400)
        last4 = call_stripe(lambda: connect.add_bank_account(seller.stripe_account_id, iban, holder))
        return JSONResponse({"last4": last4}, status_code=201)

    @app.post("/api/onboarding/documents")
    async def upload_documents(request: Request, seller: Annotated[Seller, Depends(require_seller)]) -> Response:
        form = await request.form()
        key = str(form.get("document") or "")
        if key not in DOCUMENTS:
            return error_response("Choose which document you are uploading", 400, "document")

        async def read(name: str) -> tuple[str, bytes] | None:
            f = form.get(name)
            if not isinstance(f, UploadFile) or not f.filename:
                return None
            if f.content_type not in UPLOAD_TYPES:  # checked before reading a byte
                raise StripeProblem(UPLOAD_ERROR, 400, name)
            content = await f.read(MAX_UPLOAD_BYTES + 1)  # never hold more than the limit in memory
            if not content:
                return None
            if len(content) > MAX_UPLOAD_BYTES:
                raise StripeProblem(UPLOAD_ERROR, 400, name)
            return (f.filename, content)

        front, back = await read("front"), await read("back")
        if front is None:
            return error_response("Add a photo of the front of your document", 400, "front")
        if back is None and DOCUMENTS[key] == "front_back":
            return error_response("Add a photo of the back of your document", 400, "back")
        call_stripe(lambda: connect.upload_document(seller.stripe_account_id, key, front, back))
        return Response(status_code=204)

    @app.get("/api/payouts")
    def payouts(seller: Annotated[Seller, Depends(require_seller)]) -> Response:
        status = call_stripe(lambda: connect.status(seller.stripe_account_id))
        if status.transfers != "active":
            return error_response("Payouts start once Stripe has verified you.", 409)
        return JSONResponse(call_stripe(lambda: connect.payouts_overview(seller.stripe_account_id)))

    @app.post("/api/payout-methods/card")
    async def add_card(request: Request, seller: Annotated[Seller, Depends(require_seller)]) -> Response:
        body = await json_object(request)
        token = body.get("token") if body else None
        if not isinstance(token, str) or not CARD_TOKEN.match(token):
            return error_response("Send the card token from Stripe.js", 400, "token")
        method = call_stripe(lambda: connect.add_payout_card(seller.stripe_account_id, token))
        return JSONResponse(method, status_code=201)

    @app.post("/api/payout-methods/{method_id}/default")
    def set_default(method_id: str, seller: Annotated[Seller, Depends(require_seller)]) -> Response:
        call_stripe(lambda: connect.set_default_payout_method(seller.stripe_account_id, method_id))
        return Response(status_code=204)

    @app.delete("/api/payout-methods/{method_id}")
    def remove_method(method_id: str, seller: Annotated[Seller, Depends(require_seller)]) -> Response:
        call_stripe(lambda: connect.remove_payout_method(seller.stripe_account_id, method_id))
        return Response(status_code=204)

    @app.post("/api/payouts/instant")
    async def instant_payout(request: Request, seller: Annotated[Seller, Depends(require_seller)]) -> Response:
        body = await json_object(request)
        if body is None:
            return error_response("Send a JSON object with destination and amount", 400)
        amount = body.get("amount")
        if not isinstance(amount, int) or isinstance(amount, bool) or amount <= 0:
            return error_response("Enter an amount in cents greater than zero", 400, "amount")
        destination = str(body.get("destination") or "")
        key = idempotency_key("payout", seller, request)
        result = call_stripe(lambda: connect.instant_payout(seller.stripe_account_id, destination, amount, key))
        return JSONResponse(result, status_code=201)

    @app.post("/api/test-payment")
    def test_payment(request: Request, seller: Annotated[Seller, Depends(require_seller)]) -> Response:
        if not settings.test_mode:
            return error_response("Not found", 404)
        key = idempotency_key("test-payment", seller, request)
        result = call_stripe(lambda: connect.create_test_payment(seller.stripe_account_id, key))
        return JSONResponse(result, status_code=201)

    @app.post("/api/billing/setup-intent")
    def billing_setup_intent(seller: Annotated[Seller, Depends(require_seller)]) -> Response:
        secret = call_stripe(lambda: connect.billing_setup_intent(seller.stripe_account_id))
        return JSONResponse({"client_secret": secret}, status_code=201)

    @app.get("/api/billing/cards")
    def billing_cards(seller: Annotated[Seller, Depends(require_seller)]) -> Response:
        return JSONResponse({"cards": call_stripe(lambda: connect.billing_cards(seller.stripe_account_id))})

    @app.post("/api/billing/cards/{pm_id}/default")
    def billing_default(pm_id: str, seller: Annotated[Seller, Depends(require_seller)]) -> Response:
        call_stripe(lambda: connect.set_default_billing_card(seller.stripe_account_id, pm_id))
        return Response(status_code=204)

    @app.delete("/api/billing/cards/{pm_id}")
    def billing_remove(pm_id: str, seller: Annotated[Seller, Depends(require_seller)]) -> Response:
        call_stripe(lambda: connect.remove_billing_card(seller.stripe_account_id, pm_id))
        return Response(status_code=204)

    @app.post("/api/billing/test-charge")
    def billing_test_charge(request: Request, seller: Annotated[Seller, Depends(require_seller)]) -> Response:
        if not settings.test_mode:
            return error_response("Not found", 404)
        key = idempotency_key("billing", seller, request)
        result = call_stripe(lambda: connect.test_charge(seller.stripe_account_id, key))
        return JSONResponse(result, status_code=201)

    @app.get("/api/profile")
    def profile(seller: Annotated[Seller, Depends(require_seller)]) -> Response:
        return JSONResponse({"values": call_stripe(lambda: connect.profile(seller.stripe_account_id))})

    if settings.serve_frontend:
        serve_frontend(app, Path(settings.serve_frontend))

    return app


def serve_frontend(app: FastAPI, dist: Path) -> None:
    """`make serve`: serve the built React app on the API's origin. Registered after every API route.

    Real files (``/assets/...``) are sent as they are; any other path gets ``index.html`` so the
    React router can handle it (``/payouts/step/terms`` on reload). Unknown ``/api/...`` paths stay a
    JSON 404 instead of returning the app.
    """
    root = dist.resolve()
    index = root / "index.html"
    if not index.is_file():
        raise RuntimeError(f"SERVE_FRONTEND={dist} has no index.html: run `make build` first")

    @app.get("/{path:path}", include_in_schema=False)
    def frontend(path: str) -> Response:
        if path == "api" or path.startswith("api/"):
            return error_response("Not found", 404)
        candidate = (root / path).resolve()
        if path and candidate.is_relative_to(root) and candidate.is_file():
            return FileResponse(candidate, media_type=ASSET_TYPES.get(candidate.suffix.lower()))
        return FileResponse(index, media_type="text/html")
