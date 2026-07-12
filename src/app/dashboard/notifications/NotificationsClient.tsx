// NotificationsClient — renders cards for each notification with
// per-card "Mark as read" and a top "Mark all as read" button.
// Hides the write controls for ADMIN since their view is system-wide
// and they shouldn't be marking others' notifications read.
"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { NotificationType, Role } from "@prisma/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export type NotificationRecipient = {
  id: string;
  name: string;
  email: string;
  role: Role;
};

export type NotificationView = {
  id: string;
  type: NotificationType;
  message: string;
  linkUrl: string | null;
  isRead: boolean;
  createdAt: string;
  /** Populated only for the admin view. Null otherwise. */
  recipient: NotificationRecipient | null;
};

export type RecipientFilterUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
};

type Props = {
  notifications: NotificationView[];
  currentUserRole: Role;
  currentUserId: string;
  /** Admin-only: full list of users for the filter dropdown. */
  users?: RecipientFilterUser[];
  /** Admin-only: currently selected recipient filter (from ?recipientId). */
  selectedRecipientId?: string | null;
};

type BadgeStyle = {
  variant: "default" | "secondary" | "destructive" | "outline";
  className: string;
};

// Style only — no label. Display text translated at the call site via
// typeLabelKey() below.
function typeBadgeStyle(type: NotificationType): BadgeStyle {
  switch (type) {
    case "MISSING_ITEMS":
      return {
        variant: "secondary",
        className: "bg-amber-100 text-amber-800",
      };
    case "STOCK_CONFIRMED":
      return {
        variant: "secondary",
        className: "bg-emerald-100 text-emerald-800",
      };
    case "NEW_ASSIGNMENT":
      return {
        variant: "secondary",
        className: "bg-blue-100 text-blue-800",
      };
    case "GENERIC":
      return {
        variant: "secondary",
        className: "bg-slate-200 text-slate-700",
      };
    case "NEW_PROCUREMENT_ORDER":
      return {
        variant: "secondary",
        className: "bg-violet-100 text-violet-800",
      };
  }
}

function typeLabelKey(type: NotificationType): string {
  switch (type) {
    case "MISSING_ITEMS":
      return "typeMissingItems";
    case "STOCK_CONFIRMED":
      return "typeStockConfirmed";
    case "NEW_ASSIGNMENT":
      return "typeNewAssignment";
    case "GENERIC":
      return "typeGeneric";
    case "NEW_PROCUREMENT_ORDER":
      return "typeNewProcurementOrder";
  }
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString();
}

// Stamp the linkUrl so the destination page can render a "Back to
// Notifications" link instead of its default. Defensive about an
// existing query string — appends with `&` if `?` already present.
function withFromNotifications(url: string): string {
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}from=notifications`;
}

export function NotificationsClient({
  notifications,
  currentUserRole,
  users,
  selectedRecipientId,
}: Props) {
  const router = useRouter();
  const t = useTranslations("notificationsPage");
  const tList = useTranslations("listCommon");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Per-card spinner state — keyed by notification id; "ALL" is reserved
  // for the bulk button.
  const [busyId, setBusyId] = useState<string | "ALL" | null>(null);

  const isAdmin = currentUserRole === "ADMIN";
  // Admin views are read-only across the org — admins act on their own
  // notifications by virtue of being a recipient (which would route
  // them through the same UI as any other user, but their own count is
  // typically 0). When viewing system-wide, hide the write controls.
  const canMarkAsRead = !isAdmin;

  const unread = notifications.filter((n) => !n.isRead);
  const read = notifications.filter((n) => n.isRead);

  function handleRecipientFilterChange(value: string) {
    if (value === "") {
      router.push("/dashboard/notifications");
    } else {
      router.push(`/dashboard/notifications?recipientId=${value}`);
    }
  }

  async function markOne(id: string) {
    setError(null);
    setBusyId(id);
    try {
      const res = await fetch(`/api/notifications/${id}/read`, {
        method: "POST",
      });
      if (!res.ok) {
        let message = t("failed");
        try {
          const data = (await res.json()) as { error?: string };
          if (data.error) message = data.error;
        } catch {
          // keep default
        }
        setError(message);
        setBusyId(null);
        return;
      }
      setBusyId(null);
      startTransition(() => router.refresh());
    } catch (err) {
      console.error("Mark notification read failed:", err);
      setError(t("networkError"));
      setBusyId(null);
    }
  }

  async function markAll() {
    setError(null);
    setBusyId("ALL");
    try {
      const res = await fetch(`/api/notifications/read-all`, {
        method: "POST",
      });
      if (!res.ok) {
        let message = t("failed");
        try {
          const data = (await res.json()) as { error?: string };
          if (data.error) message = data.error;
        } catch {
          // keep default
        }
        setError(message);
        setBusyId(null);
        return;
      }
      setBusyId(null);
      startTransition(() => router.refresh());
    } catch (err) {
      console.error("Mark all read failed:", err);
      setError(t("networkError"));
      setBusyId(null);
    }
  }

  const filterControl = isAdmin && users && (
    <div className="flex flex-wrap items-center gap-2">
      <label
        htmlFor="recipient-filter"
        className="text-sm text-muted-foreground"
      >
        {t("filterByRecipient")}
      </label>
      <select
        id="recipient-filter"
        value={selectedRecipientId ?? ""}
        onChange={(e) => handleRecipientFilterChange(e.target.value)}
        className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <option value="">{t("allUsers")}</option>
        {users.map((u) => (
          <option key={u.id} value={u.id}>
            {u.name} ({u.email}) — {u.role}
          </option>
        ))}
      </select>
    </div>
  );

  if (notifications.length === 0) {
    return (
      <div className="space-y-6">
        {filterControl}
        <div className="rounded-lg border border-dashed bg-card p-12 text-center">
          <p className="text-muted-foreground">{t("noNotifications")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {(filterControl || (canMarkAsRead && unread.length > 0)) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {filterControl ?? <span />}
          {canMarkAsRead && unread.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={markAll}
              disabled={busyId !== null || pending}
            >
              {busyId === "ALL" ? t("marking") : t("markAllAsRead")}
            </Button>
          )}
        </div>
      )}

      {error && (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      )}

      {unread.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            {t("unreadSection", { count: unread.length })}
          </h2>
          <div className="space-y-2">
            {unread.map((n) => (
              <NotificationCard
                key={n.id}
                n={n}
                onMarkRead={() => markOne(n.id)}
                busy={busyId === n.id}
                disabled={busyId !== null || pending}
                canMarkAsRead={canMarkAsRead}
                showRecipient={isAdmin}
              />
            ))}
          </div>
        </section>
      )}

      {read.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            {t("readSection")}
          </h2>
          <div className="space-y-2">
            {read.map((n) => (
              <NotificationCard
                key={n.id}
                n={n}
                onMarkRead={() => markOne(n.id)}
                busy={false}
                disabled={busyId !== null || pending}
                canMarkAsRead={canMarkAsRead}
                showRecipient={isAdmin}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function NotificationCard({
  n,
  onMarkRead,
  busy,
  disabled,
  canMarkAsRead,
  showRecipient,
}: {
  n: NotificationView;
  onMarkRead: () => void;
  busy: boolean;
  disabled: boolean;
  canMarkAsRead: boolean;
  showRecipient: boolean;
}) {
  const t = useTranslations("notificationsPage");
  const tList = useTranslations("listCommon");
  const style = typeBadgeStyle(n.type);
  return (
    <div
      className={
        n.isRead
          ? "rounded-lg border bg-muted/60 p-3 text-muted-foreground"
          : "rounded-lg border border-l-4 border-l-indigo-500 bg-card p-3 text-foreground"
      }
    >
      {showRecipient && n.recipient && (
        <p className="mb-1 text-xs text-muted-foreground">
          {t("toPrefix")} <span className="font-medium">{n.recipient.name}</span>{" "}
          ({n.recipient.email}) —{" "}
          <span className="uppercase">{n.recipient.role}</span>
        </p>
      )}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={style.variant} className={style.className}>
            {t(typeLabelKey(n.type))}
          </Badge>
          <span className="text-xs text-muted-foreground">
            {formatDateTime(n.createdAt)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {n.linkUrl && (
            <Link
              href={withFromNotifications(n.linkUrl)}
              className="text-sm font-medium text-indigo-600 hover:underline"
            >
              {tList("view")}
            </Link>
          )}
          {canMarkAsRead && !n.isRead && (
            <Button
              variant="outline"
              size="xs"
              onClick={onMarkRead}
              disabled={disabled}
            >
              {busy ? "…" : t("markAsRead")}
            </Button>
          )}
        </div>
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm">{n.message}</p>
    </div>
  );
}
