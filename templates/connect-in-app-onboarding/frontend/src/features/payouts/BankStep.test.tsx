import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { BankStep } from "./BankStep";

async function fill(user: ReturnType<typeof userEvent.setup>, iban: string, holder: string) {
  await user.type(screen.getByLabelText("IBAN"), iban);
  await user.type(screen.getByLabelText("Name on the account"), holder);
  await user.click(screen.getByRole("button", { name: /save bank account/i }));
}

describe("BankStep", () => {
  it("posts the IBAN and holder, then reports success", async () => {
    const user = userEvent.setup();
    const addBank = vi.fn().mockResolvedValue({ last4: "3456" });
    const onSubmitted = vi.fn();
    render(<BankStep api={{ addBank }} onSubmitted={onSubmitted} />);
    await fill(user, "BE68 5390 0754 7034", "Jenny Rosen");
    await vi.waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    expect(addBank).toHaveBeenCalledWith({
      iban: "BE68 5390 0754 7034",
      holder: "Jenny Rosen",
    });
  });

  it("shows the IBAN error under its input and keeps the typed values", async () => {
    const user = userEvent.setup();
    const addBank = vi.fn().mockRejectedValue(new ApiError(400, "Check the IBAN", { iban: "Check the IBAN" }));
    render(<BankStep api={{ addBank }} onSubmitted={vi.fn()} />);
    await fill(user, "BE00", "Jenny");
    const iban = screen.getByLabelText("IBAN");
    expect(await screen.findByText("Check the IBAN")).toBeInTheDocument();
    expect(iban).toHaveAccessibleDescription("Check the IBAN");
    expect(iban).toHaveValue("BE00");
    expect(screen.getByLabelText("Name on the account")).toHaveValue("Jenny");
  });

  it("shows a Stripe rejection (no field errors) at form level", async () => {
    const user = userEvent.setup();
    const addBank = vi.fn().mockRejectedValue(new ApiError(400, "Invalid IBAN checksum"));
    render(<BankStep api={{ addBank }} onSubmitted={vi.fn()} />);
    await fill(user, "BE00", "Jenny");
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid IBAN checksum");
  });
});
