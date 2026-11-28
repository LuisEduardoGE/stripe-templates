import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DocumentsPage } from "./DocumentsPage";
import { makeMe, steps } from "./testUtils";
import type { Me } from "./types";

const png = (name: string) => new File(["x"], name, { type: "image/png" });

function fakeApi(documents: Me["documents"]) {
  return {
    me: vi
      .fn()
      .mockResolvedValue(makeMe({ documents, steps: steps({ documents: documents.length ? "problem" : "done" }) })),
    uploadDocuments: vi.fn().mockResolvedValue(undefined),
  };
}

describe("DocumentsPage", () => {
  it("lists every document Stripe asks for, plus a picker to send a new identity card", async () => {
    render(<DocumentsPage api={fakeApi(["passport", "visa"])} />);
    expect(await screen.findByRole("group", { name: /passport/i })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /visa/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Send a new document" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /identity card/i })).toBeInTheDocument();
  });

  it("does not show the identity card twice when Stripe asks for it", async () => {
    render(<DocumentsPage api={fakeApi(["primary_verification"])} />);
    expect(await screen.findAllByRole("group", { name: /identity card/i })).toHaveLength(1);
  });

  it("re-sends an identity card after a rejection and reloads the status", async () => {
    const user = userEvent.setup();
    const api = fakeApi([]);
    render(<DocumentsPage api={api} />);
    expect(await screen.findByText("Stripe isn't asking for any documents right now.")).toBeInTheDocument();
    await user.upload(screen.getByLabelText(/front of the card/i), png("front.png"));
    await user.upload(screen.getByLabelText(/back of the card/i), png("back.png"));
    await user.click(screen.getByRole("button", { name: /upload identity card/i }));
    await vi.waitFor(() => expect(api.uploadDocuments).toHaveBeenCalledTimes(1));
    expect(api.uploadDocuments.mock.calls[0][0].document).toBe("primary_verification");
    await vi.waitFor(() => expect(api.me).toHaveBeenCalledTimes(2));
  });
});
