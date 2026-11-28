// Public surface of the seller feature. The folder only needs React, the ui components, an Api
// instance and a <PayoutsNavigationProvider> (the host app's router), so it can be lifted into another
// app or a Next.js "use client" boundary. Nothing here reads window or storage during render.
// Stripe.js loads lazily (StripeProvider, from an effect, once per publishable key); card numbers only
// ever go to Stripe's iframes.
// The `api` object from createApi must be stable across renders (create once / useMemo): hooks refetch when it changes.
export { ApiError, createApi } from "./api";
export type { Api } from "./api";
export { BillingCards } from "./BillingCards";
export { DocumentsPage } from "./DocumentsPage";
export { Earnings } from "./Earnings";
export { formatDate, formatEur, STEP_TITLES } from "./format";
export { HomeSummary } from "./HomeSummary";
export { InstantPayoutDialog } from "./InstantPayoutDialog";
export { OnboardingStepPage } from "./OnboardingStepPage";
export { PayoutMethods } from "./PayoutMethods";
export { PayoutsPage } from "./PayoutsPage";
export { ProfilePage } from "./ProfilePage";
export { StripeProvider } from "./StripeProvider";
export { useMe } from "./useMe";
export { PayoutsLink, PayoutsNavigationProvider, usePayoutsNavigate } from "./navigation";
export type { PayoutsLinkComponent, PayoutsLinkProps } from "./navigation";
export { SignupPage } from "./SignupPage";
export type * from "./types";
