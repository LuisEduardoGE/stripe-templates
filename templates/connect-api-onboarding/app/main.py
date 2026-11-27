from __future__ import annotations

import logging
import uuid
from collections.abc import Callable
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import stripe
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from starlette.datastructures import UploadFile
from starlette.middleware.sessions import SessionMiddleware

from app.config import Settings
from app.connect import ConnectService, build_client
from app.requirements import plan_steps
from app.store import Seller, SellerStore
from app.validation import ValidationError, normalize_iban, parse_details

HERE = Path(__file__).parent
STEP_LABELS = {
    "details": "Personal details and website",
    "bank": "Bank account for payouts",
    "terms": "Accept Stripe's terms",
    "document": "Identity document",
}
MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # Stripe's limit for identity documents
UPLOAD_TYPES = {"image/png", "image/jpeg"}
log = logging.getLogger("connect_platform")
PRODUCT = {"name": "Handmade mug", "amount_cents": 2500}  # demo catalog: one product per seller
PLATFORM_ERROR = "Something is wrong with this platform's payment setup. Nothing was saved; please contact us."
OUTAGE = "Stripe can't be reached right now. Nothing was saved; please try again in a minute."

templates = Jinja2Templates(directory=HERE / "templates")
templates.env.filters["money"] = lambda cents: f"{cents / 100:,.2f}"


def origin_of(url: str) -> str:
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}".lower()


class StripeProblem(Exception):
    def __init__(self, message: str, status_code: int) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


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


def create_app(settings: Settings | None = None, stripe_client: Any = None) -> FastAPI:
    settings = settings or Settings.from_env()
    connect = ConnectService(
        stripe_client or build_client(settings.stripe_secret_key, settings.ca_bundle), settings.platform_fee_percent
    )
    store = SellerStore(settings.database_path)

    app = FastAPI(title="Stripe Connect: platform-hosted onboarding")
    app.add_middleware(
        SessionMiddleware,
        secret_key=settings.session_secret,
        same_site="lax",
        https_only=settings.base_url.startswith("https://"),
    )
    app.mount("/static", StaticFiles(directory=HERE / "static"), name="static")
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
                return PlainTextResponse("Cross-site request blocked", status_code=403)
        return await call_next(request)

    app.state.settings = settings
    app.state.connect = connect
    app.state.store = store

    def render(request: Request, name: str, status_code: int = 200, **ctx: Any) -> HTMLResponse:
        return templates.TemplateResponse(request, name, ctx, status_code=status_code)

    def current_seller(request: Request) -> Seller | None:
        seller_id = request.session.get("seller_id")
        return store.get(seller_id) if seller_id else None

    def to_signup() -> RedirectResponse:
        return RedirectResponse("/sellers/new", status_code=303)

    def to_dashboard() -> RedirectResponse:
        return RedirectResponse("/dashboard", status_code=303)

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    # --- sign-up --------------------------------------------------------------------------------

    @app.get("/sellers/new", response_class=HTMLResponse)
    def signup_form(request: Request) -> Response:
        return render(request, "signup.html", values={}, errors={})

    @app.post("/sellers/new", response_class=HTMLResponse)
    async def signup(request: Request) -> Response:
        form = await request.form()
        values = {k: str(form.get(k) or "").strip() for k in ("email", "display_name")}
        errors = {}
        if "@" not in values["email"]:
            errors["email"] = "Enter your email address"
        if not values["display_name"]:
            errors["display_name"] = "Enter the shop name buyers will see"
        if errors:
            return render(request, "signup.html", 400, values=values, errors=errors)
        try:
            account_id = call_stripe(lambda: connect.create_account(values["email"], values["display_name"]))
        except StripeProblem as p:
            return render(request, "signup.html", p.status_code, values=values, errors={}, error=p.message)
        seller = store.create(values["email"], values["display_name"], account_id)
        request.session["seller_id"] = seller.id
        return to_dashboard()

    # --- onboarding steps -----------------------------------------------------------------------

    @app.get("/onboarding/details", response_class=HTMLResponse)
    def details_form(request: Request) -> Response:
        if not current_seller(request):
            return to_signup()
        return render(request, "details.html", values={"country": "BE"}, errors={})

    @app.post("/onboarding/details", response_class=HTMLResponse)
    async def details(request: Request) -> Response:
        seller = current_seller(request)
        if not seller:
            return to_signup()
        values = {k: str(v) for k, v in (await request.form()).items()}
        try:
            d = parse_details(values, date.today())
            call_stripe(lambda: connect.update_details(seller.stripe_account_id, d))
        except ValidationError as exc:
            return render(request, "details.html", 400, values=values, errors=exc.errors)
        except StripeProblem as p:
            return render(request, "details.html", p.status_code, values=values, errors={}, error=p.message)
        return to_dashboard()

    @app.get("/onboarding/bank", response_class=HTMLResponse)
    def bank_form(request: Request) -> Response:
        if not current_seller(request):
            return to_signup()
        return render(request, "bank.html", values={}, errors={})

    @app.post("/onboarding/bank", response_class=HTMLResponse)
    async def bank(request: Request) -> Response:
        seller = current_seller(request)
        if not seller:
            return to_signup()
        form = await request.form()
        values = {"iban": str(form.get("iban") or ""), "holder": str(form.get("holder") or "").strip()}
        errors = {}
        try:
            iban = normalize_iban(values["iban"])
        except ValueError as exc:
            errors["iban"] = str(exc)
        if not values["holder"]:
            errors["holder"] = "Enter the name on the bank account"
        if errors:
            return render(request, "bank.html", 400, values=values, errors=errors)
        try:
            call_stripe(lambda: connect.add_bank_account(seller.stripe_account_id, iban, values["holder"]))
        except StripeProblem as p:
            return render(request, "bank.html", p.status_code, values=values, errors={}, error=p.message)
        return to_dashboard()

    @app.get("/onboarding/terms", response_class=HTMLResponse)
    def terms_form(request: Request) -> Response:
        if not current_seller(request):
            return to_signup()
        return render(request, "terms.html")

    @app.post("/onboarding/terms", response_class=HTMLResponse)
    async def terms(request: Request) -> Response:
        seller = current_seller(request)
        if not seller:
            return to_signup()
        if (await request.form()).get("accept") != "yes":
            return render(request, "terms.html", 400, error="Tick the box to accept the agreements")
        # Stripe needs the IP and browser of the person who accepted. Behind a proxy, run uvicorn with
        # --proxy-headers so request.client is the seller, not the proxy.
        ip = request.client.host if request.client else ""
        ua = request.headers.get("user-agent", "")
        try:
            call_stripe(lambda: connect.accept_terms(seller.stripe_account_id, ip, ua, datetime.now(UTC)))
        except StripeProblem as p:
            return render(request, "terms.html", p.status_code, error=p.message)
        return to_dashboard()

    @app.get("/onboarding/document", response_class=HTMLResponse)
    def document_form(request: Request) -> Response:
        if not current_seller(request):
            return to_signup()
        return render(request, "document.html")

    @app.post("/onboarding/document", response_class=HTMLResponse)
    async def document(request: Request) -> Response:
        seller = current_seller(request)
        if not seller:
            return to_signup()
        form = await request.form()

        async def read(name: str) -> tuple[str, bytes] | None:
            f = form.get(name)
            if not isinstance(f, UploadFile) or not f.filename:
                return None
            if f.content_type not in UPLOAD_TYPES:
                raise ValueError("Upload a PNG or JPEG photo of 10 MB or less")
            content = await f.read(MAX_UPLOAD_BYTES + 1)  # never hold more than the limit in memory
            if not content:
                return None
            if len(content) > MAX_UPLOAD_BYTES:
                raise ValueError("Upload a PNG or JPEG photo of 10 MB or less")
            return (f.filename, content)

        try:
            front, back = await read("front"), await read("back")
        except ValueError as exc:
            return render(request, "document.html", 400, error=str(exc))
        if front is None:
            return render(request, "document.html", 400, error="Add a photo of the front of your ID")
        try:
            call_stripe(lambda: connect.upload_document(seller.stripe_account_id, front, back))
        except StripeProblem as p:
            return render(request, "document.html", p.status_code, error=p.message)
        return to_dashboard()

    # --- seller dashboard -----------------------------------------------------------------------

    @app.get("/dashboard", response_class=HTMLResponse)
    def dashboard(request: Request) -> Response:
        seller = current_seller(request)
        if not seller:
            return to_signup()
        try:
            status = call_stripe(lambda: connect.status(seller.stripe_account_id))
            plan = plan_steps(status.requirements)
            balance = (
                call_stripe(lambda: connect.balance(seller.stripe_account_id)) if status.transfers == "active" else None
            )
        except StripeProblem as p:
            return render(request, "error.html", p.status_code, error=p.message)
        return render(
            request,
            "dashboard.html",
            seller=seller,
            plan=plan,
            labels=STEP_LABELS,
            transfers=status.transfers,
            balance=balance,
            ready=not plan.steps and not plan.unknown and status.transfers == "active",
        )

    @app.post("/dashboard/verify-with-stripe")
    def verify_with_stripe(request: Request) -> Response:
        seller = current_seller(request)
        if not seller:
            return to_signup()
        back = f"{settings.base_url}/dashboard"
        try:
            url = call_stripe(lambda: connect.remediation_link(seller.stripe_account_id, back, back))
        except StripeProblem as p:
            return render(request, "error.html", p.status_code, error=p.message)
        return RedirectResponse(url, status_code=303)

    # --- buyer side -----------------------------------------------------------------------------

    def can_sell(seller: Seller) -> bool:
        return call_stripe(lambda: connect.status(seller.stripe_account_id)).transfers == "active"

    def shop_seller(seller_id: int) -> Seller:
        seller = store.get(seller_id)
        if seller is None:
            raise HTTPException(status_code=404, detail="No such shop")
        return seller

    @app.get("/", response_class=HTMLResponse)
    def home(request: Request) -> Response:
        # One Stripe call per seller keeps the demo simple; a real platform would cache the capability
        # status from webhooks (v2.core.account[configuration.recipient].capability_status_updated).
        sellers = []
        for s in store.list():
            try:
                if can_sell(s):
                    sellers.append(s)
            except StripeProblem as p:
                if p.status_code != 400:  # Stripe down or misconfigured: no seller can be checked
                    return render(request, "error.html", p.status_code, error=p.message)
                log.warning("Hiding seller %s from the shop list: %s", s.id, p.message)  # e.g. account deleted
        return render(request, "home.html", sellers=sellers, product=PRODUCT)

    @app.get("/shop/{seller_id}", response_class=HTMLResponse)
    def shop(request: Request, seller_id: int) -> Response:
        seller = shop_seller(seller_id)
        try:
            if not can_sell(seller):
                return render(request, "error.html", 409, error=f"{seller.display_name} isn't ready to sell yet.")
        except StripeProblem as p:
            return render(request, "error.html", p.status_code, error=p.message)
        return render(
            request, "shop.html", seller=seller, product=PRODUCT, publishable_key=settings.stripe_publishable_key
        )

    @app.post("/shop/{seller_id}/pay")
    def pay(seller_id: int, idempotency_key: str | None = Header(default=None)) -> Response:
        seller = shop_seller(seller_id)
        try:
            if not can_sell(seller):
                return JSONResponse({"error": "This seller can't receive payments yet"}, status_code=409)
            secret = call_stripe(
                lambda: connect.create_payment(
                    seller.stripe_account_id, PRODUCT["amount_cents"], idempotency_key or uuid.uuid4().hex
                )
            )
        except StripeProblem as p:
            return JSONResponse({"error": p.message}, status_code=p.status_code)
        return JSONResponse({"client_secret": secret})

    @app.get("/shop/{seller_id}/done", response_class=HTMLResponse)
    def done(request: Request, seller_id: int, payment_intent: str = "") -> Response:
        seller = shop_seller(seller_id)
        if not payment_intent.startswith("pi_"):
            raise HTTPException(status_code=404, detail="Unknown payment")
        try:
            status = call_stripe(lambda: connect.payment_status(payment_intent))
        except StripeProblem as p:
            return render(request, "error.html", p.status_code, error=p.message)
        # The redirect URL is not proof of payment; only the PaymentIntent's status is.
        return render(request, "done.html", seller=seller, paid=status == "succeeded", status=status)

    return app
