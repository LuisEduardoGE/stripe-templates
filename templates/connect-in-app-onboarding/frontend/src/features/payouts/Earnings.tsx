import { useCallback, useId, useState, type ReactNode } from "react";
import { Button } from "../../components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../components/ui/card";
import type { Api } from "./api";
import { formatDate, formatEur } from "./format";
import { FormAlert, InfoNotice, useSubmit } from "./formParts";
import { createPayoutKeys, InstantPayoutDialog } from "./InstantPayoutDialog";
import type { TestPayment } from "./types";
import { isNotVerifiedYet, useResource } from "./useResource";

interface EarningsProps {
  api: Pick<Api, "payouts" | "testPayment" | "instantPayout">;
  testMode: boolean;
}

/** Balance, recent transfers and payout history in EUR, with Pay out now and (test mode) a test payment. */
export function Earnings({ api, testMode }: EarningsProps) {
  const load = useCallback(() => api.payouts(), [api]);
  const { data, error, reload } = useResource(load);
  // Instant-payout idempotency keys live as long as this screen, not one dialog opening.
  const [payoutKeys] = useState(createPayoutKeys);

  if (isNotVerifiedYet(error)) return <InfoNotice message={error!.message} />;
  if (error && !data) return <FormAlert message={error.message} />;
  if (!data) return <p className="text-sm text-muted-foreground">Loading earnings…</p>;

  const instantCards = data.methods.filter((m) => m.kind === "card" && m.instant);
  const refresh = () => void reload();

  return (
    <>
      <Region title="Earnings" description="Your Stripe balance. Scheduled payouts go to your bank account.">
        <FormAlert message={error?.message ?? null} />
        <dl className="grid grid-cols-3 gap-4">
          <Amount label="Available" cents={data.available} />
          <Amount label="Pending" cents={data.pending} />
          <Amount label="Instant available" cents={data.instant_available} />
        </dl>
        {instantCards.length > 0 && data.instant_available > 0 && (
          <div>
            <InstantPayoutDialog
              api={api}
              keys={payoutKeys}
              cards={instantCards}
              instantAvailable={data.instant_available}
              onPaid={refresh}
            />
          </div>
        )}
        {testMode && <TestPaymentButton api={api} onSent={refresh} />}
      </Region>

      <Region title="Recent transfers">
        {data.transfers.length === 0 ? (
          <p className="text-sm text-muted-foreground">No transfers yet.</p>
        ) : (
          <ul className="text-sm">
            {data.transfers.map((t) => (
              <li key={t.id} className="flex justify-between border-b border-border py-2 last:border-b-0">
                <span>{formatDate(t.created)}</span>
                <span className="tabular-nums">{formatEur(t.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </Region>

      <Region title="Payout history">
        {data.payouts.length === 0 ? (
          <p className="text-sm text-muted-foreground">No payouts yet.</p>
        ) : (
          <ul className="text-sm">
            {data.payouts.map((p) => (
              <li key={p.id} className="flex flex-wrap gap-x-3 border-b border-border py-2 last:border-b-0">
                <span className="tabular-nums font-medium">{formatEur(p.amount)}</span>
                <span>{p.status}</span>
                {p.method && <span className="text-muted-foreground">{p.method}</span>}
                {p.destination_last4 && <span className="text-muted-foreground">•••• {p.destination_last4}</span>}
                {p.arrival_date != null && <span className="ml-auto">{formatDate(p.arrival_date)}</span>}
              </li>
            ))}
          </ul>
        )}
      </Region>
    </>
  );
}

function Region({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <Card>
        <CardHeader>
          <CardTitle id={id}>{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">{children}</CardContent>
      </Card>
    </section>
  );
}

function Amount({ label, cents }: { label: string; cents: number }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums">{formatEur(cents)}</dd>
    </div>
  );
}

/** Test mode only: a €25.00 charge to Stripe's test card, paid out to this seller minus the platform fee. */
function TestPaymentButton({ api, onSent }: { api: Pick<Api, "testPayment">; onSent: () => void }) {
  const [sent, setSent] = useState<TestPayment | null>(null);
  const { busy, error, run } = useSubmit(
    async () => {
      setSent(null);
      setSent(await api.testPayment());
    },
    onSent,
    [],
  );
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-4">
      <FormAlert message={error} />
      {sent && (
        <p className="text-sm tabular-nums">
          Test payment sent: {formatEur(sent.amount)}, platform fee {formatEur(sent.fee)}, you receive{" "}
          {formatEur(sent.net)}.
        </p>
      )}
      <div>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => void run()}>
          {busy ? "Sending…" : "Send test payment"}
        </Button>
      </div>
    </div>
  );
}
