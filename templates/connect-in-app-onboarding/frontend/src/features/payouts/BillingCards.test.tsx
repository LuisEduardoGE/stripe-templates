import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { BillingCards } from "./BillingCards";
import { elementsProps, fakeElements, fakeStripe, resetStripeMocks } from "./stripeTestUtils";
import { makeMe } from "./testUtils";
import type { BillingCard } from "./types";

vi.mock("@stripe/react-stripe-js", async () => (await import("./stripeTestUtils")).reactStripeMock);
vi.mock("@stripe/stripe-js", async () => (await import("./stripeTestUtils")).stripeJsMock);

const visa: BillingCard = { id: "pm_1", brand: "visa", last4: "4242", exp_month: 4, exp_year: 2030, default: true };
const master: BillingCard = {
  id: "pm_2",
  brand: "mastercard",
  last4: "4444",
  exp_month: 12,
  exp_year: 2031,
  default: false,
};

function fakeApi(overrides: Record<string, unknown> = {}) {
  return {
    me: vi.fn().mockResolvedValue(makeMe({ ready: true, test_mode: true })),
    billingSetupIntent: vi.fn().mockResolvedValue("seti_1_secret_abc"),
    billingCards: vi.fn().mockResolvedValue([visa, master]),
    setDefaultBillingCard: vi.fn().mockResolvedValue(undefined),
    removeBillingCard: vi.fn().mockResolvedValue(undefined),
    billingTestCharge: vi.fn().mockResolvedValue({ payment_intent: "pi_1", amount: 990, status: "succeeded" }),
    ...overrides,
  };
}

const rowFor = (last4: string) => screen.getByText(new RegExp(`•••• ${last4}`)).closest("li") as HTMLElement;

describe("BillingCards", () => {
  beforeEach(resetStripeMocks);

  it("lists saved cards with brand, last 4, expiry and the default", async () => {
    render(<BillingCards api={fakeApi()} />);
    expect(await screen.findByText(/Visa •••• 4242/)).toBeInTheDocument();
    expect(within(rowFor("4242")).getByText("Expires 04/2030")).toBeInTheDocument();
    expect(within(rowFor("4242")).getByText("Default")).toBeInTheDocument();
    expect(screen.getByText(/Mastercard •••• 4444/)).toBeInTheDocument();
  });

  it("adds a card: setup intent, confirmSetup with redirect if_required, then refreshes the list", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    fakeStripe.confirmSetup.mockResolvedValue({ setupIntent: { id: "seti_1", status: "succeeded" } });
    render(<BillingCards api={api} />);
    await screen.findByText(/Visa •••• 4242/);

    await user.click(screen.getByRole("button", { name: "Add a card" }));
    expect(api.billingSetupIntent).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId("payment-element")).toBeInTheDocument();
    expect(elementsProps.at(-1)?.options).toEqual({ clientSecret: "seti_1_secret_abc" });

    await user.click(screen.getByRole("button", { name: "Save card" }));
    expect(fakeStripe.confirmSetup).toHaveBeenCalledWith({ elements: fakeElements, redirect: "if_required" });
    await vi.waitFor(() => expect(api.billingCards).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("payment-element")).not.toBeInTheDocument();
  });

  it("shows Stripe's message when the card is declined and keeps the form open", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    fakeStripe.confirmSetup.mockResolvedValue({ error: { message: "Your card was declined." } });
    render(<BillingCards api={api} />);
    await user.click(await screen.findByRole("button", { name: "Add a card" }));
    await user.click(await screen.findByRole("button", { name: "Save card" }));
    expect(await screen.findByText("Your card was declined.")).toBeInTheDocument();
    expect(screen.getByTestId("payment-element")).toBeInTheDocument();
    expect(api.billingCards).toHaveBeenCalledTimes(1);
  });

  it("blocks removing the default card and shows the 409 if Stripe still says so", async () => {
    const user = userEvent.setup();
    const removeBillingCard = vi.fn().mockRejectedValue(new ApiError(409, "Choose another default card first."));
    render(<BillingCards api={fakeApi({ removeBillingCard })} />);
    await screen.findByText(/Visa •••• 4242/);
    expect(within(rowFor("4242")).getByRole("button", { name: /remove/i })).toBeDisabled();
    await user.click(within(rowFor("4444")).getByRole("button", { name: /remove/i }));
    expect(await screen.findByText("Choose another default card first.")).toBeInTheDocument();
  });

  it("makes a card the default", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    render(<BillingCards api={api} />);
    await screen.findByText(/Visa •••• 4242/);
    await user.click(within(rowFor("4444")).getByRole("button", { name: /make default/i }));
    expect(api.setDefaultBillingCard).toHaveBeenCalledWith("pm_2");
    await vi.waitFor(() => expect(api.billingCards).toHaveBeenCalledTimes(2));
  });

  it("offers Charge test fee in test mode and shows the result", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    render(<BillingCards api={api} />);
    await user.click(await screen.findByRole("button", { name: "Charge test fee" }));
    expect(api.billingTestCharge).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Charged €9.90/)).toHaveTextContent("succeeded");
  });

  it("hides Charge test fee outside test mode", async () => {
    render(<BillingCards api={fakeApi({ me: vi.fn().mockResolvedValue(makeMe({ test_mode: false })) })} />);
    await screen.findByText(/Visa •••• 4242/);
    expect(screen.queryByRole("button", { name: "Charge test fee" })).not.toBeInTheDocument();
  });
});
