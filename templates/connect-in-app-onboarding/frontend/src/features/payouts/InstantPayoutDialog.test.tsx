import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "./api";
import { InstantPayoutDialog } from "./InstantPayoutDialog";
import { debitCard } from "./testUtils";
import type { InstantPayout } from "./types";

async function open(api: Pick<Api, "instantPayout">, instantAvailable = 1234) {
  const user = userEvent.setup();
  const onPaid = vi.fn();
  render(<InstantPayoutDialog api={api} cards={[debitCard]} instantAvailable={instantAvailable} onPaid={onPaid} />);
  await user.click(screen.getByRole("button", { name: "Pay out now" }));
  const dialog = await screen.findByRole("dialog");
  return { user, dialog, onPaid };
}

const amountIn = (dialog: HTMLElement) => within(dialog).getByLabelText("Amount (EUR)");
const confirmIn = (dialog: HTMLElement) => within(dialog).getByRole("button", { name: /confirm payout/i });

describe("InstantPayoutDialog", () => {
  it("warns about Stripe's instant-payout fee before confirming, linking the pricing page", async () => {
    const { dialog } = await open({ instantPayout: vi.fn() });
    expect(dialog).toHaveTextContent(/Stripe charges a fee for instant payouts/);
    const link = within(dialog).getByRole("link", { name: /stripe's pricing/i });
    expect(link).toHaveAttribute("href", "https://stripe.com/pricing#connect");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(dialog).toHaveTextContent("€12.34 available for instant payout");
    expect(within(dialog).getByText(/Visa debit card •••• 5556/)).toBeInTheDocument();
  });

  it("caps the amount at instant_available", async () => {
    const instantPayout = vi.fn();
    const { user, dialog } = await open({ instantPayout });
    const amount = amountIn(dialog);
    expect(amount).toHaveAttribute("max", "12.34");
    expect(amount).toHaveValue(12.34);
    await user.clear(amount);
    await user.type(amount, "12.35");
    await user.click(confirmIn(dialog));
    expect(await within(dialog).findByText("You can pay out at most €12.34 now")).toBeInTheDocument();
    expect(instantPayout).not.toHaveBeenCalled();
  });

  it("shows Stripe's 400 message in the dialog and does not retry by itself", async () => {
    const instantPayout = vi
      .fn()
      .mockRejectedValue(new ApiError(400, "Instant payouts are not enabled for this platform."));
    const { user, dialog } = await open({ instantPayout });
    await user.click(confirmIn(dialog));
    expect(await within(dialog).findByText("Instant payouts are not enabled for this platform.")).toBeInTheDocument();
    expect(instantPayout).toHaveBeenCalledTimes(1);
    expect(confirmIn(dialog)).toBeEnabled();
  });

  it("reuses the idempotency key for the same amount and card, and makes a new one when the amount changes", async () => {
    const instantPayout = vi
      .fn<Api["instantPayout"]>()
      .mockRejectedValue(new ApiError(502, "Stripe could not be reached. Try again."));
    const { user, dialog } = await open({ instantPayout });
    await user.click(confirmIn(dialog));
    await within(dialog).findByText("Stripe could not be reached. Try again.");
    await user.click(confirmIn(dialog));
    await vi.waitFor(() => expect(instantPayout).toHaveBeenCalledTimes(2));
    const [first, second] = instantPayout.mock.calls;
    expect(first[0]).toEqual({ destination: "card_1", amount: 1234 });
    expect(second[1]).toBe(first[1]);
    expect(typeof first[1]).toBe("string");

    await user.clear(amountIn(dialog));
    await user.type(amountIn(dialog), "10");
    await user.click(confirmIn(dialog));
    await vi.waitFor(() => expect(instantPayout).toHaveBeenCalledTimes(3));
    const third = instantPayout.mock.calls[2];
    expect(third[0]).toEqual({ destination: "card_1", amount: 1000 });
    expect(third[1]).not.toBe(first[1]);

    // Back to the first amount: that attempt may have reached Stripe, so its key comes back.
    await user.clear(amountIn(dialog));
    await user.type(amountIn(dialog), "12.34");
    await user.click(confirmIn(dialog));
    await vi.waitFor(() => expect(instantPayout).toHaveBeenCalledTimes(4));
    expect(instantPayout.mock.calls[3][1]).toBe(first[1]);
  });

  it("uses a fresh key after the dialog is closed and opened again", async () => {
    const instantPayout = vi.fn<Api["instantPayout"]>().mockRejectedValue(new ApiError(502, "Try again."));
    const { user, dialog } = await open({ instantPayout });
    await user.click(confirmIn(dialog));
    await within(dialog).findByText("Try again.");
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Pay out now" }));
    await user.click(confirmIn(await screen.findByRole("dialog")));
    await vi.waitFor(() => expect(instantPayout).toHaveBeenCalledTimes(2));
    expect(instantPayout.mock.calls[1][1]).not.toBe(instantPayout.mock.calls[0][1]);
  });

  it("disables Confirm while the payout is in flight", async () => {
    let finish: (v: InstantPayout) => void = () => {};
    const instantPayout = vi.fn<Api["instantPayout"]>(() => new Promise((resolve) => (finish = resolve)));
    const { user, dialog } = await open({ instantPayout });
    await user.click(confirmIn(dialog));
    expect(within(dialog).getByRole("button", { name: /paying out/i })).toBeDisabled();
    finish({ id: "po_1", amount: 1234, status: "pending", arrival_date: null });
    expect(await within(dialog).findByText(/po_1/)).toBeInTheDocument();
  });

  it("shows the payout id, status and Stripe's fee when it returns one", async () => {
    const instantPayout = vi
      .fn<Api["instantPayout"]>()
      .mockResolvedValue({ id: "po_123", amount: 1234, status: "in_transit", arrival_date: 1764288000, fee: 15 });
    const { user, dialog, onPaid } = await open({ instantPayout });
    await user.click(confirmIn(dialog));
    expect(await within(dialog).findByText("po_123")).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Status: in_transit");
    expect(dialog).toHaveTextContent("€12.34");
    expect(dialog).toHaveTextContent("Stripe's fee: €0.15");
    expect(onPaid).toHaveBeenCalled();
  });
});
