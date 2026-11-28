import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Api } from "./api";
import { HomeSummary } from "./HomeSummary";
import { PayoutsNavigationProvider } from "./navigation";
import type { Me, PayoutsOverview } from "./types";

function TestLink({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  return (
    <a href={to} className={className}>
      {children}
    </a>
  );
}

const baseMe: Me = {
  seller: { id: 1, email: "jenny@example.com", display_name: "Jenny's mugs" },
  steps: [
    { id: "terms", state: "done", errors: [] },
    { id: "details", state: "todo", errors: [] },
    { id: "bank", state: "todo", errors: [] },
  ],
  fields: [],
  later: [],
  documents: [],
  unknown: [],
  ready: false,
  transfers: "inactive",
  test_mode: true,
  publishable_key: "pk_test_x",
};

const overview: PayoutsOverview = {
  available: 2250,
  pending: 0,
  instant_available: 0,
  transfers: [],
  payouts: [],
  methods: [],
};

function renderHome(me: Me) {
  const api = { me: vi.fn().mockResolvedValue(me), payouts: vi.fn().mockResolvedValue(overview) } as unknown as Api;
  render(
    <PayoutsNavigationProvider navigate={vi.fn()} LinkComponent={TestLink}>
      <HomeSummary api={api} />
    </PayoutsNavigationProvider>,
  );
  return api;
}

describe("HomeSummary", () => {
  it("shows the shop name and a button to the next step while setting up", async () => {
    const api = renderHome(baseMe);

    expect(await screen.findByText("Jenny's mugs")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /continue: your details/i })).toHaveAttribute(
      "href",
      "/payouts/step/details",
    );
    expect(api.payouts).not.toHaveBeenCalled();
  });

  it("shows the available balance once the seller is ready", async () => {
    renderHome({ ...baseMe, ready: true, transfers: "active", steps: baseMe.steps.map((s) => ({ ...s, state: "done" })) });

    expect(await screen.findByText("€22.50")).toHaveClass("tabular-nums");
    expect(screen.getByText(/ready to get paid/i)).toBeInTheDocument();
  });
});
