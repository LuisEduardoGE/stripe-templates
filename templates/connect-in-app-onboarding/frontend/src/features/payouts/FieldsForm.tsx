import { useId, useState, type FormEvent } from "react";
import { Button } from "../../components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../../components/ui/card";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import type { Api } from "./api";
import { EU_COUNTRIES } from "./countries";
import { FieldError, FieldRow, FormAlert, errorIdFor, invalidProps, useSubmit } from "./formParts";
import type { FieldSpec } from "./types";

const NATIVE_SELECT =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-base shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive md:text-sm";

interface FieldsFormProps {
  fields: FieldSpec[];
  api: Pick<Api, "submitFields">;
  onSubmitted: () => void;
  title?: string;
  description?: string;
}

/** One input per field, chosen by the field's `kind`. Submits `{field: value}` for every field shown. */
export function FieldsForm({
  fields,
  api,
  onSubmitted,
  title = "Your details",
  description = "Stripe needs these to verify who gets paid.",
}: FieldsFormProps) {
  const id = useId();
  const [values, setValues] = useState<Record<string, string>>({});
  const { busy, error, fieldErrors, run } = useSubmit(
    () => api.submitFields(Object.fromEntries(fields.map((f) => [f.field, values[f.field] ?? ""]))),
    onSubmitted,
    fields.map((f) => f.field),
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    void run();
  }

  return (
    <Card className="max-w-xl">
      <form onSubmit={submit} noValidate className="flex flex-col gap-6">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <FormAlert message={error} />
          {fields.map((f, i) => (
            <FieldInput
              key={f.field}
              spec={f}
              id={`${id}-${i}`}
              value={values[f.field] ?? ""}
              error={fieldErrors[f.field] ?? f.error}
              onChange={(v) => setValues((prev) => ({ ...prev, [f.field]: v }))}
            />
          ))}
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save and continue"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

interface FieldInputProps {
  spec: FieldSpec;
  id: string;
  value: string;
  error: string | null | undefined;
  onChange: (value: string) => void;
}

function FieldInput({ spec, id, value, error, onChange }: FieldInputProps) {
  const { kind, label, options } = spec;
  const invalid = invalidProps(id, error);

  if (kind === "country") return <CountryField id={id} label={label} error={error} onChange={onChange} />;
  if (kind === "country_multi") return <CountryMultiField id={id} label={label} error={error} onChange={onChange} />;

  let control;
  if (kind === "select") {
    control = (
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={NATIVE_SELECT} {...invalid}>
        <option value="">Choose…</option>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    );
  } else {
    const props = {
      text: { type: "text" },
      url: { type: "url", placeholder: "https://" },
      email: { type: "email", autoComplete: "email" },
      date: { type: "date" },
      phone: {
        type: "tel",
        inputMode: "tel" as const,
        placeholder: "+32…",
        autoComplete: "tel",
      },
      id_number: {
        type: "text",
        placeholder: "85.07.30-033.28",
        autoComplete: "off",
      },
    }[kind];
    control = (
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="tabular-nums"
        {...props}
        {...invalid}
      />
    );
  }
  return (
    <FieldRow id={id} label={label} error={error}>
      {control}
    </FieldRow>
  );
}

const OTHER = "other";

function CountryField({
  id,
  label,
  error,
  onChange,
}: {
  id: string;
  label: string;
  error: string | null | undefined;
  onChange: (v: string) => void;
}) {
  const [choice, setChoice] = useState("");
  const [other, setOther] = useState("");
  return (
    <>
      <FieldRow id={id} label={label} error={error}>
        <select
          id={id}
          value={choice}
          onChange={(e) => {
            setChoice(e.target.value);
            onChange(e.target.value === OTHER ? other.trim().toUpperCase() : e.target.value);
          }}
          className={NATIVE_SELECT}
          {...invalidProps(id, error)}
        >
          <option value="">Choose…</option>
          {EU_COUNTRIES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
          <option value={OTHER}>Other…</option>
        </select>
      </FieldRow>
      {choice === OTHER && (
        <FieldRow id={`${id}-other`} label={`${label} (two-letter code)`}>
          <Input
            id={`${id}-other`}
            value={other}
            maxLength={2}
            placeholder="BR"
            onChange={(e) => {
              setOther(e.target.value);
              onChange(e.target.value.trim().toUpperCase());
            }}
          />
        </FieldRow>
      )}
    </>
  );
}

function CountryMultiField({
  id,
  label,
  error,
  onChange,
}: {
  id: string;
  label: string;
  error: string | null | undefined;
  onChange: (v: string) => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [other, setOther] = useState("");

  function emit(nextPicked: string[], nextOther: string) {
    const extra = nextOther
      .split(",")
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean);
    onChange([...nextPicked, ...extra].join(","));
  }

  return (
    <fieldset className="grid gap-2" aria-describedby={error ? errorIdFor(id) : undefined}>
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="grid max-h-48 grid-cols-2 gap-x-4 gap-y-1 overflow-y-auto rounded-md border border-input p-3">
        {EU_COUNTRIES.map(([code, name]) => (
          <label key={code} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={picked.includes(code)}
              onChange={(e) => {
                const next = e.target.checked ? [...picked, code] : picked.filter((c) => c !== code);
                setPicked(next);
                emit(next, other);
              }}
            />
            {name}
          </label>
        ))}
      </div>
      <Label htmlFor={`${id}-other`} className="font-normal">
        Other countries (two-letter codes, comma separated)
      </Label>
      <Input
        id={`${id}-other`}
        value={other}
        placeholder="BR, US"
        onChange={(e) => {
          setOther(e.target.value);
          emit(picked, e.target.value);
        }}
      />
      <FieldError id={errorIdFor(id)} message={error} />
    </fieldset>
  );
}
