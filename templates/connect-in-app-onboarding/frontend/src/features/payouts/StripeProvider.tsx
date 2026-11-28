import { Elements } from "@stripe/react-stripe-js";
import { loadStripe, type Stripe, type StripeElementsOptions } from "@stripe/stripe-js";
import { useEffect, useState, type ReactNode } from "react";

// One Stripe.js instance per publishable key for the page's lifetime. Filled from an effect only, so
// importing this module or rendering it on a server never loads Stripe.js.
const instances = new Map<string, Promise<Stripe | null>>();

function stripeFor(publishableKey: string): Promise<Stripe | null> {
  let instance = instances.get(publishableKey);
  if (!instance) {
    instance = loadStripe(publishableKey);
    instances.set(publishableKey, instance);
  }
  return instance;
}

interface StripeProviderProps {
  /** `me.publishable_key`. */
  publishableKey: string;
  /** Elements options, e.g. `{clientSecret}` for the Payment Element. Read once, when Elements mounts. */
  options?: StripeElementsOptions;
  children: ReactNode;
}

/** Provides Stripe Elements to its children. Card data stays inside Stripe's iframes. */
export function StripeProvider({ publishableKey, options, children }: StripeProviderProps) {
  const [loaded, setLoaded] = useState<{ key: string; stripe: Promise<Stripe | null> } | null>(null);

  useEffect(() => {
    let live = true;
    const stripe = stripeFor(publishableKey);
    // Set after this effect returns (not inside it), like useMe's first load.
    void Promise.resolve().then(() => {
      if (live) setLoaded({ key: publishableKey, stripe });
    });
    return () => {
      live = false;
    };
  }, [publishableKey]);

  const stripe = loaded?.key === publishableKey ? loaded.stripe : null;
  // Elements accepts its stripe prop once (null first is allowed): a new key gets a new Elements.
  return (
    <Elements key={publishableKey} stripe={stripe} options={options}>
      {children}
    </Elements>
  );
}
