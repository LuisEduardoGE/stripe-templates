import {
  createContext,
  useContext,
  useMemo,
  type ComponentPropsWithoutRef,
  type ComponentType,
  type ReactNode,
  type Ref,
} from "react";

// The feature never imports a router. The host app injects how to navigate and how to render a
// link: react-router in the Vite shell, next/link + useRouter().push in a Next.js app.

export type PayoutsLinkProps = Omit<ComponentPropsWithoutRef<"a">, "href"> & {
  to: string;
  ref?: Ref<HTMLAnchorElement>;
  children: ReactNode;
};
export type PayoutsLinkComponent = ComponentType<PayoutsLinkProps>;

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

/** Extra props (ref, data-*, handlers) are forwarded, so `<Button asChild><PayoutsLink/></Button>` works. */
export function PayoutsLink(props: PayoutsLinkProps) {
  const { LinkComponent } = useNavigation();
  return <LinkComponent {...props} />;
}
