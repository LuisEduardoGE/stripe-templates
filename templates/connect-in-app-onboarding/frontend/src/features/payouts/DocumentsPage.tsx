import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../components/ui/card";
import type { Api } from "./api";
import { DocumentsStep } from "./DocumentsStep";
import { FormAlert } from "./formParts";
import { useMe } from "./useMe";

interface DocumentsPageProps {
  api: Pick<Api, "me" | "uploadDocuments">;
}

/**
 * Settings → Documents: every document Stripe asks for now, plus a picker to send a new identity card
 * (for example after Stripe rejected the first photo). Reloads the status after an upload.
 */
export function DocumentsPage({ api }: DocumentsPageProps) {
  const { me, error, refresh } = useMe(api, { poll: false });
  const reasons = me?.steps.find((s) => s.id === "documents")?.errors ?? [];
  const reload = () => void refresh();

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Documents</CardTitle>
          <CardDescription>Photos Stripe uses to verify your identity. They go straight to Stripe.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {error && !me && <FormAlert message={error} />}
          {!me && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
          {me && me.documents.length === 0 && (
            <p className="text-sm text-muted-foreground">Stripe isn't asking for any documents right now.</p>
          )}
          {reasons.length > 0 && (
            <ul className="list-disc pl-5 text-sm text-destructive">
              {reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      {me && me.documents.length > 0 && (
        <DocumentsStep api={api} documents={me.documents} onSubmitted={reload} title="Requested documents" />
      )}
      {me && !me.documents.includes("primary_verification") && (
        <DocumentsStep
          api={api}
          documents={["primary_verification"]}
          onSubmitted={reload}
          title="Send a new document"
          description="Send a new photo of your identity card, for example after Stripe could not read the first one."
        />
      )}
    </div>
  );
}
