import { AlertCircle } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { usePayoutsNavigate } from "./navigation";
import { Alert, AlertDescription } from "../../components/ui/alert";
import { Button } from "../../components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../../components/ui/card";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { ApiError, type Api } from "./api";

interface SignupPageProps {
  api: Pick<Api, "signup">;
  /** Where to go once the seller account exists. */
  next?: string;
}

/** Creates the seller (and their Stripe account) and signs them in. */
export function SignupPage({ api, next = "/payouts" }: SignupPageProps) {
  const navigate = usePayoutsNavigate();
  const id = useId();
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      await api.signup({ email, display_name: displayName });
      navigate(next);
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length > 0) setFieldErrors(e.fieldErrors);
      else setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-sm">
        <form onSubmit={submit} noValidate className="flex flex-col gap-6">
          <CardHeader>
            <CardTitle>Start selling</CardTitle>
            <CardDescription>Create your seller account. You can finish setting up payouts right after.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {error && (
              <Alert variant="destructive">
                <AlertCircle aria-hidden />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <TextField
              id={`${id}-email`}
              label="Email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={setEmail}
              error={fieldErrors.email}
            />
            <TextField
              id={`${id}-name`}
              label="Shop name"
              autoComplete="organization"
              value={displayName}
              onChange={setDisplayName}
              error={fieldErrors.display_name}
            />
          </CardContent>
          <CardFooter>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "Creating account…" : "Create seller account"}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </main>
  );
}

interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  type?: string;
  autoComplete?: string;
}

function TextField({ id, label, value, onChange, error, type = "text", autoComplete }: TextFieldProps) {
  const errorId = `${id}-error`;
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
      />
      {error && (
        <p id={errorId} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
