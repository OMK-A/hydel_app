// Sidebar — role-conditional nav. Each role sees only its own item
// list (NAV_BY_ROLE). Renders a small red unread-count badge next to
// the Notifications link when unreadNotificationCount > 0.
import Link from "next/link";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import type { Role } from "@prisma/client";

// labelKey maps to a key in the "nav" message namespace (messages/*.json).
type NavItem = { labelKey: string; href: string };

/**
 * Role-conditional sidebar. Each role sees only the navigation
 * relevant to their responsibilities, per the spec.
 */
const NAV_BY_ROLE: Record<Role, NavItem[]> = {
  SALES: [
    { labelKey: "welcome", href: "/dashboard" },
    { labelKey: "orders", href: "/dashboard/orders" },
    { labelKey: "orderHistory", href: "/dashboard/orders/history" },
    { labelKey: "notifications", href: "/dashboard/notifications" },
  ],
  PURCHASING_TEAM: [
    { labelKey: "welcome", href: "/dashboard" },
    {
      labelKey: "marketInvestigation",
      href: "/dashboard/market-investigation",
    },
    {
      labelKey: "investigationHistory",
      href: "/dashboard/market-investigation/history",
    },
    { labelKey: "purchaseRequests", href: "/dashboard/purchase-requests" },
    {
      labelKey: "prHistory",
      href: "/dashboard/purchase-requests/history",
    },
    { labelKey: "suppliers", href: "/dashboard/suppliers" },
    { labelKey: "productCatalog", href: "/dashboard/suppliers/products" },
    { labelKey: "notifications", href: "/dashboard/notifications" },
  ],
  ADMIN: [
    { labelKey: "welcome", href: "/dashboard" },
    { labelKey: "orders", href: "/dashboard/orders" },
    { labelKey: "orderHistory", href: "/dashboard/orders/history" },
    {
      labelKey: "marketInvestigation",
      href: "/dashboard/market-investigation",
    },
    {
      labelKey: "investigationHistory",
      href: "/dashboard/market-investigation/history",
    },
    { labelKey: "purchaseRequests", href: "/dashboard/purchase-requests" },
    {
      labelKey: "prHistory",
      href: "/dashboard/purchase-requests/history",
    },
    { labelKey: "suppliers", href: "/dashboard/suppliers" },
    { labelKey: "productCatalog", href: "/dashboard/suppliers/products" },
    { labelKey: "notifications", href: "/dashboard/notifications" },
    { labelKey: "users", href: "/dashboard/admin/users" },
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

export async function Sidebar({
  role,
  unreadNotificationCount = 0,
}: SidebarProps) {
  const t = await getTranslations("nav");
  const items = NAV_BY_ROLE[role];

  return (
    <aside className="w-64 border-r bg-card p-4">
      <div className="mb-6 px-2 flex flex-col items-center">
        <Image
          src="/hydel-connect-logo.png"
          alt="HYDEL-CONNECT"
          width={128}
          height={140}
        />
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
              <span>{t(item.labelKey)}</span>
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
