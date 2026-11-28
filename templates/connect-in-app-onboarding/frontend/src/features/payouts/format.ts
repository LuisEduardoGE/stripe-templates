import type { StepId } from "./types";

// A fixed locale, so server and client render the same text (no reading the browser during render).
const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });

/** 2250 -> "€22.50". Amounts from the API are cents. */
export function formatEur(cents: number): string {
  return eur.format(cents / 100);
}

export const STEP_TITLES: Record<StepId, string> = {
  terms: "Stripe terms",
  details: "Your details",
  bank: "Bank account",
  documents: "Documents",
  extra: "Extra info",
};
