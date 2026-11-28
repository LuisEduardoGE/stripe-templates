import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AppShell } from "./AppShell";

function renderShell(path = "/") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<p>Home content</p>} />
          <Route path="payouts" element={<p>Payouts content</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("AppShell", () => {
  it("shows Home, Payouts and Settings in the sidebar, and the routed page", () => {
    renderShell();
    const sidebar = screen.getByRole("navigation", { name: "Main" });

    expect(within(sidebar).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
    expect(within(sidebar).getByRole("link", { name: "Payouts" })).toHaveAttribute("href", "/payouts");
    expect(within(sidebar).getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings/profile");
    expect(within(sidebar).getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("Home content")).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("collapses the sidebar to a 64 px icon rail and back", async () => {
    const user = userEvent.setup();
    renderShell();
    const aside = screen.getByTestId("sidebar");
    expect(aside).toHaveAttribute("data-collapsed", "false");

    await user.click(screen.getByRole("button", { name: "Collapse sidebar" }));

    expect(aside).toHaveAttribute("data-collapsed", "true");
    expect(aside).toHaveClass("w-16");
    // Labels stay available to screen readers in the rail.
    expect(within(aside).getByRole("link", { name: "Payouts" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(aside).toHaveAttribute("data-collapsed", "false");
    expect(aside).not.toHaveClass("w-16");
  });

  it("opens a slide-out drawer with the same links from the mobile menu button", async () => {
    const user = userEvent.setup();
    window.innerWidth = 375;
    window.dispatchEvent(new Event("resize"));
    renderShell("/payouts");

    await user.click(screen.getByRole("button", { name: "Open menu" }));

    const drawer = await screen.findByRole("dialog", { name: "Menu" });
    expect(within(drawer).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
    expect(within(drawer).getByRole("link", { name: "Payouts" })).toHaveAttribute("aria-current", "page");
    expect(within(drawer).getByRole("link", { name: "Settings" })).toBeInTheDocument();

    await user.click(within(drawer).getByRole("link", { name: "Home" }));
    expect(await screen.findByText("Home content")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Menu" })).not.toBeInTheDocument();
  });
});
