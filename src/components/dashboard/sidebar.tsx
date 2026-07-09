// Sidebar — role-conditional nav. Each role sees only its own item
// list (NAV_BY_ROLE). Renders a small red unread-count badge next to
// the Notifications link when unreadNotificationCount > 0.
import Link from "next/link";
import type { Role } from "@prisma/client";

type NavItem = { label: string; href: string };

/**
 * Role-conditional sidebar. Each role sees only the navigation
 * relevant to their responsibilities, per the spec.
 */
const NAV_BY_ROLE: Record<Role, NavItem[]> = {
  SALES: [
    { label: "Dashboard", href: "/dashboard" },
    { label: "Orders", href: "/dashboard/orders" },
    { label: "Order History", href: "/dashboard/orders/history" },
    { label: "Notifications", href: "/dashboard/notifications" },
  ],
  PURCHASING_TEAM: [
    { label: "Dashboard", href: "/dashboard" },
    { label: "Market Investigation", href: "/dashboard/market-investigation" },
    {
      label: "Investigation History",
      href: "/dashboard/market-investigation/history",
    },
    { label: "Purchase Requests", href: "/dashboard/purchase-requests" },
    {
      label: "PR History",
      href: "/dashboard/purchase-requests/history",
    },
    { label: "Suppliers", href: "/dashboard/suppliers" },
    { label: "Product Catalog", href: "/dashboard/suppliers/products" },
    { label: "Notifications", href: "/dashboard/notifications" },
  ],
  ADMIN: [
    { label: "Dashboard", href: "/dashboard" },
    { label: "Orders", href: "/dashboard/orders" },
    { label: "Order History", href: "/dashboard/orders/history" },
    { label: "Market Investigation", href: "/dashboard/market-investigation" },
    {
      label: "Investigation History",
      href: "/dashboard/market-investigation/history",
    },
    { label: "Purchase Requests", href: "/dashboard/purchase-requests" },
    {
      label: "PR History",
      href: "/dashboard/purchase-requests/history",
    },
    { label: "Suppliers", href: "/dashboard/suppliers" },
    { label: "Product Catalog", href: "/dashboard/suppliers/products" },
    { label: "Notifications", href: "/dashboard/notifications" },
    { label: "Users", href: "/dashboard/admin/users" },
  ],
};

type SidebarProps = {
  role: Role;
  /**
   * Unread notifications for the current user. Used to render a small
   * red pill next to the Notifications link. Optional so the sidebar
   * stays renderable from any consumer that doesn't need the badge.
   */
  unreadNotificationCount?: number;
};

const NOTIFICATIONS_HREF = "/dashboard/notifications";

export function Sidebar({ role, unreadNotificationCount = 0 }: SidebarProps) {
  const items = NAV_BY_ROLE[role];

  return (
    <aside className="w-64 border-r bg-card p-4">
      <div className="mb-6 px-2">
        <h2 className="text-lg font-bold text-foreground">HYDEL</h2>
        <p className="text-xs text-muted-foreground">Sales & Purchasing</p>
      </div>
      <nav className="space-y-1">
        {items.map((item) => {
          const showBadge =
            item.href === NOTIFICATIONS_HREF && unreadNotificationCount > 0;
          return (
            <Link
              key={item.href}
              href={item.href}
              className="flex items-center justify-between rounded px-3 py-2 text-sm text-foreground hover:bg-muted"
            >
              <span>{item.label}</span>
              {showBadge && (
                <span className="ml-auto rounded-full bg-red-500 px-1.5 py-0.5 text-xs font-semibold text-white">
                  {unreadNotificationCount > 99
                    ? "99+"
                    : unreadNotificationCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
