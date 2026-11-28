import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Earnings } from "./Earnings";
import { debitCard, iban, makeOverview } from "./testUtils";

describe("Earnings", () => {
  it("keeps the Payout sent view after paying out the whole instant balance", async () => {
    const user = userEvent.setup();
    const payouts = vi
      .fn()
      .mockResolvedValueOnce(makeOverview({ instant_available: 1234 }))
      .mockResolvedValue(makeOverview({ instant_available: 0 }));
    const instantPayout = vi
      .fn()
      .mockResolvedValue({ id: "po_9", amount: 1234, status: "pending", arrival_date: null, fee: null });
    render(<Earnings api={{ payouts, testPayment: vi.fn(), instantPayout }} testMode={false} />);

    await user.click(await screen.findByRole("button", { name: "Pay out now" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Amount (EUR)")).toHaveValue("12.34");
    await user.click(within(dialog).getByRole("button", { name: /confirm payout/i }));

    expect(await within(dialog).findByText("Payout sent")).toBeInTheDocument();
    await vi.waitFor(() => expect(payouts).toHaveBeenCalledTimes(2));
    // The modal dialog hides the page behind it from the accessibility tree.
    const earnings = screen.getByRole("region", { name: "Earnings", hidden: true });
    await vi.waitFor(() =>
      expect(within(earnings).getByText("Instant available").nextElementSibling).toHaveTextContent("€0.00"),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent("Payout sent");
    expect(screen.getByRole("dialog")).toHaveTextContent("po_9");
  });

  it("disables Pay out now when the instant balance is zero", async () => {
    const payouts = vi.fn().mockResolvedValue(makeOverview({ instant_available: 0 }));
    render(<Earnings api={{ payouts, testPayment: vi.fn(), instantPayout: vi.fn() }} testMode={false} />);
    expect(await screen.findByRole("button", { name: "Pay out now" })).toBeDisabled();
  });

  it("has no Pay out now without an instant-capable card", async () => {
    const payouts = vi.fn().mockResolvedValue(makeOverview({ methods: [iban, { ...debitCard, instant: false }] }));
    render(<Earnings api={{ payouts, testPayment: vi.fn(), instantPayout: vi.fn() }} testMode={false} />);
    await screen.findByRole("region", { name: "Earnings" });
    expect(screen.queryByRole("button", { name: "Pay out now" })).not.toBeInTheDocument();
  });
});
