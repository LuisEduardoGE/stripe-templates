import { createContext, useContext, useMemo, type ComponentType, type ReactNode } from "react";

// The feature never imports a router. The host app injects how to navigate and how to render a
// link: react-router in the Vite shell, next/link + useRouter().push in a Next.js app.

export type PayoutsLinkComponent = ComponentType<{ to: string; className?: string; children: ReactNode }>;

interface PayoutsNavigation {
  navigate: (to: string) => void;
  LinkComponent: PayoutsLinkComponent;
}

const NavigationContext = createContext<PayoutsNavigation | null>(null);

interface PayoutsNavigationProviderProps extends PayoutsNavigation {
  children: ReactNode;
}

export function PayoutsNavigationProvider({ navigate, LinkComponent, children }: PayoutsNavigationProviderProps) {
  const value = useMemo(() => ({ navigate, LinkComponent }), [navigate, LinkComponent]);
  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}

function useNavigation(): PayoutsNavigation {
  const nav = useContext(NavigationContext);
  if (!nav) throw new Error("Payouts components need a <PayoutsNavigationProvider> above them");
  return nav;
}

export function usePayoutsNavigate(): (to: string) => void {
  return useNavigation().navigate;
}

export function PayoutsLink({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  const { LinkComponent } = useNavigation();
  return (
    <LinkComponent to={to} className={className}>
      {children}
    </LinkComponent>
  );
}
