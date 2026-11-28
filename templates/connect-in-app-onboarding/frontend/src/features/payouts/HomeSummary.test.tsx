import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { Api } from "./api";
import { HomeSummary } from "./HomeSummary";
import type { Me, PayoutsOverview } from "./types";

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
    <MemoryRouter>
      <HomeSummary api={api} />
    </MemoryRouter>,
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
