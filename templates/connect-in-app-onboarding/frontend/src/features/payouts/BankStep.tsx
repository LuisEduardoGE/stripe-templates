import { useId, useState, type FormEvent } from "react";
import { Button } from "../../components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../../components/ui/card";
import { Input } from "../../components/ui/input";
import type { Api } from "./api";
import { FieldRow, FormAlert, invalidProps, useSubmit } from "./formParts";

interface BankStepProps {
  api: Pick<Api, "addBank">;
  onSubmitted: () => void;
}

/** Adds the IBAN payouts go to. The IBAN is sent to our API, which hands it to Stripe. */
export function BankStep({ api, onSubmitted }: BankStepProps) {
  const id = useId();
  const [iban, setIban] = useState("");
  const [holder, setHolder] = useState("");
  const { busy, error, fieldErrors, run } = useSubmit(() => api.addBank({ iban, holder }), onSubmitted, [
    "iban",
    "holder",
  ]);

  function submit(event: FormEvent) {
    event.preventDefault();
    void run();
  }

  return (
    <Card className="max-w-xl">
      <form onSubmit={submit} noValidate className="flex flex-col gap-6">
        <CardHeader>
          <CardTitle>Bank account</CardTitle>
          <CardDescription>Your earnings are paid out to this IBAN.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <FormAlert message={error} />
          <FieldRow id={`${id}-iban`} label="IBAN" error={fieldErrors.iban}>
            <Input
              id={`${id}-iban`}
              value={iban}
              onChange={(e) => setIban(e.target.value)}
              placeholder="BE68 5390 0754 7034"
              autoComplete="off"
              className="tabular-nums"
              {...invalidProps(`${id}-iban`, fieldErrors.iban)}
            />
          </FieldRow>
          <FieldRow id={`${id}-holder`} label="Name on the account" error={fieldErrors.holder}>
            <Input
              id={`${id}-holder`}
              value={holder}
              onChange={(e) => setHolder(e.target.value)}
              autoComplete="name"
              {...invalidProps(`${id}-holder`, fieldErrors.holder)}
            />
          </FieldRow>
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save bank account"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
