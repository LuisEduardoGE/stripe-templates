import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { DocumentsStep } from "./DocumentsStep";

const png = (name = "id.png", type = "image/png") => new File(["x"], name, { type });

describe("DocumentsStep", () => {
  it("renders one picker per requested document", () => {
    render(<DocumentsStep api={{ uploadDocuments: vi.fn() }} documents={["passport", "visa"]} onSubmitted={vi.fn()} />);
    expect(screen.getByRole("group", { name: /passport/i })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /visa/i })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: /identity card/i })).not.toBeInTheDocument();
  });

  it("asks for front and back of a two-sided document", () => {
    render(
      <DocumentsStep api={{ uploadDocuments: vi.fn() }} documents={["primary_verification"]} onSubmitted={vi.fn()} />,
    );
    expect(screen.getByLabelText(/front/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/back/i)).toBeInTheDocument();
  });

  it("blocks files over 10 MB", async () => {
    const user = userEvent.setup();
    const uploadDocuments = vi.fn();
    render(<DocumentsStep api={{ uploadDocuments }} documents={["passport"]} onSubmitted={vi.fn()} />);
    const big = png("big.png");
    Object.defineProperty(big, "size", { value: 10 * 1024 * 1024 + 1 });
    await user.upload(screen.getByLabelText(/front/i), big);
    expect(screen.getByText(/10 MB or smaller/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /upload/i }));
    expect(uploadDocuments).not.toHaveBeenCalled();
  });

  it("blocks files that are not PNG or JPEG", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const uploadDocuments = vi.fn();
    render(<DocumentsStep api={{ uploadDocuments }} documents={["passport"]} onSubmitted={vi.fn()} />);
    await user.upload(screen.getByLabelText(/front/i), png("scan.pdf", "application/pdf"));
    expect(screen.getByLabelText(/front/i)).toHaveAccessibleDescription("Use a PNG or JPEG image");
    await user.click(screen.getByRole("button", { name: /upload/i }));
    expect(uploadDocuments).not.toHaveBeenCalled();
  });

  it("sends the files with the document key", async () => {
    const user = userEvent.setup();
    const uploadDocuments = vi.fn().mockResolvedValue(undefined);
    const onSubmitted = vi.fn();
    render(<DocumentsStep api={{ uploadDocuments }} documents={["passport"]} onSubmitted={onSubmitted} />);
    const front = png("front.png");
    await user.upload(screen.getByLabelText(/front/i), front);
    await user.click(screen.getByRole("button", { name: /upload/i }));
    await vi.waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    expect(uploadDocuments).toHaveBeenCalledWith({
      document: "passport",
      front,
    });
  });

  it("is sent as multipart with document set", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const { createApi } = await import("./api");
    render(<DocumentsStep api={createApi("/api", vi.fn())} documents={["passport"]} onSubmitted={vi.fn()} />);
    await user.upload(screen.getByLabelText(/front/i), png());
    await user.click(screen.getByRole("button", { name: /upload/i }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const body = fetchMock.mock.calls[0][1]?.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    expect(body.get("document")).toBe("passport");
    expect((body.get("front") as File).name).toBe("id.png");
  });

  it("shows the server message at form level", async () => {
    const user = userEvent.setup();
    const uploadDocuments = vi.fn().mockRejectedValue(new ApiError(400, "Stripe could not read that photo"));
    render(<DocumentsStep api={{ uploadDocuments }} documents={["passport"]} onSubmitted={vi.fn()} />);
    await user.upload(screen.getByLabelText(/front/i), png());
    await user.click(screen.getByRole("button", { name: /upload/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Stripe could not read that photo");
  });

  it("shows the message when the error is keyed to a field with no input", async () => {
    const user = userEvent.setup();
    const uploadDocuments = vi.fn().mockRejectedValue(new ApiError(400, "File too big", { document: "File too big" }));
    render(<DocumentsStep api={{ uploadDocuments }} documents={["passport"]} onSubmitted={vi.fn()} />);
    await user.upload(screen.getByLabelText(/front/i), png());
    await user.click(screen.getByRole("button", { name: /upload/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("File too big");
  });

  it("returns to the checklist only after every requested document is uploaded", async () => {
    const user = userEvent.setup();
    const uploadDocuments = vi.fn().mockResolvedValue(undefined);
    const onSubmitted = vi.fn();
    render(<DocumentsStep api={{ uploadDocuments }} documents={["passport", "visa"]} onSubmitted={onSubmitted} />);
    const passport = within(screen.getByRole("group", { name: /passport/i }));
    await user.upload(passport.getByLabelText(/front/i), png());
    await user.click(passport.getByRole("button", { name: /upload/i }));
    await vi.waitFor(() => expect(uploadDocuments).toHaveBeenCalledTimes(1));
    expect(await passport.findByText("Uploaded")).toBeInTheDocument();
    expect(onSubmitted).not.toHaveBeenCalled();

    const visa = within(screen.getByRole("group", { name: /visa/i }));
    await user.upload(visa.getByLabelText(/front/i), png());
    await user.click(visa.getByRole("button", { name: /upload/i }));
    await vi.waitFor(() => expect(onSubmitted).toHaveBeenCalledTimes(1));
  });
});
