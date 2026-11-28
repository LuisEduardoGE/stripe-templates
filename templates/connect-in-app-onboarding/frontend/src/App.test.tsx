import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { appRoutes } from "./App";
import { createApi } from "./features/payouts";

vi.mock("@stripe/react-stripe-js", async () => (await import("./features/payouts/stripeTestUtils")).reactStripeMock);
vi.mock("@stripe/stripe-js", async () => (await import("./features/payouts/stripeTestUtils")).stripeJsMock);

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("appRoutes", () => {
  it("sends a visitor without a session to sign-up exactly once", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => json(401, { error: "Not signed in" }));
    vi.stubGlobal("fetch", fetchMock);
    let router: ReturnType<typeof createMemoryRouter> | undefined = undefined;
    const api = createApi("/api", () => void router?.navigate("/signup", { replace: true }));
    router = createMemoryRouter(appRoutes(api), { initialEntries: ["/"] });

    render(<RouterProvider router={router} />);

    expect(await screen.findByRole("button", { name: /create seller account/i })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/signup");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["/settings/profile", "Profile"],
    ["/settings/payout-methods", "Payout methods"],
    ["/settings/billing", "Billing"],
    ["/settings/documents", "Documents"],
  ])("renders %s inside the shell", async (path, title) => {
    const router = createMemoryRouter(appRoutes(createApi("/api", vi.fn())), { initialEntries: [path] });

    render(<RouterProvider router={router} />);

    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument();
    expect(screen.getByTestId("sidebar")).toBeInTheDocument();
    expect(screen.queryByText("This screen is coming next.")).not.toBeInTheDocument();
  });

  it.each([
    ["/payouts", "Set up payouts"],
    ["/payouts/step/terms", "Stripe terms"],
  ])("renders the onboarding screen at %s inside the shell", async (path, title) => {
    const me = {
      seller: { id: 1, email: "a@b.c", display_name: "Shop" },
      steps: [{ id: "terms", state: "todo", errors: [] }],
      fields: [],
      later: [],
      documents: [],
      unknown: [],
      ready: false,
      transfers: "pending",
      test_mode: true,
      publishable_key: "pk_test_x",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockImplementation(async () => json(200, me)),
    );
    const router = createMemoryRouter(appRoutes(createApi("/api", vi.fn())), { initialEntries: [path] });

    render(<RouterProvider router={router} />);

    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByTestId("sidebar")).toBeInTheDocument();
  });
});
