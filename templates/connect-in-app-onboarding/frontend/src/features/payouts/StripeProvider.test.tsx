import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { elementsProps, resetStripeMocks, stripeJsMock } from "./stripeTestUtils";

vi.mock("@stripe/react-stripe-js", async () => (await import("./stripeTestUtils")).reactStripeMock);
vi.mock("@stripe/stripe-js", async () => (await import("./stripeTestUtils")).stripeJsMock);

describe("StripeProvider", () => {
  beforeEach(() => {
    resetStripeMocks();
    stripeJsMock.loadStripe.mockClear();
  });

  it("does not load Stripe.js on import", async () => {
    await import("./StripeProvider");
    expect(stripeJsMock.loadStripe).not.toHaveBeenCalled();
  });

  it("loads Stripe once per publishable key, however often it mounts", async () => {
    const { StripeProvider } = await import("./StripeProvider");
    const first = render(
      <StripeProvider publishableKey="pk_test_one">
        <p>child</p>
      </StripeProvider>,
    );
    expect(screen.getByText("child")).toBeInTheDocument();
    await vi.waitFor(() => expect(elementsProps.at(-1)?.stripe).toBeInstanceOf(Promise));
    first.unmount();
    render(
      <StripeProvider publishableKey="pk_test_one">
        <p>again</p>
      </StripeProvider>,
    );
    await vi.waitFor(() => expect(elementsProps.at(-1)?.stripe).toBeInstanceOf(Promise));
    expect(stripeJsMock.loadStripe).toHaveBeenCalledTimes(1);
    expect(stripeJsMock.loadStripe).toHaveBeenCalledWith("pk_test_one");
  });

  it("starts with no Stripe instance (as on a server render) and passes Elements options through", async () => {
    const { StripeProvider } = await import("./StripeProvider");
    render(
      <StripeProvider publishableKey="pk_test_two" options={{ clientSecret: "seti_1_secret_x" }}>
        <p>child</p>
      </StripeProvider>,
    );
    expect(elementsProps[0]).toEqual({ stripe: null, options: { clientSecret: "seti_1_secret_x" } });
    await vi.waitFor(() => expect(elementsProps.at(-1)?.stripe).toBeInstanceOf(Promise));
    expect(stripeJsMock.loadStripe).toHaveBeenCalledWith("pk_test_two");
  });
});
