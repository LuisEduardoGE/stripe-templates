import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { createApi } from "./api";
import { PayoutsNavigationProvider } from "./navigation";
import { SignupPage } from "./SignupPage";

function TestLink({ to, children }: { to: string; children: ReactNode }) {
  return <a href={to}>{children}</a>;
}

function renderSignup(response: Response) {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  const navigate = vi.fn();
  render(
    <PayoutsNavigationProvider navigate={navigate} LinkComponent={TestLink}>
      <SignupPage api={createApi("/api", vi.fn())} />
    </PayoutsNavigationProvider>,
  );
  return { fetchMock, navigate };
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("SignupPage", () => {
  it("posts the email and shop name, then opens Payouts", async () => {
    const user = userEvent.setup();
    const { fetchMock, navigate } = renderSignup(
      json(201, { seller: { id: 1, email: "jenny@example.com", display_name: "Jenny's mugs" } }),
    );

    await user.type(screen.getByLabelText("Email"), "jenny@example.com");
    await user.type(screen.getByLabelText("Shop name"), "Jenny's mugs");
    await user.click(screen.getByRole("button", { name: /create seller account/i }));

    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith("/payouts"));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/sellers");
    expect(JSON.parse(String(init?.body))).toEqual({ email: "jenny@example.com", display_name: "Jenny's mugs" });
  });

  it("shows each field error under its input and keeps what was typed", async () => {
    const user = userEvent.setup();
    const { navigate } = renderSignup(
      json(400, { errors: { email: "Enter your email address", display_name: "Enter the shop name buyers will see" } }),
    );

    await user.type(screen.getByLabelText("Email"), "nope");
    await user.click(screen.getByRole("button", { name: /create seller account/i }));

    const email = screen.getByLabelText("Email");
    expect(await screen.findByText("Enter your email address")).toBeInTheDocument();
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(email).toHaveAccessibleDescription("Enter your email address");
    expect(screen.getByLabelText("Shop name")).toHaveAccessibleDescription("Enter the shop name buyers will see");
    expect(email).toHaveValue("nope");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("shows a general error in an alert", async () => {
    const user = userEvent.setup();
    renderSignup(json(502, { error: "Stripe can't be reached right now." }));

    await user.type(screen.getByLabelText("Email"), "jenny@example.com");
    await user.type(screen.getByLabelText("Shop name"), "Shop");
    await user.click(screen.getByRole("button", { name: /create seller account/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Stripe can't be reached right now.");
  });
});
