import { useId, useRef, useState, type FormEvent } from "react";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import type { Api } from "./api";
import { formatDate, formatEur } from "./format";
import { FieldRow, FormAlert, invalidProps, useSubmit } from "./formParts";
import { methodLabel } from "./PayoutMethods";
import type { InstantPayout, PayoutMethod } from "./types";

export const STRIPE_PRICING_URL = "https://stripe.com/pricing#connect";

const NATIVE_SELECT =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-base shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm";

interface InstantPayoutDialogProps {
  api: Pick<Api, "instantPayout">;
  /** Payout methods that support instant payouts (debit cards). */
  cards: PayoutMethod[];
  /** Cents. */
  instantAvailable: number;
  /** Runs after Stripe accepts the payout, e.g. to reload the balance. */
  onPaid?: () => void;
}

/** "Pay out now": an instant payout to a debit card, with Stripe's fee notice before confirming. */
export function InstantPayoutDialog({ api, cards, instantAvailable, onPaid }: InstantPayoutDialogProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button">Pay out now</Button>
      </DialogTrigger>
      <DialogContent>
        {/* Mounted per opening: a new opening starts with a fresh form and fresh idempotency keys. */}
        {open && <PayoutForm api={api} cards={cards} instantAvailable={instantAvailable} onPaid={onPaid} />}
      </DialogContent>
    </Dialog>
  );
}

/** "12.34" -> 1234; anything else -> null. */
function toCents(text: string): number | null {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

function PayoutForm({ api, cards, instantAvailable, onPaid }: InstantPayoutDialogProps) {
  const id = useId();
  const [destination, setDestination] = useState(cards[0]?.id ?? "");
  const [amount, setAmount] = useState((instantAvailable / 100).toFixed(2));
  const [amountError, setAmountError] = useState<string | null>(null);
  const [payout, setPayout] = useState<InstantPayout | null>(null);
  // One key per (opening, amount, card): a re-submit of the same payout (e.g. after a network error)
  // reuses it so Stripe pays at most once; a new amount or card is a new payout and gets a new key,
  // since Stripe rejects a reused key with different parameters. Going back to an amount tried earlier
  // in this opening reuses that amount's key, so an attempt that did reach Stripe is never paid twice.
  const keys = useRef(new Map<string, string>());

  function keyFor(cents: number): string {
    const slot = `${destination}:${cents}`;
    let key = keys.current.get(slot);
    if (!key) {
      key = globalThis.crypto.randomUUID();
      keys.current.set(slot, key);
    }
    return key;
  }

  const rendered = cards.length > 1 ? ["amount", "destination"] : ["amount"];
  const { busy, error, fieldErrors, run } = useSubmit(
    async () => {
      const cents = toCents(amount) ?? 0;
      setPayout(await api.instantPayout({ destination, amount: cents }, keyFor(cents)));
    },
    () => onPaid?.(),
    rendered,
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    const cents = toCents(amount);
    if (cents === null || cents <= 0) return setAmountError("Enter an amount in euros, for example 12.50");
    if (cents > instantAvailable) return setAmountError(`You can pay out at most ${formatEur(instantAvailable)} now`);
    setAmountError(null);
    void run();
  }

  if (payout) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Payout sent</DialogTitle>
          <DialogDescription>Stripe accepted the instant payout.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Payout</dt>
          <dd>
            <code>{payout.id}</code>
          </dd>
          <dt className="text-muted-foreground">Amount</dt>
          <dd className="tabular-nums">{formatEur(payout.amount)}</dd>
          {payout.arrival_date != null && (
            <>
              <dt className="text-muted-foreground">Arrives</dt>
              <dd>{formatDate(payout.arrival_date)}</dd>
            </>
          )}
        </dl>
        <p className="text-sm">Status: {payout.status}</p>
        {payout.fee != null && <p className="text-sm tabular-nums">Stripe's fee: {formatEur(payout.fee)}</p>}
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Done
            </Button>
          </DialogClose>
        </DialogFooter>
      </>
    );
  }

  const amountId = `${id}-amount`;
  const amountMessage = amountError ?? fieldErrors.amount;
  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Pay out now</DialogTitle>
        <DialogDescription>
          {formatEur(instantAvailable)} available for instant payout. It usually arrives within minutes.
        </DialogDescription>
      </DialogHeader>
      <FormAlert message={error} />
      {cards.length > 1 ? (
        <FieldRow id={`${id}-destination`} label="Debit card" error={fieldErrors.destination}>
          <select
            id={`${id}-destination`}
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            className={NATIVE_SELECT}
            {...invalidProps(`${id}-destination`, fieldErrors.destination)}
          >
            {cards.map((c) => (
              <option key={c.id} value={c.id}>
                {methodLabel(c)}
              </option>
            ))}
          </select>
        </FieldRow>
      ) : (
        <p className="text-sm">To {cards[0] ? methodLabel(cards[0]) : "your debit card"}</p>
      )}
      <FieldRow id={amountId} label="Amount (EUR)" error={amountMessage}>
        <Input
          id={amountId}
          type="number"
          inputMode="decimal"
          min="0.01"
          max={(instantAvailable / 100).toFixed(2)}
          step="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="tabular-nums"
          {...invalidProps(amountId, amountMessage)}
        />
      </FieldRow>
      <p className="text-sm text-muted-foreground">
        Stripe charges a fee for instant payouts. See{" "}
        <a href={STRIPE_PRICING_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
          Stripe's pricing
        </a>{" "}
        for the current rate.
      </p>
      <DialogFooter>
        <Button type="submit" disabled={busy}>
          {busy ? "Paying out…" : "Confirm payout"}
        </Button>
      </DialogFooter>
    </form>
  );
}
