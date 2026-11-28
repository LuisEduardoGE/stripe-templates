import { AlertCircle } from "lucide-react";
import { Alert, AlertDescription } from "../../components/ui/alert";
import { Button } from "../../components/ui/button";
import type { Api } from "./api";
import { BankStep } from "./BankStep";
import { DocumentsStep } from "./DocumentsStep";
import { FieldsForm } from "./FieldsForm";
import { STEP_TITLES } from "./format";
import { PayoutsLink, usePayoutsNavigate } from "./navigation";
import { TermsStep } from "./TermsStep";
import type { StepId } from "./types";
import { useMe } from "./useMe";

interface OnboardingStepPageProps {
  api: Pick<Api, "me" | "acceptTerms" | "submitFields" | "addBank" | "uploadDocuments">;
  /** The `:step` URL segment, read by the host app's router. */
  step: string | undefined;
}

const isStep = (value: string | undefined): value is StepId => !!value && value in STEP_TITLES;

/** One onboarding screen. Each form returns to the checklist, which polls while Stripe reviews. */
export function OnboardingStepPage({ api, step }: OnboardingStepPageProps) {
  const navigate = usePayoutsNavigate();
  const { me, error } = useMe(api, { poll: false });
  const done = () => navigate("/payouts");

  if (!isStep(step)) return <Notice message="That step does not exist." />;
  if (error && !me) return <Notice message={error} />;
  if (!me) return <p className="text-sm text-muted-foreground">Loading…</p>;

  switch (step) {
    case "terms":
      return <TermsStep api={api} onSubmitted={done} />;
    case "bank":
      return <BankStep api={api} onSubmitted={done} />;
    case "documents":
      return me.documents.length > 0 ? (
        <DocumentsStep api={api} documents={me.documents} onSubmitted={done} />
      ) : (
        <Notice message="No documents are needed right now." />
      );
    case "details":
    case "extra": {
      const fields = me.fields.filter((f) => f.step === step);
      if (fields.length === 0) return <Notice message="Nothing is needed here right now." />;
      return (
        <FieldsForm
          fields={fields}
          api={api}
          onSubmitted={done}
          title={STEP_TITLES[step]}
          description={step === "extra" ? "Stripe asked for a few more details." : undefined}
        />
      );
    }
  }
}

function Notice({ message }: { message: string }) {
  return (
    <div className="flex max-w-xl flex-col items-start gap-4">
      <Alert>
        <AlertCircle aria-hidden />
        <AlertDescription>{message}</AlertDescription>
      </Alert>
      <Button asChild variant="outline">
        <PayoutsLink to="/payouts">Back to setup</PayoutsLink>
      </Button>
    </div>
  );
}
