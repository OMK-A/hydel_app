"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { NotificationType } from "@prisma/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export type NotificationView = {
  id: string;
  type: NotificationType;
  message: string;
  linkUrl: string | null;
  isRead: boolean;
  createdAt: string;
};

type Props = {
  notifications: NotificationView[];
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
        label: "Missing items",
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

export function NotificationsClient({ notifications }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Per-card spinner state — keyed by notification id; "ALL" is reserved
  // for the bulk button.
  const [busyId, setBusyId] = useState<string | "ALL" | null>(null);

  const unread = notifications.filter((n) => !n.isRead);
  const read = notifications.filter((n) => n.isRead);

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

  if (notifications.length === 0) {
    return (
      <div className="rounded-lg border border-dashed bg-white p-12 text-center">
        <p className="text-slate-600">No notifications.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {unread.length > 0 && (
        <div className="flex items-center justify-end">
          <Button
            variant="outline"
            size="sm"
            onClick={markAll}
            disabled={busyId !== null || pending}
          >
            {busyId === "ALL" ? "Marking…" : "Mark all as read"}
          </Button>
        </div>
      )}

      {error && (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      )}

      {unread.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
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
              />
            ))}
          </div>
        </section>
      )}

      {read.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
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
}: {
  n: NotificationView;
  onMarkRead: () => void;
  busy: boolean;
  disabled: boolean;
}) {
  const style = typeBadgeStyle(n.type);
  return (
    <div
      className={
        n.isRead
          ? "rounded-lg border bg-slate-50/60 p-3 text-slate-600"
          : "rounded-lg border border-l-4 border-l-indigo-500 bg-white p-3 text-slate-900"
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={style.variant} className={style.className}>
            {style.label}
          </Badge>
          <span className="text-xs text-slate-500">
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
          {!n.isRead && (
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
