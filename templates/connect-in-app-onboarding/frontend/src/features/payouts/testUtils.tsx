import type { ReactNode } from "react";
import { vi } from "vitest";
import { PayoutsNavigationProvider, type PayoutsLinkProps } from "./navigation";
import type { FieldSpec, Me, StepState, StepStatus } from "./types";

export function TestLink({ to, children, ...rest }: PayoutsLinkProps) {
  return (
    <a href={to} {...rest}>
      {children}
    </a>
  );
}

export function Providers({ children, navigate = vi.fn() }: { children: ReactNode; navigate?: (to: string) => void }) {
  return (
    <PayoutsNavigationProvider navigate={navigate} LinkComponent={TestLink}>
      {children}
    </PayoutsNavigationProvider>
  );
}

export function field(name: string, kind: FieldSpec["kind"], extra: Partial<FieldSpec> = {}): FieldSpec {
  return {
    field: name,
    label: name,
    kind,
    step: "details",
    options: [],
    error: null,
    ...extra,
  };
}

export function steps(states: Partial<Record<StepState["id"], StepStatus>>): StepState[] {
  return (["terms", "details", "bank", "documents", "extra"] as const).flatMap((id) =>
    states[id] ? [{ id, state: states[id], errors: [] }] : [],
  );
}

export function makeMe(overrides: Partial<Me> = {}): Me {
  return {
    seller: { id: 1, email: "a@b.c", display_name: "Shop" },
    steps: steps({ terms: "todo" }),
    fields: [],
    later: [],
    documents: [],
    unknown: [],
    ready: false,
    transfers: "pending",
    test_mode: true,
    publishable_key: "pk_test_x",
    ...overrides,
  };
}
