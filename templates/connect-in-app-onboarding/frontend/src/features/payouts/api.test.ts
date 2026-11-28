import { describe, expect, it, vi } from "vitest";
import { ApiError, createApi } from "./api";

function jsonResponse(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
  });
}

function stubFetch(...responses: Response[]) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const r of responses) fetchMock.mockResolvedValueOnce(r);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("createApi", () => {
  it("calls onUnauthorized once on a 401 and rejects without retrying", async () => {
    const fetchMock = stubFetch(jsonResponse(401, { error: "Not signed in" }));
    const onUnauthorized = vi.fn();
    const api = createApi("/api", onUnauthorized);

    const err = await api.me().catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 401, message: "Not signed in" });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("turns a 400 {errors} body into ApiError.fieldErrors", async () => {
    stubFetch(jsonResponse(400, { errors: { "identity.individual.phone": "Enter the number with its country code" } }));
    const api = createApi("/api", vi.fn());

    const err = await api.submitFields({ "identity.individual.phone": "123" }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(400);
    expect((err as ApiError).fieldErrors).toEqual({
      "identity.individual.phone": "Enter the number with its country code",
    });
  });

  it("keeps the message of a plain {error} body and leaves fieldErrors empty", async () => {
    stubFetch(jsonResponse(409, { error: "Choose another default payout method first." }));
    const api = createApi("/api", vi.fn());

    const err = (await api.removePayoutMethod("ba_1").catch((e: unknown) => e)) as ApiError;

    expect(err.status).toBe(409);
    expect(err.message).toBe("Choose another default payout method first.");
    expect(err.fieldErrors).toEqual({});
  });

  it("sends JSON with same-origin credentials on non-GET requests", async () => {
    const fetchMock = stubFetch(jsonResponse(201, { seller: { id: 1, email: "a@b.c", display_name: "Shop" } }));
    const api = createApi("/api", vi.fn());

    const result = await api.signup({ email: "a@b.c", display_name: "Shop" });

    expect(result.seller.display_name).toBe("Shop");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/sellers");
    expect(init?.method).toBe("POST");
    expect(init?.credentials).toBe("same-origin");
    expect(new Headers(init?.headers).get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init?.body))).toEqual({ email: "a@b.c", display_name: "Shop" });
  });

  it("uses the injected base URL, escapes ids and returns undefined for 204", async () => {
    const fetchMock = stubFetch(jsonResponse(204));
    const api = createApi("https://platform.example/api", vi.fn());

    await expect(api.setDefaultBillingCard("pm/1")).resolves.toBeUndefined();

    expect(fetchMock.mock.calls[0][0]).toBe("https://platform.example/api/billing/cards/pm%2F1/default");
  });

  it("sends an Idempotency-Key with an instant payout", async () => {
    const fetchMock = stubFetch(jsonResponse(201, { id: "po_1", amount: 500, status: "pending", arrival_date: 1 }));
    const api = createApi("/api", vi.fn());

    await api.instantPayout({ destination: "card_1", amount: 500 }, "key-1");

    const init = fetchMock.mock.calls[0][1];
    expect(new Headers(init?.headers).get("Idempotency-Key")).toBe("key-1");
    expect(JSON.parse(String(init?.body))).toEqual({ destination: "card_1", amount: 500 });
  });

  it("unwraps list endpoints", async () => {
    stubFetch(
      jsonResponse(200, { cards: [{ id: "pm_1", brand: "visa", last4: "4242", exp_month: 1, exp_year: 2030, default: true }] }),
      jsonResponse(200, { values: { "identity.individual.given_name": "Jenny" } }),
      jsonResponse(201, { client_secret: "seti_1_secret_x" }),
    );
    const api = createApi("/api", vi.fn());

    expect((await api.billingCards())[0].last4).toBe("4242");
    expect(await api.profile()).toEqual({ "identity.individual.given_name": "Jenny" });
    expect(await api.billingSetupIntent()).toBe("seti_1_secret_x");
  });

  it("uploads documents as multipart without forcing a JSON content type", async () => {
    const fetchMock = stubFetch(jsonResponse(204));
    const api = createApi("/api", vi.fn());
    const front = new File(["x"], "front.png", { type: "image/png" });

    await api.uploadDocuments({ document: "passport", front });

    const init = fetchMock.mock.calls[0][1];
    expect(init?.body).toBeInstanceOf(FormData);
    expect((init?.body as FormData).get("document")).toBe("passport");
    expect(new Headers(init?.headers).get("Content-Type")).toBeNull();
    expect(init?.credentials).toBe("same-origin");
  });

  it("gives a readable error when the response is not JSON", async () => {
    stubFetch(new Response("Bad gateway", { status: 502 }));
    const api = createApi("/api", vi.fn());

    const err = (await api.me().catch((e: unknown) => e)) as ApiError;

    expect(err.status).toBe(502);
    expect(err.message).toMatch(/try again/i);
  });
});
