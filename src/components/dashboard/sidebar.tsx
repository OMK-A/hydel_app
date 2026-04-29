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
    { label: "Purchase Requests", href: "/dashboard/purchase-requests" },
    {
      label: "PR History",
      href: "/dashboard/purchase-requests/history",
    },
    { label: "Suppliers", href: "/dashboard/suppliers" },
    { label: "Notifications", href: "/dashboard/notifications" },
  ],
  ADMIN: [
    { label: "Dashboard", href: "/dashboard" },
    { label: "Orders", href: "/dashboard/orders" },
    { label: "Order History", href: "/dashboard/orders/history" },
    { label: "Purchase Requests", href: "/dashboard/purchase-requests" },
    {
      label: "PR History",
      href: "/dashboard/purchase-requests/history",
    },
    { label: "Suppliers", href: "/dashboard/suppliers" },
    { label: "Notifications", href: "/dashboard/notifications" },
    { label: "Users", href: "/dashboard/admin/users" },
  ],
};

export function Sidebar({ role }: { role: Role }) {
  const items = NAV_BY_ROLE[role];

  return (
    <aside className="w-64 border-r bg-white p-4">
      <div className="mb-6 px-2">
        <h2 className="text-lg font-bold text-slate-900">HYDEL</h2>
        <p className="text-xs text-slate-500">Sales & Purchasing</p>
      </div>
      <nav className="space-y-1">
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="block rounded px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
          >
            {item.label}
          </Link>
        ))}
      </nav>
    </aside>
  );
}
