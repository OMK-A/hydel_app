// Dashboard home — role-branched control panel. Server Component: reads
// the session user plus a handful of live counts straight from Prisma to
// power the stat cards. No client JS, no domain-service calls — the
// counts are cheap COUNT(*) queries scoped by role.
//
// All color comes from theme tokens (bg-card, text-primary,
// text-muted-foreground, ring-foreground/10, …) so the page recolors
// automatically with the light/dark toggle — no hardcoded hex. Entrance
// is pure CSS (motion-safe + tw-animate-css); prefers-reduced-motion
// disables it.
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  FilePlus2,
  FileText,
  Inbox,
  PackageSearch,
  Search,
  Send,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { requireAuth } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { Role } from "@prisma/client";

const FONT_DISPLAY = { fontFamily: "'Oswald', sans-serif" } as const;
const FONT_MONO = { fontFamily: "'JetBrains Mono', monospace" } as const;

// Maps each role to its welcomePage.<key> namespace segment.
const ROLE_NAMESPACE: Record<Role, string> = {
  SALES: "sales",
  PURCHASING_TEAM: "purchasing",
  ADMIN: "admin",
};

// Process-flow step keys (labels live under welcomePage.<role>.steps.*),
// with a parallel href + icon per step so each card links to its section.
const ROLE_STEP_KEYS: Record<Role, string[]> = {
  SALES: ["createOrder", "checkStock", "pushItems", "issueDocuments"],
  PURCHASING_TEAM: ["openRequest", "searchSuppliers", "rankCompare", "sendResults"],
  ADMIN: ["ordersIn", "sourcingInvestigation", "documentsFulfillment", "userManagement"],
};

const ROLE_STEP_HREFS: Record<Role, string[]> = {
  SALES: [
    "/dashboard/orders/new",
    "/dashboard/orders",
    "/dashboard/orders",
    "/dashboard/orders",
  ],
  PURCHASING_TEAM: [
    "/dashboard/market-investigation",
    "/dashboard/suppliers/products",
    "/dashboard/suppliers/products",
    "/dashboard/market-investigation",
  ],
  ADMIN: [
    "/dashboard/orders",
    "/dashboard/market-investigation",
    "/dashboard/purchase-requests",
    "/dashboard/admin/users",
  ],
};

const ROLE_STEP_ICONS: Record<Role, LucideIcon[]> = {
  SALES: [FilePlus2, PackageSearch, Send, FileText],
  PURCHASING_TEAM: [Inbox, Search, BarChart3, CheckCircle2],
  ADMIN: [ClipboardList, Search, FileText, Users],
};

const ROLE_SHORTCUTS: Record<Role, { key: string; href: string }[]> = {
  SALES: [
    { key: "newOrder", href: "/dashboard/orders/new" },
    { key: "viewOrders", href: "/dashboard/orders" },
  ],
  PURCHASING_TEAM: [
    { key: "purchaseRequests", href: "/dashboard/purchase-requests" },
    { key: "productCatalog", href: "/dashboard/suppliers/products" },
  ],
  ADMIN: [
    { key: "userManagement", href: "/dashboard/admin/users" },
    { key: "notifications", href: "/dashboard/notifications" },
  ],
};

export default async function DashboardHome() {
  const user = await requireAuth();
  const t = await getTranslations("welcomePage");
  const roleKey = ROLE_NAMESPACE[user.role];
  const stepKeys = ROLE_STEP_KEYS[user.role];
  const stepHrefs = ROLE_STEP_HREFS[user.role];
  const stepIcons = ROLE_STEP_ICONS[user.role];
  const shortcuts = ROLE_SHORTCUTS[user.role];

  const isAdmin = user.role === "ADMIN";
  const canSeePurchasing = user.role === "PURCHASING_TEAM" || isAdmin;

  // Live counts for the stat cards. Only query what the role can see —
  // the admin-only "active users" count and the purchasing-facing PR /
  // supplier counts are skipped (resolve to 0, and their cards are hidden)
  // when the role shouldn't see them.
  const [activeOrders, openRequests, suppliers, activeUsers] = await Promise.all([
    prisma.clientOrder.count({
      where: { confirmationStatus: "WORKING", deletedAt: null },
    }),
    canSeePurchasing
      ? prisma.purchaseRequest.count({
          where: { status: { in: ["PENDING", "IN_PROGRESS"] } },
        })
      : Promise.resolve(0),
    canSeePurchasing
      ? prisma.supplier.count({ where: { deletedAt: null } })
      : Promise.resolve(0),
    isAdmin
      ? prisma.user.count({ where: { isActive: true } })
      : Promise.resolve(0),
  ]);

  const statCards: {
    key: string;
    value: number;
    href: string;
    icon: LucideIcon;
    show: boolean;
  }[] = [
    {
      key: "activeOrders",
      value: activeOrders,
      href: "/dashboard/orders",
      icon: ClipboardList,
      show: true,
    },
    {
      key: "openRequests",
      value: openRequests,
      href: "/dashboard/market-investigation",
      icon: Search,
      show: canSeePurchasing,
    },
    {
      key: "activeUsers",
      value: activeUsers,
      href: "/dashboard/admin/users",
      icon: Users,
      show: isAdmin,
    },
    {
      key: "suppliers",
      value: suppliers,
      href: "/dashboard/suppliers",
      icon: Truck,
      show: canSeePurchasing,
    },
  ].filter((c) => c.show);

  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link
        rel="preconnect"
        href="https://fonts.gstatic.com"
        crossOrigin="anonymous"
      />
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Oswald:wght@500;600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500;700&display=swap"
      />

      <div
        style={{ fontFamily: "'Inter', sans-serif" }}
        className="mx-auto flex max-w-6xl flex-col gap-6 text-foreground"
      >
        {/* HERO — compact nameplate: greeting + role badge + shortcuts.
            The shortcuts live here so the page doesn't end on a stray
            button card. A very-low-opacity blueprint grid sits behind. */}
        <section className="relative overflow-hidden rounded-xl bg-card px-6 py-6 ring-1 ring-foreground/10 sm:px-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:fill-mode-both motion-safe:duration-500">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 text-foreground opacity-[0.04]"
            style={{
              backgroundImage:
                "linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)",
              backgroundSize: "28px 28px",
            }}
          />
          <div className="relative flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0">
              <p
                className="text-[11px] uppercase tracking-[0.3em] text-muted-foreground"
                style={FONT_MONO}
              >
                HYDEL Hydraulique — Control Panel
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <h1
                  className="text-3xl font-semibold uppercase tracking-wide sm:text-4xl"
                  style={FONT_DISPLAY}
                >
                  {t("greeting", { name: user.name })}
                </h1>
                <Badge variant="secondary" className="uppercase tracking-widest">
                  {t(`${roleKey}.jobTitle`)}
                </Badge>
              </div>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
                {t(`${roleKey}.intro`)}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap gap-3">
              {shortcuts.map((s, i) => (
                <Link
                  key={s.href}
                  href={s.href}
                  className={buttonVariants({
                    size: "sm",
                    variant: i === 0 ? "default" : "outline",
                  })}
                >
                  {t(`${roleKey}.shortcuts.${s.key}`)}
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* LIVE STAT CARDS — role-filtered COUNT(*) tiles. */}
        <section
          aria-label={t("sections.overview")}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {statCards.map((card, i) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.key}
                href={card.href}
                style={{ animationDelay: `${i * 70}ms` }}
                className="group relative flex flex-col justify-between rounded-xl bg-card p-5 ring-1 ring-foreground/10 transition-all hover:ring-primary/40 hover:shadow-sm motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:fill-mode-both motion-safe:duration-500"
              >
                <div className="flex items-center justify-between">
                  <span
                    className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground"
                    style={FONT_MONO}
                  >
                    {t(`stats.${card.key}`)}
                  </span>
                  <Icon className="size-5 text-muted-foreground transition-colors group-hover:text-primary" />
                </div>
                <span
                  className="mt-6 text-4xl font-semibold tabular-nums"
                  style={FONT_DISPLAY}
                >
                  {card.value.toLocaleString()}
                </span>
              </Link>
            );
          })}
        </section>

        {/* PROCESS FLOW — 4 role-specific steps as clickable cards. */}
        <section aria-label={t("sections.processFlow")}>
          <h2
            className="text-[11px] uppercase tracking-[0.3em] text-muted-foreground"
            style={FONT_MONO}
          >
            {t("sections.processFlow")}
          </h2>

          <ol className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {stepKeys.map((stepKey, i) => {
              const Icon = stepIcons[i];
              return (
                <li key={stepKey}>
                  <Link
                    href={stepHrefs[i]}
                    style={{ animationDelay: `${100 + i * 90}ms` }}
                    className="group relative flex h-full items-start gap-4 rounded-xl bg-card p-5 ring-1 ring-foreground/10 transition-all hover:ring-primary/40 hover:shadow-sm motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:fill-mode-both motion-safe:duration-500"
                  >
                    {/* Numbered marker */}
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-full border border-primary/40 bg-primary/5 text-primary">
                      <span className="text-xs" style={FONT_MONO}>
                        {String(i + 1).padStart(2, "0")}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <Icon className="size-4 shrink-0 text-primary" />
                        <h3
                          className="text-base font-semibold uppercase tracking-wide sm:text-lg"
                          style={FONT_DISPLAY}
                        >
                          {t(`${roleKey}.steps.${stepKey}.title`)}
                        </h3>
                      </div>
                      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                        {t(`${roleKey}.steps.${stepKey}.body`)}
                      </p>
                    </div>

                    <ArrowRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-all group-hover:translate-x-0.5 group-hover:text-primary group-hover:opacity-100" />
                  </Link>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </>
  );
}
