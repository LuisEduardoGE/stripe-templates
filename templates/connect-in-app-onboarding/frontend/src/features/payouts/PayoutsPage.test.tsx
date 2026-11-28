import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { OnboardingStepPage } from "./OnboardingStepPage";
import { PayoutsPage } from "./PayoutsPage";
import { field, makeMe, makeOverview, Providers, steps } from "./testUtils";

function money(overrides: Record<string, unknown> = {}) {
  return {
    payouts: vi.fn().mockResolvedValue(makeOverview()),
    testPayment: vi.fn(),
    instantPayout: vi.fn(),
    ...overrides,
  };
}

const readyMe = (extra: Parameters<typeof makeMe>[0] = {}) =>
  makeMe({ ready: true, transfers: "active", steps: steps({ terms: "done" }), ...extra });

describe("PayoutsPage earnings", () => {
  it("shows available, pending and instant-available amounts in EUR, transfers and payout history", async () => {
    const overview = makeOverview({
      transfers: [{ id: "tr_1", amount: 2250, created: 1764288000 }],
      payouts: [
        {
          id: "po_1",
          amount: 5000,
          status: "paid",
          arrival_date: 1764374400,
          method: "standard",
          destination_last4: "3000",
        },
      ],
    });
    const api = {
      ...money({ payouts: vi.fn().mockResolvedValue(overview) }),
      me: vi.fn().mockResolvedValue(readyMe()),
    };
    render(
      <Providers>
        <PayoutsPage api={api} />
      </Providers>,
    );
    const earnings = await screen.findByRole("region", { name: "Earnings" });
    expect(within(earnings).getByText("Available").nextElementSibling).toHaveTextContent("€22.50");
    expect(within(earnings).getByText("Pending").nextElementSibling).toHaveTextContent("€10.00");
    expect(within(earnings).getByText("Instant available").nextElementSibling).toHaveTextContent("€12.34");
    const transfers = screen.getByRole("region", { name: "Recent transfers" });
    expect(transfers).toHaveTextContent("€22.50");
    expect(transfers).toHaveTextContent("28 Nov 2025");
    const history = screen.getByRole("region", { name: "Payout history" });
    expect(history).toHaveTextContent("€50.00");
    expect(history).toHaveTextContent("paid");
    expect(history).toHaveTextContent("•••• 3000");
    expect(history).toHaveTextContent("29 Nov 2025");
    expect(screen.getByRole("button", { name: "Pay out now" })).toBeInTheDocument();
  });

  it("sends a test payment in test mode and shows amount, fee and net", async () => {
    const user = userEvent.setup();
    const testPayment = vi.fn().mockResolvedValue({ payment_intent: "pi_1", amount: 2500, fee: 250, net: 2250 });
    const api = { ...money({ testPayment }), me: vi.fn().mockResolvedValue(readyMe()) };
    render(
      <Providers>
        <PayoutsPage api={api} />
      </Providers>,
    );
    await user.click(await screen.findByRole("button", { name: "Send test payment" }));
    const result = await screen.findByText(/Test payment sent/);
    expect(result).toHaveTextContent("€25.00");
    expect(result).toHaveTextContent("platform fee €2.50");
    expect(result).toHaveTextContent("you receive €22.50");
    await vi.waitFor(() => expect(api.payouts).toHaveBeenCalledTimes(2));
  });

  it("disables Send test payment while it runs", async () => {
    const user = userEvent.setup();
    const testPayment = vi.fn(() => new Promise(() => {}));
    const api = { ...money({ testPayment }), me: vi.fn().mockResolvedValue(readyMe()) };
    render(
      <Providers>
        <PayoutsPage api={api} />
      </Providers>,
    );
    await user.click(await screen.findByRole("button", { name: "Send test payment" }));
    expect(screen.getByRole("button", { name: /sending/i })).toBeDisabled();
    expect(testPayment).toHaveBeenCalledTimes(1);
  });

  it("has no test payment button outside test mode", async () => {
    const api = { ...money(), me: vi.fn().mockResolvedValue(readyMe({ test_mode: false })) };
    render(
      <Providers>
        <PayoutsPage api={api} />
      </Providers>,
    );
    await screen.findByRole("region", { name: "Earnings" });
    expect(screen.queryByRole("button", { name: "Send test payment" })).not.toBeInTheDocument();
  });

  it("keeps the instant-payout key on the screen, so reopening the dialog for the same payout reuses it", async () => {
    const user = userEvent.setup();
    const instantPayout = vi.fn().mockRejectedValue(new ApiError(502, "Stripe could not be reached."));
    const api = { ...money({ instantPayout }), me: vi.fn().mockResolvedValue(readyMe()) };
    render(
      <Providers>
        <PayoutsPage api={api} />
      </Providers>,
    );
    await user.click(await screen.findByRole("button", { name: "Pay out now" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /confirm payout/i }));
    await screen.findByText("Stripe could not be reached.");
    await user.keyboard("{Escape}");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Pay out now" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /confirm payout/i }));
    await vi.waitFor(() => expect(instantPayout).toHaveBeenCalledTimes(2));
    expect(instantPayout.mock.calls[1][1]).toBe(instantPayout.mock.calls[0][1]);
  });

  it("disables Pay out now without an instant balance", async () => {
    const overview = makeOverview({ instant_available: 0 });
    const api = {
      ...money({ payouts: vi.fn().mockResolvedValue(overview) }),
      me: vi.fn().mockResolvedValue(readyMe()),
    };
    render(
      <Providers>
        <PayoutsPage api={api} />
      </Providers>,
    );
    expect(await screen.findByRole("button", { name: "Pay out now" })).toBeDisabled();
  });
});

describe("PayoutsPage", () => {
  it("shows the checklist until ready", async () => {
    const api = {
      ...money(),
      me: vi.fn().mockResolvedValue(makeMe({ steps: steps({ terms: "todo" }) })),
    };
    render(
      <Providers>
        <PayoutsPage api={api} />
      </Providers>,
    );
    expect(await screen.findByText("Set up payouts")).toBeInTheDocument();
    expect(screen.queryByText("Ready to get paid")).not.toBeInTheDocument();
  });

  it("shows the Ready to get paid banner and its slot once ready", async () => {
    const api = {
      ...money(),
      me: vi.fn().mockResolvedValue(makeMe({ ready: true, steps: steps({ terms: "done" }) })),
    };
    render(
      <Providers>
        <PayoutsPage api={api}>
          <p>earnings here</p>
        </PayoutsPage>
      </Providers>,
    );
    expect(await screen.findByText("Ready to get paid")).toBeInTheDocument();
    expect(screen.getByText("earnings here")).toBeInTheDocument();
    expect(screen.queryByText("Set up payouts")).not.toBeInTheDocument();
  });

  describe("Check again", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const reviewing = () => makeMe({ steps: steps({ terms: "done", details: "review" }) });

    async function tick(ms: number) {
      for (let left = ms; left > 0; left -= 3000) await act(() => vi.advanceTimersByTimeAsync(Math.min(3000, left)));
    }

    it("is offered once polling has ended and the seller isn't ready, and restarts polling", async () => {
      const api = { ...money(), me: vi.fn().mockResolvedValue(reviewing()) };
      render(
        <Providers>
          <PayoutsPage api={api} />
        </Providers>,
      );
      await tick(30000);
      expect(screen.getByText("Set up payouts")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Check again" })).not.toBeInTheDocument();
      await tick(36000);
      const button = screen.getByRole("button", { name: "Check again" });
      const before = api.me.mock.calls.length;
      await act(async () => fireEvent.click(button));
      expect(api.me).toHaveBeenCalledTimes(before + 1);
      expect(screen.queryByRole("button", { name: "Check again" })).not.toBeInTheDocument();
      await tick(9000);
      expect(api.me.mock.calls.length).toBeGreaterThanOrEqual(before + 4);
    });

    it("shows the earnings when checking again finds the seller ready", async () => {
      const me = vi.fn().mockResolvedValue(reviewing());
      const api = { ...money(), me };
      render(
        <Providers>
          <PayoutsPage api={api} />
        </Providers>,
      );
      await tick(66000);
      me.mockResolvedValue(readyMe());
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Check again" })));
      expect(screen.getByText("Ready to get paid")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Check again" })).not.toBeInTheDocument();
    });
  });

  it("shows a load error", async () => {
    const api = { ...money(), me: vi.fn().mockRejectedValue(new Error("offline")) };
    render(
      <Providers>
        <PayoutsPage api={api} />
      </Providers>,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("offline");
  });
});

describe("OnboardingStepPage", () => {
  const base = {
    acceptTerms: vi.fn(),
    submitFields: vi.fn(),
    addBank: vi.fn(),
    uploadDocuments: vi.fn(),
  };

  it("renders the details form from /me and returns to the checklist after saving", async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();
    const submitFields = vi.fn().mockResolvedValue(undefined);
    const me = makeMe({
      fields: [field("given", "text", { label: "First name" })],
    });
    render(
      <Providers navigate={navigate}>
        <OnboardingStepPage api={{ ...base, submitFields, me: vi.fn().mockResolvedValue(me) }} step="details" />
      </Providers>,
    );
    await user.type(await screen.findByLabelText("First name"), "Jenny");
    await user.click(screen.getByRole("button", { name: /save and continue/i }));
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith("/payouts"));
    expect(submitFields).toHaveBeenCalledWith({ given: "Jenny" });
  });

  it("says so for an unknown step", () => {
    render(
      <Providers>
        <OnboardingStepPage api={{ ...base, me: vi.fn().mockResolvedValue(makeMe()) }} step="nope" />
      </Providers>,
    );
    expect(screen.getByText("That step does not exist.")).toBeInTheDocument();
  });
});
