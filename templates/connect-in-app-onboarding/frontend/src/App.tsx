import { useCallback } from "react";
import { Link, Outlet, useNavigate, useParams, type RouteObject } from "react-router-dom";
import {
  HomeSummary,
  OnboardingStepPage,
  PayoutsPage,
  PayoutsNavigationProvider,
  SignupPage,
  type Api,
  type PayoutsLinkComponent,
} from "./features/payouts";
import { AppShell } from "./shell/AppShell";
import { Placeholder } from "./shell/Placeholder";

const RouterLink: PayoutsLinkComponent = ({ to, ...rest }) => <Link to={to} {...rest} />;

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

function StepRoute({ api }: { api: Api }) {
  const { step } = useParams();
  return <OnboardingStepPage api={api} step={step} />;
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
            { path: "payouts", element: <PayoutsPage api={api} /> },
            { path: "payouts/step/:step", element: <StepRoute api={api} /> },
            {
              path: "settings/profile",
              element: <Placeholder title="Profile" />,
            },
            {
              path: "settings/payout-methods",
              element: <Placeholder title="Payout methods" />,
            },
            {
              path: "settings/billing",
              element: <Placeholder title="Billing" />,
            },
            {
              path: "settings/documents",
              element: <Placeholder title="Documents" />,
            },
            { path: "*", element: <Placeholder title="Page not found" /> },
          ],
        },
      ],
    },
  ];
}
