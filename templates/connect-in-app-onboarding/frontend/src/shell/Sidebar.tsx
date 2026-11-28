import { PanelLeftClose, PanelLeftOpen, Store } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { Button } from "../components/ui/button";
import { cn } from "../lib/utils";
import { NAV } from "./nav";

interface SidebarNavProps {
  collapsed?: boolean;
  /** Called after a link is followed (the mobile drawer closes itself with it). */
  onNavigate?: () => void;
}

/** The links, shared by the desktop sidebar and the mobile drawer. */
export function SidebarNav({ collapsed = false, onNavigate }: SidebarNavProps) {
  const { pathname } = useLocation();
  return (
    <nav aria-label="Main" className="flex flex-col gap-1 px-2">
      {NAV.map((item) => {
        const active = item.end ? pathname === item.match : pathname.startsWith(item.match);
        const Icon = item.icon;
        return (
          <div key={item.to}>
            <Link
              to={item.to}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              title={collapsed ? item.label : undefined}
              className={cn(
                "flex h-9 items-center gap-3 rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active && "bg-muted text-foreground",
                collapsed && "justify-center px-0",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden />
              <span className={cn(collapsed && "sr-only")}>{item.label}</span>
            </Link>
            {item.children && !collapsed && active && (
              <ul className="mt-1 ml-7 flex flex-col gap-0.5 border-l border-border pl-3">
                {item.children.map((child) => (
                  <li key={child.to}>
                    <Link
                      to={child.to}
                      onClick={onNavigate}
                      aria-current={pathname === child.to ? "page" : undefined}
                      className={cn(
                        "block rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:text-foreground",
                        pathname === child.to && "font-medium text-foreground",
                      )}
                    >
                      {child.label}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}

export function Brand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className={cn("flex h-14 items-center gap-2 px-4 font-semibold", collapsed && "justify-center px-0")}>
      <Store className="size-5 shrink-0" aria-hidden />
      <span className={cn(collapsed && "sr-only")}>Seller hub</span>
    </div>
  );
}

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

/** Desktop sidebar (md and up): full width, or a 64 px icon rail when collapsed. */
export function Sidebar({ collapsed, onToggle }: SidebarProps) {
  return (
    <aside
      data-testid="sidebar"
      data-collapsed={collapsed}
      className={cn(
        "sticky top-0 hidden h-svh shrink-0 flex-col border-r border-border bg-card transition-[width] duration-200 md:flex",
        collapsed ? "w-16" : "w-60",
      )}
    >
      <Brand collapsed={collapsed} />
      <div className="flex-1 overflow-y-auto py-2">
        <SidebarNav collapsed={collapsed} />
      </div>
      <div className={cn("border-t border-border p-2", collapsed ? "flex justify-center" : "flex justify-end")}>
        <Button variant="ghost" size="icon" onClick={onToggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          {collapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
        </Button>
      </div>
    </aside>
  );
}
