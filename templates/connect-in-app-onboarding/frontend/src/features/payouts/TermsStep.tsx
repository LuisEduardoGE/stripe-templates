import { useId, useState, type FormEvent } from "react";
import { Button } from "../../components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../../components/ui/card";
import { Label } from "../../components/ui/label";
import type { Api } from "./api";
import { FormAlert, useSubmit } from "./formParts";

const AGREEMENTS = [
  {
    href: "https://stripe.com/connect-account/legal/full",
    label: "Connected Account Agreement",
  },
  { href: "https://stripe.com/legal/ssa", label: "Stripe Services Agreement" },
] as const;

interface TermsStepProps {
  api: Pick<Api, "acceptTerms">;
  onSubmitted: () => void;
}

/** The seller accepts Stripe's terms inside our UI. The links are the legal text, not a Stripe-hosted flow. */
export function TermsStep({ api, onSubmitted }: TermsStepProps) {
  const id = useId();
  const [accepted, setAccepted] = useState(false);
  const { busy, error, run } = useSubmit(() => api.acceptTerms(), onSubmitted, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    void run();
  }

  return (
    <Card className="max-w-xl">
      <form onSubmit={submit} className="flex flex-col gap-6">
        <CardHeader>
          <CardTitle>Stripe terms</CardTitle>
          <CardDescription>Stripe processes your payouts, so you need to agree to its terms first.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <FormAlert message={error} />
          <ul className="list-disc pl-5 text-sm">
            {AGREEMENTS.map((a) => (
              <li key={a.href}>
                <a
                  href={a.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {a.label}
                </a>
              </li>
            ))}
          </ul>
          <div className="flex items-start gap-3">
            <input
              id={`${id}-accept`}
              type="checkbox"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
              className="mt-0.5 size-4"
            />
            <Label htmlFor={`${id}-accept`} className="font-normal leading-snug">
              I have read and agree to these agreements.
            </Label>
          </div>
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={!accepted || busy}>
            {busy ? "Saving…" : "Accept and continue"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
