import type { ReactNode } from "react";
import { vi } from "vitest";

// Stand-ins for @stripe/react-stripe-js and @stripe/stripe-js. Test files wire them up with
//   vi.mock("@stripe/react-stripe-js", async () => (await import("./stripeTestUtils")).reactStripeMock);
//   vi.mock("@stripe/stripe-js", async () => (await import("./stripeTestUtils")).stripeJsMock);
// No real Stripe.js is loaded and no card data exists: the card field is an empty placeholder.

export const cardElement = { kind: "card-element", clear: vi.fn() };

export const fakeElements = {
  getElement: vi.fn(() => cardElement),
};

export const fakeStripe = {
  createToken: vi.fn(),
  confirmSetup: vi.fn(),
};

/** Props each mocked <Elements> was rendered with, newest last. */
export const elementsProps: { stripe: unknown; options: unknown }[] = [];

export const reactStripeMock = {
  Elements: ({ stripe, options, children }: { stripe: unknown; options?: unknown; children: ReactNode }) => {
    elementsProps.push({ stripe, options });
    return <div data-testid="stripe-elements">{children}</div>;
  },
  CardElement: () => <div data-testid="card-element" />,
  PaymentElement: () => <div data-testid="payment-element" />,
  useStripe: () => fakeStripe,
  useElements: () => fakeElements,
};

export const stripeJsMock = {
  loadStripe: vi.fn(async () => fakeStripe),
};

export function resetStripeMocks() {
  fakeStripe.createToken.mockReset();
  fakeStripe.confirmSetup.mockReset();
  fakeElements.getElement.mockClear();
  elementsProps.length = 0;
}
