import type { ReactNode } from "react";
import { vi } from "vitest";
import { PayoutsNavigationProvider, type PayoutsLinkProps } from "./navigation";
import type { FieldSpec, Me, PayoutMethod, PayoutsOverview, StepState, StepStatus } from "./types";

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

export const iban: PayoutMethod = {
  id: "ba_1",
  kind: "bank",
  last4: "3000",
  brand: null,
  default: true,
  instant: false,
};

export const debitCard: PayoutMethod = {
  id: "card_1",
  kind: "card",
  last4: "5556",
  brand: "Visa",
  default: false,
  instant: true,
};

export function makeOverview(overrides: Partial<PayoutsOverview> = {}): PayoutsOverview {
  return {
    available: 2250,
    pending: 1000,
    instant_available: 1234,
    transfers: [],
    payouts: [],
    methods: [iban, debitCard],
    ...overrides,
  };
}

export function json(status: number, body?: unknown): Response {
  if (status === 204) return new Response(null, { status });
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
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
