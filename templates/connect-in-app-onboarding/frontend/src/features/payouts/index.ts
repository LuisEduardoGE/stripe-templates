// Public surface of the seller feature. The folder only needs React, react-router-dom, the ui
// components and an Api instance, so it can be lifted into another app (or a Next.js "use client"
// boundary). Nothing here reads window or storage during render.
export { ApiError, createApi } from "./api";
export type { Api } from "./api";
export { formatEur, STEP_TITLES } from "./format";
export { HomeSummary } from "./HomeSummary";
export { SignupPage } from "./SignupPage";
export type * from "./types";
