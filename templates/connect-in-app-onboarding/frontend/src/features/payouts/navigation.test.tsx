import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Api } from "./api";
import { PayoutsLink, PayoutsNavigationProvider } from "./navigation";
import { SignupPage } from "./SignupPage";

function FakeLink({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  return (
    <a href={`#${to}`} data-fake-link className={className}>
      {children}
    </a>
  );
}

describe("payouts navigation (no router mounted)", () => {
  it("navigates through the injected navigate after sign-up", async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();
    const api = { signup: vi.fn().mockResolvedValue({ seller: { id: 1, email: "a@b.c", display_name: "Shop" } }) };
    render(
      <PayoutsNavigationProvider navigate={navigate} LinkComponent={FakeLink}>
        <SignupPage api={api as unknown as Api} />
      </PayoutsNavigationProvider>,
    );

    await user.type(screen.getByLabelText("Email"), "a@b.c");
    await user.type(screen.getByLabelText("Shop name"), "Shop");
    await user.click(screen.getByRole("button", { name: /create seller account/i }));

    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith("/payouts"));
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it("renders PayoutsLink with the injected link component", () => {
    render(
      <PayoutsNavigationProvider navigate={vi.fn()} LinkComponent={FakeLink}>
        <PayoutsLink to="/payouts/step/bank" className="x">
          Bank
        </PayoutsLink>
      </PayoutsNavigationProvider>,
    );

    const link = screen.getByRole("link", { name: "Bank" });
    expect(link).toHaveAttribute("href", "#/payouts/step/bank");
    expect(link).toHaveAttribute("data-fake-link");
    expect(link).toHaveClass("x");
  });

  it("explains what is missing when no provider is mounted", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<PayoutsLink to="/">Home</PayoutsLink>)).toThrow(/PayoutsNavigationProvider/);
  });
});
