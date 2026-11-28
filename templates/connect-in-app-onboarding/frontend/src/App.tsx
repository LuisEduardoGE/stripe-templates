import { useParams, type RouteObject } from "react-router-dom";
import { HomeSummary, SignupPage, STEP_TITLES, type Api, type StepId } from "./features/payouts";
import { AppShell } from "./shell/AppShell";
import { Placeholder } from "./shell/Placeholder";

function StepPlaceholder() {
  const { step } = useParams();
  return <Placeholder title={STEP_TITLES[step as StepId] ?? "Setup step"} />;
}

/** Every screen of the app. Sign-up stands alone; the rest sits inside the sidebar shell. */
export function appRoutes(api: Api): RouteObject[] {
  return [
    { path: "/signup", element: <SignupPage api={api} /> },
    {
      element: <AppShell />,
      children: [
        { index: true, element: <HomeSummary api={api} /> },
        { path: "payouts", element: <Placeholder title="Payouts" /> },
        { path: "payouts/step/:step", element: <StepPlaceholder /> },
        { path: "settings/profile", element: <Placeholder title="Profile" /> },
        { path: "settings/payout-methods", element: <Placeholder title="Payout methods" /> },
        { path: "settings/billing", element: <Placeholder title="Billing" /> },
        { path: "settings/documents", element: <Placeholder title="Documents" /> },
        { path: "*", element: <Placeholder title="Page not found" /> },
      ],
    },
  ];
}
