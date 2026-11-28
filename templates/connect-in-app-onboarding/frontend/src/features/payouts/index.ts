// Public surface of the seller feature. The folder only needs React, the ui components, an Api
// instance and a <PayoutsNavigationProvider> (the host app's router), so it can be lifted into another
// app or a Next.js "use client" boundary. Nothing here reads window or storage during render.
// The `api` object from createApi must be stable across renders (create once / useMemo): hooks refetch when it changes.
export { ApiError, createApi } from "./api";
export type { Api } from "./api";
export { formatEur, STEP_TITLES } from "./format";
export { HomeSummary } from "./HomeSummary";
export { OnboardingStepPage } from "./OnboardingStepPage";
export { PayoutsPage } from "./PayoutsPage";
export { useMe } from "./useMe";
export { PayoutsLink, PayoutsNavigationProvider, usePayoutsNavigate } from "./navigation";
export type { PayoutsLinkComponent, PayoutsLinkProps } from "./navigation";
export { SignupPage } from "./SignupPage";
export type * from "./types";
