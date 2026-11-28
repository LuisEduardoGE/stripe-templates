import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, createApi } from "./api";
import { PayoutMethods } from "./PayoutMethods";
import { cardElement, fakeStripe, resetStripeMocks } from "./stripeTestUtils";
import { debitCard, iban, json, makeMe, makeOverview } from "./testUtils";

vi.mock("@stripe/react-stripe-js", async () => (await import("./stripeTestUtils")).reactStripeMock);
vi.mock("@stripe/stripe-js", async () => (await import("./stripeTestUtils")).stripeJsMock);

const ready = makeMe({ ready: true, transfers: "active" });

function fakeApi(overrides: Partial<Parameters<typeof PayoutMethods>[0]["api"]> = {}) {
  return {
    me: vi.fn().mockResolvedValue(ready),
    payouts: vi.fn().mockResolvedValue(makeOverview()),
    addPayoutCard: vi.fn(),
    setDefaultPayoutMethod: vi.fn().mockResolvedValue(undefined),
    removePayoutMethod: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

const rowFor = (last4: string) => screen.getByText(new RegExp(`•••• ${last4}`)).closest("li") as HTMLElement;

describe("PayoutMethods", () => {
  beforeEach(resetStripeMocks);

  it("lists the IBAN and cards with their last 4 digits and a Default badge", async () => {
    render(<PayoutMethods api={fakeApi()} />);
    expect(await screen.findByText(/Bank account •••• 3000/)).toBeInTheDocument();
    expect(screen.getByText(/Visa debit card •••• 5556/)).toBeInTheDocument();
    expect(within(rowFor("3000")).getByText("Default")).toBeInTheDocument();
    expect(within(rowFor("5556")).queryByText("Default")).not.toBeInTheDocument();
    expect(
      screen.getByText("Debit cards receive instant payouts only; your bank account receives the regular ones."),
    ).toBeInTheDocument();
  });

  it("adds a debit card by sending only the Stripe token", async () => {
    const user = userEvent.setup();
    const calls: { url: string; method: string; body: string | null }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        calls.push({ url, method, body: typeof init?.body === "string" ? init.body : null });
        if (url === "/api/me") return json(200, ready);
        if (url === "/api/payouts") return json(200, makeOverview());
        if (url === "/api/payout-methods/card") return json(201, { ...debitCard, id: "card_2", last4: "4444" });
        return json(404, { error: "Not found" });
      }),
    );
    fakeStripe.createToken.mockResolvedValue({ token: { id: "tok_visa_debit", card: { last4: "5556" } } });
    const api = createApi("/api", vi.fn());

    render(<PayoutMethods api={api} />);
    await screen.findByText(/Bank account •••• 3000/);
    await user.click(screen.getByRole("button", { name: "Add debit card" }));

    await vi.waitFor(() => expect(calls.some((c) => c.url === "/api/payout-methods/card")).toBe(true));
    expect(fakeStripe.createToken).toHaveBeenCalledWith(cardElement, { currency: "eur" });
    const post = calls.find((c) => c.url === "/api/payout-methods/card")!;
    expect(post.method).toBe("POST");
    expect(JSON.parse(post.body!)).toEqual({ token: "tok_visa_debit" });
    for (const c of calls) expect(c.body ?? "").not.toMatch(/\d{12,}/); // no card number anywhere
    // The list reloads after the card is added.
    await vi.waitFor(() => expect(calls.filter((c) => c.url === "/api/payouts")).toHaveLength(2));
  });

  it.each([
    [true, "Visa debit card •••• 4444 added. It receives instant payouts."],
    [false, "Visa debit card •••• 4444 added."],
  ])("says the new card receives instant payouts only when Stripe says so (instant: %s)", async (instant, text) => {
    const user = userEvent.setup();
    fakeStripe.createToken.mockResolvedValue({ token: { id: "tok_visa_debit", card: { last4: "4444" } } });
    const addPayoutCard = vi.fn().mockResolvedValue({ ...debitCard, id: "card_2", last4: "4444", instant });
    render(<PayoutMethods api={fakeApi({ addPayoutCard })} />);
    await screen.findByText(/Bank account •••• 3000/);
    await user.click(screen.getByRole("button", { name: "Add debit card" }));
    expect(await screen.findByText(/•••• 4444 added/)).toHaveTextContent(new RegExp(`^${text.replace(/\./g, "\\.")}$`));
  });

  it("shows Stripe.js's message when the card can't be tokenized", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    fakeStripe.createToken.mockResolvedValue({ error: { message: "Your card number is incomplete." } });
    render(<PayoutMethods api={api} />);
    await user.click(await screen.findByRole("button", { name: "Add debit card" }));
    expect(await screen.findByText("Your card number is incomplete.")).toBeInTheDocument();
    expect(api.addPayoutCard).not.toHaveBeenCalled();
  });

  it("disables Remove for the default method", async () => {
    render(<PayoutMethods api={fakeApi()} />);
    await screen.findByText(/Bank account •••• 3000/);
    expect(within(rowFor("3000")).getByRole("button", { name: /remove/i })).toBeDisabled();
    expect(within(rowFor("5556")).getByRole("button", { name: /remove/i })).toBeEnabled();
  });

  it("shows the 409 message when removing what Stripe still treats as the default", async () => {
    const user = userEvent.setup();
    const removePayoutMethod = vi
      .fn()
      .mockRejectedValue(new ApiError(409, "Choose another default payout method first."));
    render(<PayoutMethods api={fakeApi({ removePayoutMethod })} />);
    await screen.findByText(/Bank account •••• 3000/);
    await user.click(within(rowFor("5556")).getByRole("button", { name: /remove/i }));
    expect(await screen.findByText("Choose another default payout method first.")).toBeInTheDocument();
    expect(removePayoutMethod).toHaveBeenCalledWith("card_1");
  });

  it("Make default calls the default route, disabled while in flight, then reloads", async () => {
    const user = userEvent.setup();
    let finish: () => void = () => {};
    const setDefaultPayoutMethod = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const secondIban = { ...iban, id: "ba_2", last4: "0000", default: false };
    const api = fakeApi({
      setDefaultPayoutMethod,
      payouts: vi.fn().mockResolvedValue(makeOverview({ methods: [iban, secondIban, debitCard] })),
    });
    render(<PayoutMethods api={api} />);
    await screen.findByText(/Bank account •••• 3000/);
    expect(within(rowFor("3000")).queryByRole("button", { name: /make default/i })).not.toBeInTheDocument();
    const button = within(rowFor("0000")).getByRole("button", { name: /make default/i });
    await user.click(button);
    expect(setDefaultPayoutMethod).toHaveBeenCalledWith("ba_2");
    expect(button).toBeDisabled();
    finish();
    await vi.waitFor(() => expect(api.payouts).toHaveBeenCalledTimes(2));
  });

  it("never offers Make default for a debit card, which takes instant payouts only", async () => {
    render(<PayoutMethods api={fakeApi()} />);
    await screen.findByText(/Bank account •••• 3000/);
    expect(within(rowFor("5556")).queryByRole("button", { name: /make default/i })).not.toBeInTheDocument();
    expect(within(rowFor("5556")).getByRole("button", { name: /remove/i })).toBeEnabled();
  });

  it("explains, without an error, that payout methods wait for verification", async () => {
    const payouts = vi.fn().mockRejectedValue(new ApiError(409, "Payouts start once Stripe has verified you."));
    render(<PayoutMethods api={fakeApi({ payouts, me: vi.fn().mockResolvedValue(makeMe()) })} />);
    expect(await screen.findByRole("status")).toHaveTextContent("Payouts start once Stripe has verified you.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add debit card" })).not.toBeInTheDocument();
  });
});
