import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { TermsStep } from "./TermsStep";

describe("TermsStep", () => {
  it("keeps the button disabled until the box is ticked", async () => {
    const user = userEvent.setup();
    render(<TermsStep api={{ acceptTerms: vi.fn() }} onSubmitted={vi.fn()} />);
    const button = screen.getByRole("button", { name: /accept and continue/i });
    expect(button).toBeDisabled();
    await user.click(screen.getByRole("checkbox"));
    expect(button).toBeEnabled();
  });

  it("links both agreements in a new tab", () => {
    render(<TermsStep api={{ acceptTerms: vi.fn() }} onSubmitted={vi.fn()} />);
    for (const [name, href] of [
      [/connected account agreement/i, "https://stripe.com/connect-account/legal/full"],
      [/services agreement/i, "https://stripe.com/legal/ssa"],
    ] as const) {
      const link = screen.getByRole("link", { name });
      expect(link).toHaveAttribute("href", href);
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
  });

  it("accepts, then reports success", async () => {
    const user = userEvent.setup();
    const acceptTerms = vi.fn().mockResolvedValue(undefined);
    const onSubmitted = vi.fn();
    render(<TermsStep api={{ acceptTerms }} onSubmitted={onSubmitted} />);
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: /accept and continue/i }));
    await vi.waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    expect(acceptTerms).toHaveBeenCalledTimes(1);
  });

  it("shows the API message in the form", async () => {
    const user = userEvent.setup();
    const acceptTerms = vi.fn().mockRejectedValue(new ApiError(500, "We could not save that"));
    render(<TermsStep api={{ acceptTerms }} onSubmitted={vi.fn()} />);
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: /accept and continue/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not save that");
  });
});
