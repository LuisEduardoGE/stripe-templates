import type {
  BankInput,
  BillingCard,
  DocumentsInput,
  InstantPayout,
  InstantPayoutInput,
  Me,
  PayoutMethod,
  PayoutsOverview,
  Profile,
  Seller,
  SignupInput,
  TestCharge,
  TestPayment,
} from "./types";

const UNREADABLE = "Something went wrong. Please try again in a minute.";

/** Any non-2xx answer. `fieldErrors` maps a field name to the message to show under its input. */
export class ApiError extends Error {
  readonly status: number;
  readonly fieldErrors: Record<string, string>;

  constructor(status: number, message: string, fieldErrors: Record<string, string> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

function newIdempotencyKey(): string {
  return globalThis.crypto.randomUUID();
}

export interface Api {
  signup(input: SignupInput): Promise<{ seller: Seller }>;
  me(): Promise<Me>;
  acceptTerms(): Promise<void>;
  submitFields(values: Record<string, string>): Promise<void>;
  addBank(input: BankInput): Promise<{ last4: string }>;
  uploadDocuments(input: DocumentsInput): Promise<void>;
  payouts(): Promise<PayoutsOverview>;
  addPayoutCard(token: string): Promise<PayoutMethod>;
  setDefaultPayoutMethod(id: string): Promise<void>;
  removePayoutMethod(id: string): Promise<void>;
  /** Pass the same key when retrying one payout, so Stripe never pays it twice. */
  instantPayout(input: InstantPayoutInput, idempotencyKey?: string): Promise<InstantPayout>;
  testPayment(idempotencyKey?: string): Promise<TestPayment>;
  /** The SetupIntent client secret for the Payment Element. */
  billingSetupIntent(): Promise<string>;
  billingCards(): Promise<BillingCard[]>;
  setDefaultBillingCard(id: string): Promise<void>;
  removeBillingCard(id: string): Promise<void>;
  billingTestCharge(idempotencyKey?: string): Promise<TestCharge>;
  profile(): Promise<Profile>;
}

type Body = { json: unknown } | { form: FormData } | undefined;

/**
 * Typed client for the platform API. `baseUrl` is injectable so the feature can live under another
 * app's API prefix; `onUnauthorized` runs once per 401 (session lost), e.g. to route to sign-up.
 * Requests are never retried here. Create it once (module scope or `useMemo`): hooks such as `useMe`
 * refetch whenever the `api` object they receive changes.
 */
export function createApi(baseUrl = "/api", onUnauthorized: () => void): Api {
  const base = baseUrl.replace(/\/+$/, "");

  async function request<T>(method: string, path: string, body?: Body, extraHeaders?: HeadersInit): Promise<T> {
    const headers = new Headers(extraHeaders);
    headers.set("Accept", "application/json");
    let payload: BodyInit | undefined;
    if (body && "json" in body) {
      headers.set("Content-Type", "application/json");
      payload = JSON.stringify(body.json);
    } else if (body && "form" in body) {
      payload = body.form; // the browser sets the multipart boundary
    } else if (method !== "GET") {
      headers.set("Content-Type", "application/json");
    }
    const response = await fetch(`${base}${path}`, { method, headers, body: payload, credentials: "same-origin" });
    if (response.status === 204) return undefined as T;
    const data: unknown = await response.json().catch(() => undefined);
    if (response.ok) return data as T;
    if (response.status === 401) onUnauthorized();
    throw toError(response.status, data);
  }

  const id = encodeURIComponent;
  const withKey = (key: string | undefined) => ({ "Idempotency-Key": key ?? newIdempotencyKey() });

  return {
    signup: (input) => request("POST", "/sellers", { json: input }),
    me: () => request("GET", "/me"),
    acceptTerms: () => request("POST", "/onboarding/terms", { json: { accept: true } }),
    submitFields: (values) => request("POST", "/onboarding/fields", { json: values }),
    addBank: (input) => request("POST", "/onboarding/bank", { json: input }),
    uploadDocuments: ({ document, front, back }) => {
      const form = new FormData();
      form.set("document", document);
      form.set("front", front);
      if (back) form.set("back", back);
      return request("POST", "/onboarding/documents", { form });
    },
    payouts: () => request("GET", "/payouts"),
    addPayoutCard: (token) => request("POST", "/payout-methods/card", { json: { token } }),
    setDefaultPayoutMethod: (methodId) => request("POST", `/payout-methods/${id(methodId)}/default`),
    removePayoutMethod: (methodId) => request("DELETE", `/payout-methods/${id(methodId)}`),
    instantPayout: (input, key) => request("POST", "/payouts/instant", { json: input }, withKey(key)),
    testPayment: (key) => request("POST", "/test-payment", undefined, withKey(key)),
    billingSetupIntent: async () =>
      (await request<{ client_secret: string }>("POST", "/billing/setup-intent")).client_secret,
    billingCards: async () => (await request<{ cards: BillingCard[] }>("GET", "/billing/cards")).cards,
    setDefaultBillingCard: (pmId) => request("POST", `/billing/cards/${id(pmId)}/default`),
    removeBillingCard: (pmId) => request("DELETE", `/billing/cards/${id(pmId)}`),
    billingTestCharge: (key) => request("POST", "/billing/test-charge", undefined, withKey(key)),
    profile: async () => (await request<{ values: Profile }>("GET", "/profile")).values,
  };
}

function toError(status: number, data: unknown): ApiError {
  if (data && typeof data === "object") {
    const body = data as { error?: unknown; errors?: unknown };
    if (body.errors && typeof body.errors === "object") {
      const fieldErrors = Object.fromEntries(
        Object.entries(body.errors as Record<string, unknown>).map(([k, v]) => [k, String(v)]),
      );
      return new ApiError(status, Object.values(fieldErrors)[0] ?? "Check the highlighted fields", fieldErrors);
    }
    if (typeof body.error === "string") return new ApiError(status, body.error);
  }
  return new ApiError(status, UNREADABLE);
}
