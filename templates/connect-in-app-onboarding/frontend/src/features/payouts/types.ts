// JSON shapes of the FastAPI back end (app/api.py, app/stripe_service.py). Amounts are EUR cents.

export type StepId = "terms" | "details" | "bank" | "documents" | "extra";
export type StepStatus = "done" | "todo" | "review" | "later" | "problem";
export type FieldKind =
  | "text"
  | "url"
  | "date"
  | "country"
  | "country_multi"
  | "select"
  | "phone"
  | "id_number"
  | "email";
export type DocumentKey =
  | "primary_verification"
  | "secondary_verification"
  | "passport"
  | "visa"
  | "company_authorization";

export interface Seller {
  id: number;
  email: string;
  display_name: string;
}

export interface StepState {
  id: StepId;
  state: StepStatus;
  /** Stripe's reasons, e.g. a rejected document. */
  errors: string[];
}

export interface FieldSpec {
  /** Registry field name, e.g. "identity.individual.phone". Also the key to submit it under. */
  field: string;
  label: string;
  kind: FieldKind;
  step: StepId;
  /** [value, label] pairs, for `select`. */
  options: [string, string][];
  /** Stripe's message for the value it rejected, or null. */
  error: string | null;
}

export interface Me {
  seller: Seller;
  steps: StepState[];
  /** Blocking fields to ask for now. */
  fields: FieldSpec[];
  /** eventually_due fields: shown, never blocking. */
  later: FieldSpec[];
  documents: DocumentKey[];
  /** Requirements the API can't satisfy: show the support card. */
  unknown: string[];
  ready: boolean;
  /** stripe_transfers capability status: active | pending | restricted | unsupported. */
  transfers: string;
  test_mode: boolean;
  publishable_key: string;
}

export interface PayoutMethod {
  id: string;
  kind: "card" | "bank";
  last4: string;
  brand: string | null;
  default: boolean;
  /** Supports instant payouts. */
  instant: boolean;
}

export interface Transfer {
  id: string;
  amount: number;
  created: number;
}

export interface Payout {
  id: string;
  amount: number;
  status: string;
  arrival_date: number | null;
  method: string | null;
  destination_last4: string | null;
}

export interface PayoutsOverview {
  available: number;
  pending: number;
  instant_available: number;
  transfers: Transfer[];
  payouts: Payout[];
  methods: PayoutMethod[];
}

export interface InstantPayout {
  id: string;
  amount: number;
  status: string;
  arrival_date: number | null;
  /** Stripe's instant-payout fee in cents, when the response carries one. */
  fee?: number | null;
}

export interface TestPayment {
  payment_intent: string;
  amount: number;
  fee: number;
  net: number;
}

export interface BillingCard {
  id: string;
  brand: string;
  last4: string;
  exp_month: number;
  exp_year: number;
  default: boolean;
}

export interface TestCharge {
  payment_intent: string;
  amount: number;
  status: string;
}

/** Current registry field values read live from Stripe; ID numbers are never returned. */
export type Profile = Record<string, string>;

export interface SignupInput {
  email: string;
  display_name: string;
}

export interface BankInput {
  iban: string;
  holder: string;
}

export interface DocumentsInput {
  document: DocumentKey;
  front: File;
  back?: File;
}

export interface InstantPayoutInput {
  destination: string;
  /** Cents. */
  amount: number;
}
