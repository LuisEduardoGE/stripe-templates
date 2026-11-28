import { CreditCard, House, Settings, type LucideIcon } from "lucide-react";

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** Path prefix that marks the item active (Settings covers every /settings/* page). */
  match: string;
  end?: boolean;
  children?: { label: string; to: string }[];
}

export const NAV: NavItem[] = [
  { label: "Home", to: "/", icon: House, match: "/", end: true },
  { label: "Payouts", to: "/payouts", icon: CreditCard, match: "/payouts" },
  {
    label: "Settings",
    to: "/settings/profile",
    icon: Settings,
    match: "/settings",
    children: [
      { label: "Profile", to: "/settings/profile" },
      { label: "Payout methods", to: "/settings/payout-methods" },
      { label: "Billing", to: "/settings/billing" },
      { label: "Documents", to: "/settings/documents" },
    ],
  },
];
