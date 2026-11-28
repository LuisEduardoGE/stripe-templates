import { CardElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { useCallback, useState, type FormEvent } from "react";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../components/ui/card";
import type { Api } from "./api";
import { brandName } from "./format";
import { FormAlert, InfoNotice, useSubmit } from "./formParts";
import { ManagedRow } from "./ManagedRow";
import { StripeProvider } from "./StripeProvider";
import type { PayoutMethod } from "./types";
import { useMe } from "./useMe";
import { isNotVerifiedYet, useResource } from "./useResource";

export const DEBIT_CARD_NOTE = "Debit cards receive instant payouts only; your bank account receives the regular ones.";

/** "Bank account •••• 3000", "Visa debit card •••• 5556". */
export function methodLabel(method: PayoutMethod): string {
  if (method.kind === "bank") return `Bank account •••• ${method.last4}`;
  const brand = brandName(method.brand);
  return `${brand ? `${brand} debit card` : "Debit card"} •••• ${method.last4}`;
}

interface PayoutMethodsProps {
  api: Pick<Api, "me" | "payouts" | "addPayoutCard" | "setDefaultPayoutMethod" | "removePayoutMethod">;
}

/** Settings → Payout methods: the IBAN and debit cards, set default, remove, add a debit card. */
export function PayoutMethods({ api }: PayoutMethodsProps) {
  const { me, error: meError } = useMe(api, { poll: false });
  const load = useCallback(() => api.payouts(), [api]);
  const { data, error, reload } = useResource(load);

  let body;
  if (isNotVerifiedYet(error)) body = <InfoNotice message={error!.message} />;
  else if (error && !data) body = <FormAlert message={error.message} />;
  else if (!data) body = <p className="text-sm text-muted-foreground">Loading…</p>;
  else {
    body = (
      <>
        <FormAlert message={error?.message ?? null} />
        <p className="text-sm text-muted-foreground">{DEBIT_CARD_NOTE}</p>
        <ul>
          {data.methods.map((m) => (
            <ManagedRow
              key={m.id}
              label={methodLabel(m)}
              detail={m.instant ? <Badge variant="outline">Instant</Badge> : undefined}
              isDefault={m.default}
              canMakeDefault={m.kind === "bank"}
              onMakeDefault={() => api.setDefaultPayoutMethod(m.id)}
              onRemove={() => api.removePayoutMethod(m.id)}
              onChanged={() => void reload()}
            />
          ))}
        </ul>
        {!me && <FormAlert message={meError} />}
        {me && (
          <StripeProvider publishableKey={me.publishable_key}>
            <AddDebitCard api={api} onAdded={() => void reload()} />
          </StripeProvider>
        )}
      </>
    );
  }

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>Payout methods</CardTitle>
        <CardDescription>Where Stripe sends your earnings.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{body}</CardContent>
    </Card>
  );
}

/**
 * The card number goes from Stripe's iframe straight to Stripe, which returns a token; only the token
 * reaches the platform API.
 */
function AddDebitCard({ api, onAdded }: { api: Pick<Api, "addPayoutCard">; onAdded: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [added, setAdded] = useState<PayoutMethod | null>(null);

  const { busy, error, run } = useSubmit(
    async () => {
      setAdded(null);
      const card = elements?.getElement(CardElement);
      if (!stripe || !card) throw new Error("The card field is still loading. Try again in a moment.");
      const result = await stripe.createToken(card, { currency: "eur" });
      if (result.error || !result.token) throw new Error(result.error?.message ?? "Stripe could not read this card.");
      const method = await api.addPayoutCard(result.token.id);
      card.clear();
      setAdded(method);
    },
    onAdded,
    [],
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    void run();
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3 border-t border-border pt-4">
      <h3 className="text-sm font-medium">Add a debit card</h3>
      <FormAlert message={error} />
      <div className="rounded-md border border-input px-3 py-2.5">
        <CardElement options={{ hidePostalCode: true }} />
      </div>
      {added && (
        <p className="text-sm text-emerald-700">
          {methodLabel(added)} added.{added.instant && " It receives instant payouts."}
        </p>
      )}
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? "Adding…" : "Add debit card"}
        </Button>
      </div>
    </form>
  );
}
