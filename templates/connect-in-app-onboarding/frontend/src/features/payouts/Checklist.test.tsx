import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Checklist } from "./Checklist";
import { field, makeMe, Providers } from "./testUtils";
import type { StepState } from "./types";

function renderChecklist(me = makeMe()) {
  return render(
    <Providers>
      <Checklist me={me} />
    </Providers>,
  );
}

const row = (title: RegExp) => screen.getByRole("listitem", { name: title });

describe("Checklist", () => {
  it.each([
    ["done", "Done"],
    ["todo", "To do"],
    ["review", "Being reviewed"],
    ["later", "Later"],
    ["problem", "Problem"],
  ] as const)("shows the %s badge", (state, label) => {
    renderChecklist(makeMe({ steps: [{ id: "terms", state, errors: [] }] }));
    expect(within(row(/stripe terms/i)).getByText(label)).toBeInTheDocument();
  });

  it("shows Stripe's reasons under the step", () => {
    const steps: StepState[] = [
      {
        id: "documents",
        state: "problem",
        errors: ["The photo is too blurry"],
      },
    ];
    renderChecklist(makeMe({ steps }));
    expect(within(row(/documents/i)).getByText("The photo is too blurry")).toBeInTheDocument();
  });

  it("lists documents and extra rows only when they are present", () => {
    renderChecklist(makeMe({ steps: [{ id: "terms", state: "done", errors: [] }] }));
    expect(screen.queryByText("Documents")).not.toBeInTheDocument();
    expect(screen.queryByText("Extra info")).not.toBeInTheDocument();
  });

  it("names the later requirements on a non-blocking extra row", () => {
    renderChecklist(
      makeMe({
        steps: [
          { id: "terms", state: "done", errors: [] },
          { id: "extra", state: "later", errors: [] },
        ],
        later: [field("identity.individual.phone", "phone", { label: "Phone" })],
      }),
    );
    expect(within(row(/extra info/i)).getByText("Later")).toBeInTheDocument();
    expect(within(row(/extra info/i)).getByText(/Phone/)).toBeInTheDocument();
  });

  it("links a todo row to its step and not a done one", () => {
    renderChecklist(
      makeMe({
        steps: [
          { id: "terms", state: "done", errors: [] },
          { id: "bank", state: "todo", errors: [] },
        ],
      }),
    );
    expect(within(row(/bank account/i)).getByRole("link")).toHaveAttribute("href", "/payouts/step/bank");
    expect(within(row(/stripe terms/i)).queryByRole("link")).not.toBeInTheDocument();
  });

  it("links a problem row so the seller can fix it", () => {
    renderChecklist(
      makeMe({
        steps: [{ id: "details", state: "problem", errors: ["Name mismatch"] }],
      }),
    );
    expect(within(row(/your details/i)).getByRole("link")).toHaveAttribute("href", "/payouts/step/details");
  });

  it("shows the support card for unknown requirements, with no Stripe link", () => {
    const { container } = renderChecklist(makeMe({ unknown: ["company.tax_id"] }));
    expect(screen.getByText("We need to check one more thing with you")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "support@example.com" })).toHaveAttribute(
      "href",
      "mailto:support@example.com",
    );
    expect(container.innerHTML).not.toMatch(/stripe\.com/);
  });

  it("omits the support card when nothing is unknown", () => {
    renderChecklist();
    expect(screen.queryByText("We need to check one more thing with you")).not.toBeInTheDocument();
  });
});
