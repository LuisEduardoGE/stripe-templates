import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { ProfilePage } from "./ProfilePage";

const values = {
  "identity.individual.given_name": "Jenny",
  "identity.individual.surname": "Rosen",
  "identity.individual.date_of_birth": "1990-05-17",
  "identity.individual.address.line1": "Rue Neuve 1",
  "identity.individual.address.city": "Brussels",
  "identity.individual.address.postal_code": "1000",
  "identity.individual.nationalities": "BE,BR",
  "identity.individual.political_exposure": "none",
};

function fakeApi(overrides: Record<string, unknown> = {}) {
  return {
    profile: vi.fn().mockResolvedValue(values),
    submitFields: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

const section = (name: string) => screen.getByRole("region", { name });

describe("ProfilePage", () => {
  it("shows the values read from /api/profile", async () => {
    render(<ProfilePage api={fakeApi()} />);
    expect(await screen.findByText("Jenny")).toBeInTheDocument();
    expect(screen.getByText("Rosen")).toBeInTheDocument();
    expect(screen.getByText("1990-05-17")).toBeInTheDocument();
    expect(screen.getByText("Rue Neuve 1")).toBeInTheDocument();
    expect(screen.getByText("Belgium, BR")).toBeInTheDocument();
    expect(within(section("More about you")).getByText("No")).toBeInTheDocument(); // option label, not "none"
  });

  it("explains that Stripe never shows ID numbers back", async () => {
    render(<ProfilePage api={fakeApi()} />);
    await screen.findByText("Jenny");
    const row = screen.getByText("National register number").closest("div") as HTMLElement;
    expect(
      within(row).getByText("Stripe never shows ID numbers back. Send a new one to replace it."),
    ).toBeInTheDocument();
    const website = screen.getByText("Website").closest("div") as HTMLElement;
    expect(within(website).getByText("Not provided")).toBeInTheDocument();
  });

  it("edits a section through FieldsForm, prefilled, sending only what changed", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    render(<ProfilePage api={api} />);
    await screen.findByText("Jenny");
    await user.click(within(section("Name and date of birth")).getByRole("button", { name: "Edit" }));
    const first = screen.getByLabelText("First name");
    expect(first).toHaveValue("Jenny");
    expect(screen.getByLabelText("Last name")).toHaveValue("Rosen");
    expect(screen.getByLabelText("Date of birth")).toHaveValue("1990-05-17");
    await user.clear(first);
    await user.type(first, "Jen");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(api.submitFields).toHaveBeenCalledWith({ "identity.individual.given_name": "Jen" });
    await vi.waitFor(() => expect(api.profile).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
  });

  it("shows Stripe's field error under the input and keeps the form open", async () => {
    const user = userEvent.setup();
    const submitFields = vi.fn().mockRejectedValue(
      new ApiError(400, "Website must start with https://", {
        "defaults.profile.business_url": "Website must start with https://",
      }),
    );
    render(<ProfilePage api={fakeApi({ submitFields })} />);
    await screen.findByText("Jenny");
    await user.click(within(section("Contact")).getByRole("button", { name: "Edit" }));
    await user.type(screen.getByLabelText("Website"), "http://shop.example");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByLabelText("Website")).toHaveAccessibleDescription("Website must start with https://");
  });

  it("closes the form without a request when nothing changed", async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    render(<ProfilePage api={api} />);
    await screen.findByText("Jenny");
    await user.click(within(section("Address")).getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(api.submitFields).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
  });

  it("prefills the nationality checkboxes and the Other codes", async () => {
    const user = userEvent.setup();
    render(<ProfilePage api={fakeApi()} />);
    await screen.findByText("Jenny");
    await user.click(within(section("More about you")).getByRole("button", { name: "Edit" }));
    expect(screen.getByRole("checkbox", { name: "Belgium" })).toBeChecked();
    expect(screen.getByLabelText(/other countries/i)).toHaveValue("BR");
    expect(screen.getByLabelText("Politically exposed person?")).toHaveValue("none");
  });
});
