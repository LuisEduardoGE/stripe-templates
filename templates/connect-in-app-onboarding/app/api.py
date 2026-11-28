"""JSON API for the platform. The React front end is its only client."""

from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Annotated, Any
from urllib.parse import urlsplit

import stripe
from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse, Response
from starlette.middleware.sessions import SessionMiddleware

from app.config import Settings
from app.store import Seller, SellerStore
from app.stripe_service import ConnectService, build_client

log = logging.getLogger("connect_platform")
PLATFORM_ERROR = "Something is wrong with this platform's payment setup. Nothing was saved; please contact us."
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
    except stripe.InvalidRequestError as exc:
        # Stripe rejected a value (e.g. "Invalid URL."): the seller can fix it, so show Stripe's words.
        raise StripeProblem(exc.user_message or str(exc), 400) from exc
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
        return {"seller": seller_json(seller)}

    return app
