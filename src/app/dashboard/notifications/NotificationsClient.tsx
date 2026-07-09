// NotificationsClient — renders cards for each notification with
// per-card "Mark as read" and a top "Mark all as read" button.
// Hides the write controls for ADMIN since their view is system-wide
// and they shouldn't be marking others' notifications read.
"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
  label: string;
};

function typeBadgeStyle(type: NotificationType): BadgeStyle {
  switch (type) {
    case "MISSING_ITEMS":
      return {
        variant: "secondary",
        className: "bg-amber-100 text-amber-800",
        label: "Investigation Required",
      };
    case "STOCK_CONFIRMED":
      return {
        variant: "secondary",
        className: "bg-emerald-100 text-emerald-800",
        label: "Stock confirmed",
      };
    case "NEW_ASSIGNMENT":
      return {
        variant: "secondary",
        className: "bg-blue-100 text-blue-800",
        label: "New assignment",
      };
    case "GENERIC":
      return {
        variant: "secondary",
        className: "bg-slate-200 text-slate-700",
        label: "Notification",
      };
    case "NEW_PROCUREMENT_ORDER":
      return {
        variant: "secondary",
        className: "bg-violet-100 text-violet-800",
        label: "Procurement order",
      };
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
        let message = "Failed.";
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
      setError("Network error.");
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
        let message = "Failed.";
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
      setError("Network error.");
      setBusyId(null);
    }
  }

  const filterControl = isAdmin && users && (
    <div className="flex flex-wrap items-center gap-2">
      <label
        htmlFor="recipient-filter"
        className="text-sm text-muted-foreground"
      >
        Filter by recipient:
      </label>
      <select
        id="recipient-filter"
        value={selectedRecipientId ?? ""}
        onChange={(e) => handleRecipientFilterChange(e.target.value)}
        className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <option value="">All users</option>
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
          <p className="text-muted-foreground">No notifications.</p>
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
              {busyId === "ALL" ? "Marking…" : "Mark all as read"}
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
            Unread ({unread.length})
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
            Read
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
          To: <span className="font-medium">{n.recipient.name}</span>{" "}
          ({n.recipient.email}) —{" "}
          <span className="uppercase">{n.recipient.role}</span>
        </p>
      )}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={style.variant} className={style.className}>
            {style.label}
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
              View
            </Link>
          )}
          {canMarkAsRead && !n.isRead && (
            <Button
              variant="outline"
              size="xs"
              onClick={onMarkRead}
              disabled={disabled}
            >
              {busy ? "…" : "Mark as read"}
            </Button>
          )}
        </div>
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm">{n.message}</p>
    </div>
  );
}
