import { useId, useState, type FormEvent } from "react";
import { Button } from "../../components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../components/ui/card";
import { Input } from "../../components/ui/input";
import type { Api } from "./api";
import { FieldRow, FormAlert, invalidProps, useSubmit } from "./formParts";
import type { DocumentKey } from "./types";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const TYPES = ["image/png", "image/jpeg"];

const DOCUMENT_TITLES: Record<DocumentKey, string> = {
  primary_verification: "Identity card",
  secondary_verification: "Second ID, for example a driving licence",
  passport: "Passport",
  visa: "Visa",
  company_authorization: "Company authorization",
};

/** Identity cards are photographed on both sides; the others are one or more pages the API takes as front only. */
const TWO_SIDED: DocumentKey[] = ["primary_verification", "secondary_verification"];

/** Returns the reason a file cannot be sent, or null. The API checks again; this saves a round trip. */
export function fileProblem(file: File): string | null {
  if (!TYPES.includes(file.type)) return "Use a PNG or JPEG image";
  if (file.size > MAX_UPLOAD_BYTES) return "The file must be 10 MB or smaller";
  return null;
}

interface DocumentsStepProps {
  api: Pick<Api, "uploadDocuments">;
  documents: DocumentKey[];
  onSubmitted: () => void;
  title?: string;
  description?: string;
}

const UPLOAD_HINT = "Upload a clear photo in which every corner is visible. PNG or JPEG, up to 10 MB.";

/** One picker per document Stripe asked for; each uploads on its own. */
export function DocumentsStep({
  api,
  documents,
  onSubmitted,
  title = "Documents",
  description = UPLOAD_HINT,
}: DocumentsStepProps) {
  const [uploaded, setUploaded] = useState<ReadonlySet<DocumentKey>>(new Set());

  function markUploaded(key: DocumentKey) {
    const next = new Set(uploaded).add(key);
    setUploaded(next);
    if (documents.every((d) => next.has(d))) onSubmitted();
  }

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {documents.map((key) => (
          <DocumentPicker
            key={key}
            api={api}
            document={key}
            done={uploaded.has(key)}
            onSubmitted={() => markUploaded(key)}
          />
        ))}
      </CardContent>
    </Card>
  );
}

function DocumentPicker({
  api,
  document: key,
  done,
  onSubmitted,
}: {
  api: Pick<Api, "uploadDocuments">;
  document: DocumentKey;
  done: boolean;
  onSubmitted: () => void;
}) {
  const id = useId();
  const twoSided = TWO_SIDED.includes(key);
  const [front, setFront] = useState<File | null>(null);
  const [back, setBack] = useState<File | null>(null);
  const [local, setLocal] = useState<Record<string, string>>({});
  const title = DOCUMENT_TITLES[key];

  const { busy, error, fieldErrors, run } = useSubmit(
    () => {
      if (!front) throw new Error("Add a photo of the front");
      const input = { document: key, front, ...(back ? { back } : {}) };
      return api.uploadDocuments(input);
    },
    onSubmitted,
    twoSided ? ["front", "back"] : ["front"],
  );

  function pick(slot: "front" | "back", file: File | undefined) {
    const set = slot === "front" ? setFront : setBack;
    const problem = file ? fileProblem(file) : null;
    setLocal((prev) => {
      const next = { ...prev };
      if (problem) next[slot] = problem;
      else delete next[slot];
      return next;
    });
    set(file && !problem ? file : null);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const missing: Record<string, string> = {};
    if (!front && !local.front) missing.front = "Add a photo of the front";
    if (twoSided && !back && !local.back) missing.back = "Add a photo of the back";
    if (Object.keys(missing).length > 0 || local.front || local.back) {
      setLocal((prev) => ({ ...prev, ...missing }));
      return;
    }
    void run();
  }

  const slots: ("front" | "back")[] = twoSided ? ["front", "back"] : ["front"];
  return (
    <form onSubmit={submit} noValidate>
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-sm font-medium">{title}</legend>
        <FormAlert message={error} />
        {done && <p className="text-sm text-emerald-700">Uploaded</p>}
        {slots.map((slot) => {
          const fieldId = `${id}-${slot}`;
          const message = local[slot] ?? fieldErrors[slot];
          return (
            <FieldRow
              key={slot}
              id={fieldId}
              label={twoSided ? (slot === "front" ? "Front of the card" : "Back of the card") : "Front page"}
              error={message}
            >
              <Input
                id={fieldId}
                type="file"
                accept={TYPES.join(",")}
                onChange={(e) => pick(slot, e.target.files?.[0])}
                {...invalidProps(fieldId, message)}
              />
            </FieldRow>
          );
        })}
        <div>
          <Button type="submit" disabled={busy}>
            {busy ? "Uploading…" : `Upload ${title.split(",")[0].toLowerCase()}`}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
