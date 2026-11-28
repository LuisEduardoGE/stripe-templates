import { AlertCircle, Info } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Alert, AlertDescription } from "../../components/ui/alert";
import { Label } from "../../components/ui/label";
import { ApiError } from "./api";

/**
 * Runs a form's submit action. An `ApiError` with `fieldErrors` goes under the matching inputs.
 * Any other failure (e.g. Stripe rejecting an IBAN), or a field error naming something this form
 * does not render (`rendered` lists the names it does), becomes one form-level message too.
 * A second `run()` while one is in flight (e.g. Enter pressed again) does nothing.
 */
export function useSubmit(action: () => Promise<unknown>, onDone: () => void, rendered: readonly string[]) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  // A ref, not `busy`: two submits in the same tick both see the old state.
  const inFlight = useRef(false);

  async function run() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      await action();
      onDone();
    } catch (e) {
      const keys = e instanceof ApiError ? Object.keys(e.fieldErrors) : [];
      if (e instanceof ApiError && keys.length > 0) setFieldErrors(e.fieldErrors);
      if (keys.length === 0 || keys.some((k) => !rendered.includes(k))) {
        setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return { busy, error, fieldErrors, run };
}

export function FormAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <Alert variant="destructive">
      <AlertCircle aria-hidden />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

/** A normal state worth explaining (e.g. waiting for Stripe), announced politely rather than as an error. */
export function InfoNotice({ message, className }: { message: string; className?: string }) {
  return (
    <Alert role="status" className={className}>
      <Info aria-hidden />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

export const errorIdFor = (id: string) => `${id}-error`;

/** A label, one control and its error message, wired for screen readers. */
export function FieldRow({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      <FieldError id={errorIdFor(id)} message={error} />
    </div>
  );
}

export function FieldError({ id, message }: { id: string; message?: string | null }) {
  if (!message) return null;
  return (
    <p id={id} className="text-sm text-destructive">
      {message}
    </p>
  );
}

export const invalidProps = (id: string, error?: string | null) =>
  error ? { "aria-invalid": true as const, "aria-describedby": errorIdFor(id) } : {};
