import { PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { useCallback, useState, type FormEvent } from "react";
import { Button } from "../../components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../components/ui/card";
import type { Api } from "./api";
import { brandName, formatEur } from "./format";
import { FormAlert, useSubmit } from "./formParts";
import { ManagedRow } from "./ManagedRow";
import { StripeProvider } from "./StripeProvider";
import type { TestCharge } from "./types";
import { useMe } from "./useMe";
import { useResource } from "./useResource";

interface BillingCardsProps {
  api: Pick<
    Api,
    "me" | "billingSetupIntent" | "billingCards" | "setDefaultBillingCard" | "removeBillingCard" | "billingTestCharge"
  >;
}

const expiry = (month: number, year: number) => `Expires ${String(month).padStart(2, "0")}/${year}`;

/** Settings → Billing: the cards the platform charges the seller with. Card data goes to Stripe only. */
export function BillingCards({ api }: BillingCardsProps) {
  const { me, error: meError } = useMe(api, { poll: false });
  const load = useCallback(() => api.billingCards(), [api]);
  const { data: cards, error, reload } = useResource(load);
  const [clientSecret, setClientSecret] = useState<string | null>(null);

  const startAdding = useSubmit(
    async () => setClientSecret(await api.billingSetupIntent()),
    () => {},
    [],
  );

  let body;
  const loadError = error ?? (me ? null : meError ? new Error(meError) : null);
  if (loadError && !(cards && me)) body = <FormAlert message={loadError.message} />;
  else if (!cards || !me) body = <p className="text-sm text-muted-foreground">Loading…</p>;
  else {
    body = (
      <>
        <FormAlert message={error?.message ?? null} />
        {cards.length === 0 ? (
          <p className="text-sm text-muted-foreground">No card saved yet.</p>
        ) : (
          <ul>
            {cards.map((c) => (
              <ManagedRow
                key={c.id}
                label={`${brandName(c.brand)} •••• ${c.last4}`}
                detail={
                  <span className="text-sm text-muted-foreground tabular-nums">{expiry(c.exp_month, c.exp_year)}</span>
                }
                isDefault={c.default}
                onMakeDefault={() => api.setDefaultBillingCard(c.id)}
                onRemove={() => api.removeBillingCard(c.id)}
                onChanged={() => void reload()}
              />
            ))}
          </ul>
        )}
        {clientSecret ? (
          // Elements reads the client secret once, so each SetupIntent gets its own provider.
          <StripeProvider key={clientSecret} publishableKey={me.publishable_key} options={{ clientSecret }}>
            <AddBillingCard
              onSaved={() => {
                setClientSecret(null);
                void reload();
              }}
              onCancel={() => setClientSecret(null)}
            />
          </StripeProvider>
        ) : (
          <div className="flex flex-col gap-2">
            <FormAlert message={startAdding.error} />
            <div>
              <Button
                type="button"
                variant="outline"
                disabled={startAdding.busy}
                onClick={() => void startAdding.run()}
              >
                {startAdding.busy ? "Opening…" : "Add a card"}
              </Button>
            </div>
          </div>
        )}
        {me.test_mode && <TestChargeButton api={api} />}
      </>
    );
  }

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>Billing</CardTitle>
        <CardDescription>The card we charge for platform fees and subscriptions.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{body}</CardContent>
    </Card>
  );
}

function AddBillingCard({ onSaved, onCancel }: { onSaved: () => void; onCancel: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const { busy, error, run } = useSubmit(
    async () => {
      if (!stripe || !elements) throw new Error("The card form is still loading. Try again in a moment.");
      // Cards confirm in place (3-D Secure opens as a modal); only redirect-based methods would leave the page.
      const result = await stripe.confirmSetup({ elements, redirect: "if_required" });
      if (result.error) throw new Error(result.error.message ?? "Stripe could not save this card.");
    },
    onSaved,
    [],
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    void run();
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3 border-t border-border pt-4">
      <h3 className="text-sm font-medium">Add a card</h3>
      <FormAlert message={error} />
      <PaymentElement />
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save card"}
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Test mode only: a €9.90 off-session charge to the default card, as a subscription would make. */
function TestChargeButton({ api }: { api: Pick<Api, "billingTestCharge"> }) {
  const [charge, setCharge] = useState<TestCharge | null>(null);
  const { busy, error, run } = useSubmit(
    async () => {
      setCharge(null);
      setCharge(await api.billingTestCharge());
    },
    () => {},
    [],
  );
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-4">
      <FormAlert message={error} />
      {charge && (
        <p className="text-sm tabular-nums">
          Charged {formatEur(charge.amount)}: {charge.status}
        </p>
      )}
      <div>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => void run()}>
          {busy ? "Charging…" : "Charge test fee"}
        </Button>
      </div>
    </div>
  );
}
