import { useCallback, useId, useState } from "react";
import { Button } from "../../components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../components/ui/card";
import type { Api } from "./api";
import { EU_COUNTRIES } from "./countries";
import { FieldsForm } from "./FieldsForm";
import { FormAlert } from "./formParts";
import type { FieldSpec, Profile } from "./types";
import { useResource } from "./useResource";

const IND = "identity.individual.";

function spec(field: string, label: string, kind: FieldSpec["kind"], options: [string, string][] = []): FieldSpec {
  return { field, label, kind, step: "details", options, error: null };
}

/**
 * The editable registry fields, grouped for display. Names, labels and kinds mirror app/registry.py
 * (the API validates every value again); keep the two in step when adding a field.
 */
export const PROFILE_SECTIONS: { title: string; fields: FieldSpec[] }[] = [
  {
    title: "Name and date of birth",
    fields: [
      spec(IND + "given_name", "First name", "text"),
      spec(IND + "surname", "Last name", "text"),
      spec(IND + "date_of_birth", "Date of birth", "date"),
    ],
  },
  {
    title: "Address",
    fields: [
      spec(IND + "address.line1", "Street", "text"),
      spec(IND + "address.line2", "Address line 2", "text"),
      spec(IND + "address.postal_code", "Postal code", "text"),
      spec(IND + "address.city", "City", "text"),
      spec(IND + "address.state", "Province", "text"),
    ],
  },
  {
    title: "Contact",
    fields: [
      spec(IND + "phone", "Phone", "phone"),
      spec(IND + "email", "Email", "email"),
      spec("defaults.profile.business_url", "Website", "url"),
    ],
  },
  {
    title: "More about you",
    fields: [
      spec(IND + "nationalities", "Nationality", "country_multi"),
      spec(IND + "political_exposure", "Politically exposed person?", "select", [
        ["none", "No"],
        ["existing", "Yes"],
      ]),
      spec(IND + "legal_gender", "Legal gender", "select", [
        ["female", "Female"],
        ["male", "Male"],
      ]),
      spec(IND + "id_numbers", "National register number", "id_number"),
    ],
  },
];

const countryName = (code: string) => EU_COUNTRIES.find(([c]) => c === code)?.[1] ?? code;

export const ID_NUMBER_NOTE = "Stripe never shows ID numbers back. Send a new one to replace it.";

/** What to show for a field. Stripe never returns ID numbers, whether or not one was given. */
function display(field: FieldSpec, values: Profile): string | null {
  if (field.kind === "id_number") return ID_NUMBER_NOTE;
  const value = values[field.field];
  if (!value) return null;
  if (field.kind === "select") return field.options.find(([v]) => v === value)?.[1] ?? value;
  if (field.kind === "country_multi" || field.kind === "country") return value.split(",").map(countryName).join(", ");
  return value;
}

interface ProfilePageProps {
  api: Pick<Api, "profile" | "submitFields">;
}

/** Settings → Profile: the details Stripe holds, read live (never stored here), editable per section. */
export function ProfilePage({ api }: ProfilePageProps) {
  const load = useCallback(() => api.profile(), [api]);
  const { data: values, error, reload } = useResource(load);

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>
            Read from Stripe each time you open this page. If Stripe needs to check a change, it shows up on the Payouts
            page.
          </CardDescription>
        </CardHeader>
        {(error || !values) && (
          <CardContent>
            {error ? <FormAlert message={error.message} /> : <p className="text-sm text-muted-foreground">Loading…</p>}
          </CardContent>
        )}
      </Card>
      {values &&
        PROFILE_SECTIONS.map((section) => (
          <ProfileSection key={section.title} api={api} section={section} values={values} onSaved={reload} />
        ))}
    </div>
  );
}

function ProfileSection({
  api,
  section,
  values,
  onSaved,
}: {
  api: Pick<Api, "submitFields">;
  section: (typeof PROFILE_SECTIONS)[number];
  values: Profile;
  onSaved: () => Promise<void>;
}) {
  const headingId = useId();
  const [editing, setEditing] = useState(false);

  if (editing) {
    const initial = Object.fromEntries(section.fields.map((f) => [f.field, values[f.field] ?? ""]));
    return (
      <section aria-label={section.title}>
        <FieldsForm
          fields={section.fields}
          api={api}
          title={section.title}
          description="Only the fields you change are sent to Stripe."
          initialValues={initial}
          submitLabel="Save changes"
          onCancel={() => setEditing(false)}
          onSubmitted={() => {
            setEditing(false);
            void onSaved();
          }}
        />
      </section>
    );
  }

  return (
    <section aria-labelledby={headingId}>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle id={headingId}>{section.title}</CardTitle>
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
            Edit
          </Button>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 text-sm">
            {section.fields.map((f) => {
              const shown = display(f, values);
              return (
                <div key={f.field} className="grid grid-cols-[minmax(0,10rem)_1fr] gap-2">
                  <dt className="text-muted-foreground">{f.label}</dt>
                  <dd className={shown ? "tabular-nums" : "text-muted-foreground"}>{shown ?? "Not provided"}</dd>
                </div>
              );
            })}
          </dl>
        </CardContent>
      </Card>
    </section>
  );
}
