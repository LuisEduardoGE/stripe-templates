import type { ReactNode } from "react";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { FormAlert, useSubmit } from "./formParts";

interface ManagedRowProps {
  label: string;
  detail?: ReactNode;
  isDefault: boolean;
  /** False hides Make default (a debit card can't take scheduled payouts). */
  canMakeDefault?: boolean;
  onMakeDefault: () => Promise<unknown>;
  onRemove: () => Promise<unknown>;
  /** Runs after a successful change, to reload the list. */
  onChanged: () => void;
}

/**
 * One saved payout method or card, with Make default and Remove. The default can't be removed (the
 * button is disabled; the API answers 409 if a stale list tries anyway and that message shows here).
 * Both buttons are disabled while either request runs.
 */
export function ManagedRow({
  label,
  detail,
  isDefault,
  canMakeDefault = true,
  onMakeDefault,
  onRemove,
  onChanged,
}: ManagedRowProps) {
  const makeDefault = useSubmit(onMakeDefault, onChanged, []);
  const remove = useSubmit(onRemove, onChanged, []);
  const busy = makeDefault.busy || remove.busy;

  return (
    <li className="flex flex-col gap-2 border-b border-border py-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium tabular-nums">{label}</span>
        {isDefault && <Badge variant="secondary">Default</Badge>}
        {detail}
        <span className="ml-auto flex gap-2">
          {!isDefault && canMakeDefault && (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void makeDefault.run()}>
              {makeDefault.busy ? "Saving…" : "Make default"}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy || isDefault}
            title={isDefault ? "Make another one the default first" : undefined}
            onClick={() => void remove.run()}
          >
            {remove.busy ? "Removing…" : "Remove"}
          </Button>
        </span>
      </div>
      <FormAlert message={makeDefault.error ?? remove.error} />
    </li>
  );
}
