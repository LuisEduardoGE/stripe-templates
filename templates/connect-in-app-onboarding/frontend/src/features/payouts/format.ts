import type { StepId } from "./types";

// A fixed locale, so server and client render the same text (no reading the browser during render).
const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });

/** 2250 -> "€22.50". Amounts from the API are cents. */
export function formatEur(cents: number): string {
  return eur.format(cents / 100);
}

// UTC as well: the same timestamp renders the same day on the server and in every browser.
const day = new Intl.DateTimeFormat("en-IE", { dateStyle: "medium", timeZone: "UTC" });

/** 1764288000 (Unix seconds, as Stripe sends them) -> "28 Nov 2025". */
export function formatDate(seconds: number): string {
  return day.format(new Date(seconds * 1000));
}

/** "visa" -> "Visa", "mastercard" -> "Mastercard"; null -> "". */
export function brandName(brand: string | null): string {
  if (!brand) return "";
  return brand.charAt(0).toUpperCase() + brand.slice(1);
}

export const STEP_TITLES: Record<StepId, string> = {
  terms: "Stripe terms",
  details: "Your details",
  bank: "Bank account",
  documents: "Documents",
  extra: "Extra info",
};
