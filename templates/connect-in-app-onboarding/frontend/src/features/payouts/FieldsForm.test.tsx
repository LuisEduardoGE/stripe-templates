import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { FieldsForm } from "./FieldsForm";
import { field } from "./testUtils";

const FIELDS = [
  field("given", "text", { label: "First name" }),
  field("site", "url", { label: "Website" }),
  field("dob", "date", { label: "Date of birth" }),
  field("country", "country", { label: "Country" }),
  field("nat", "country_multi", { label: "Nationality" }),
  field("gender", "select", {
    label: "Legal gender",
    options: [
      ["female", "Female"],
      ["male", "Male"],
    ],
  }),
  field("phone", "phone", { label: "Phone" }),
  field("nrn", "id_number", { label: "National register number" }),
  field("mail", "email", { label: "Email" }),
];

describe("FieldsForm", () => {
  it("renders one input per kind", () => {
    render(<FieldsForm fields={FIELDS} api={{ submitFields: vi.fn() }} onSubmitted={vi.fn()} />);
    expect(screen.getByLabelText("First name")).toHaveAttribute("type", "text");
    expect(screen.getByLabelText("Website")).toHaveAttribute("type", "url");
    expect(screen.getByLabelText("Date of birth")).toHaveAttribute("type", "date");
    expect(screen.getByLabelText("Country").tagName).toBe("SELECT");
    expect(screen.getByRole("group", { name: "Nationality" })).toBeInTheDocument();
    expect(screen.getByLabelText("Legal gender").tagName).toBe("SELECT");
    expect(screen.getByRole("option", { name: "Female" })).toBeInTheDocument();
    const phone = screen.getByLabelText("Phone");
    expect(phone).toHaveAttribute("inputmode", "tel");
    expect(phone).toHaveAttribute("placeholder", "+32…");
    expect(screen.getByLabelText("National register number")).toHaveAttribute("placeholder", "85.07.30-033.28");
    expect(screen.getByLabelText("Email")).toHaveAttribute("type", "email");
  });

  it("posts {field: value}", async () => {
    const user = userEvent.setup();
    const submitFields = vi.fn().mockResolvedValue(undefined);
    const onSubmitted = vi.fn();
    const fields = [
      field("given", "text", { label: "First name" }),
      field("nat", "country_multi", { label: "Nationality" }),
      field("country", "country", { label: "Country" }),
      field("dob", "date", { label: "Date of birth" }),
    ];
    render(<FieldsForm fields={fields} api={{ submitFields }} onSubmitted={onSubmitted} />);
    await user.type(screen.getByLabelText("First name"), "Jenny");
    await user.selectOptions(screen.getByLabelText("Country"), "BE");
    await user.click(screen.getByRole("checkbox", { name: "Belgium" }));
    await user.click(screen.getByRole("checkbox", { name: "France" }));
    await user.type(screen.getByLabelText("Date of birth"), "1990-04-12");
    await user.click(screen.getByRole("button", { name: /save and continue/i }));
    await vi.waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    expect(submitFields).toHaveBeenCalledWith({
      given: "Jenny",
      country: "BE",
      nat: "BE,FR",
      dob: "1990-04-12",
    });
  });

  it("accepts a country that is not in the list through Other", async () => {
    const user = userEvent.setup();
    const submitFields = vi.fn().mockResolvedValue(undefined);
    render(
      <FieldsForm
        fields={[field("c", "country", { label: "Country" })]}
        api={{ submitFields }}
        onSubmitted={vi.fn()}
      />,
    );
    await user.selectOptions(screen.getByLabelText("Country"), "other");
    await user.type(screen.getByLabelText("Country (two-letter code)"), "br");
    await user.click(screen.getByRole("button", { name: /save and continue/i }));
    await vi.waitFor(() => expect(submitFields).toHaveBeenCalledWith({ c: "BR" }));
  });

  it("shows each field error under its input and keeps the other values", async () => {
    const user = userEvent.setup();
    const submitFields = vi.fn().mockRejectedValue(
      new ApiError(400, "Enter the number", {
        phone: "Enter the number with its country code",
      }),
    );
    const fields = [field("given", "text", { label: "First name" }), field("phone", "phone", { label: "Phone" })];
    render(<FieldsForm fields={fields} api={{ submitFields }} onSubmitted={vi.fn()} />);
    await user.type(screen.getByLabelText("First name"), "Jenny");
    await user.type(screen.getByLabelText("Phone"), "0470");
    await user.click(screen.getByRole("button", { name: /save and continue/i }));
    expect(await screen.findByText("Enter the number with its country code")).toBeInTheDocument();
    expect(screen.getByLabelText("Phone")).toHaveAccessibleDescription("Enter the number with its country code");
    expect(screen.getByLabelText("First name")).toHaveValue("Jenny");
    expect(screen.getByLabelText("Phone")).toHaveValue("0470");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows a message without field errors at form level", async () => {
    const user = userEvent.setup();
    const submitFields = vi.fn().mockRejectedValue(new ApiError(400, "Stripe rejected the address"));
    render(
      <FieldsForm fields={[field("a", "text", { label: "Street" })]} api={{ submitFields }} onSubmitted={vi.fn()} />,
    );
    await user.type(screen.getByLabelText("Street"), "x");
    await user.click(screen.getByRole("button", { name: /save and continue/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Stripe rejected the address");
  });

  it("shows Stripe's earlier rejection under the field", () => {
    const fields = [
      field("a", "text", {
        label: "Street",
        error: "That address was not found",
      }),
    ];
    render(<FieldsForm fields={fields} api={{ submitFields: vi.fn() }} onSubmitted={vi.fn()} />);
    expect(screen.getByLabelText("Street")).toHaveAccessibleDescription("That address was not found");
  });

  it("shows the message at form level when the error names a field this form does not render", async () => {
    const user = userEvent.setup();
    const submitFields = vi
      .fn()
      .mockRejectedValue(
        new ApiError(400, "Stripe rejected the national number", { "identity.individual.id_numbers": "Invalid" }),
      );
    render(
      <FieldsForm fields={[field("a", "text", { label: "Street" })]} api={{ submitFields }} onSubmitted={vi.fn()} />,
    );
    await user.type(screen.getByLabelText("Street"), "x");
    await user.click(screen.getByRole("button", { name: /save and continue/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Stripe rejected the national number");
  });
});
