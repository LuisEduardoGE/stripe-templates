import { useCallback } from "react";
import { Link, Outlet, useNavigate, useParams, type RouteObject } from "react-router-dom";
import {
  HomeSummary,
  PayoutsNavigationProvider,
  SignupPage,
  STEP_TITLES,
  type Api,
  type PayoutsLinkComponent,
  type StepId,
} from "./features/payouts";
import { AppShell } from "./shell/AppShell";
import { Placeholder } from "./shell/Placeholder";

const RouterLink: PayoutsLinkComponent = ({ to, className, children }) => (
  <Link to={to} className={className}>
    {children}
  </Link>
);

/** Hands react-router to the router-agnostic payouts feature. */
function RouterNavigation() {
  const routerNavigate = useNavigate();
  const navigate = useCallback((to: string) => void routerNavigate(to), [routerNavigate]);
  return (
    <PayoutsNavigationProvider navigate={navigate} LinkComponent={RouterLink}>
      <Outlet />
    </PayoutsNavigationProvider>
  );
}

function StepPlaceholder() {
  const { step } = useParams();
  return <Placeholder title={STEP_TITLES[step as StepId] ?? "Setup step"} />;
}

/** Every screen of the app. Sign-up stands alone; the rest sits inside the sidebar shell. */
export function appRoutes(api: Api): RouteObject[] {
  return [
    {
      element: <RouterNavigation />,
      children: [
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
      ],
    },
  ];
}
