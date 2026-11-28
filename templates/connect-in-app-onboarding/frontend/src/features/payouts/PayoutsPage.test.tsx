import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { OnboardingStepPage } from "./OnboardingStepPage";
import { PayoutsPage } from "./PayoutsPage";
import { field, makeMe, Providers, steps } from "./testUtils";

describe("PayoutsPage", () => {
  it("shows the checklist until ready", async () => {
    const api = {
      me: vi.fn().mockResolvedValue(makeMe({ steps: steps({ terms: "todo" }) })),
    };
    render(
      <Providers>
        <PayoutsPage api={api} />
      </Providers>,
    );
    expect(await screen.findByText("Set up payouts")).toBeInTheDocument();
    expect(screen.queryByText("Ready to get paid")).not.toBeInTheDocument();
  });

  it("shows the Ready to get paid banner and its slot once ready", async () => {
    const api = {
      me: vi.fn().mockResolvedValue(makeMe({ ready: true, steps: steps({ terms: "done" }) })),
    };
    render(
      <Providers>
        <PayoutsPage api={api}>
          <p>earnings here</p>
        </PayoutsPage>
      </Providers>,
    );
    expect(await screen.findByText("Ready to get paid")).toBeInTheDocument();
    expect(screen.getByText("earnings here")).toBeInTheDocument();
    expect(screen.queryByText("Set up payouts")).not.toBeInTheDocument();
  });

  it("shows a load error", async () => {
    const api = { me: vi.fn().mockRejectedValue(new Error("offline")) };
    render(
      <Providers>
        <PayoutsPage api={api} />
      </Providers>,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("offline");
  });
});

describe("OnboardingStepPage", () => {
  const base = {
    acceptTerms: vi.fn(),
    submitFields: vi.fn(),
    addBank: vi.fn(),
    uploadDocuments: vi.fn(),
  };

  it("renders the details form from /me and returns to the checklist after saving", async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();
    const submitFields = vi.fn().mockResolvedValue(undefined);
    const me = makeMe({
      fields: [field("given", "text", { label: "First name" })],
    });
    render(
      <Providers navigate={navigate}>
        <OnboardingStepPage api={{ ...base, submitFields, me: vi.fn().mockResolvedValue(me) }} step="details" />
      </Providers>,
    );
    await user.type(await screen.findByLabelText("First name"), "Jenny");
    await user.click(screen.getByRole("button", { name: /save and continue/i }));
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith("/payouts"));
    expect(submitFields).toHaveBeenCalledWith({ given: "Jenny" });
  });

  it("says so for an unknown step", () => {
    render(
      <Providers>
        <OnboardingStepPage api={{ ...base, me: vi.fn().mockResolvedValue(makeMe()) }} step="nope" />
      </Providers>,
    );
    expect(screen.getByText("That step does not exist.")).toBeInTheDocument();
  });
});
