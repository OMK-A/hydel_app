// /dashboard/notifications — role-aware view.
//   - SALES / PURCHASING_TEAM see their own (own recipientId only).
//   - ADMIN gets a god-mode view of every notification, with a
//     per-user filter dropdown. Admin cannot mark others' read
//     (the endpoints reject it; the UI hides the buttons).
import { getTranslations } from "next-intl/server";
import { requireAuth } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import {
  NotificationsClient,
  type NotificationView,
  type RecipientFilterUser,
} from "./NotificationsClient";

type PageProps = {
  searchParams: Promise<{ recipientId?: string }>;
};

export default async function NotificationsPage({ searchParams }: PageProps) {
  const user = await requireAuth();
  const t = await getTranslations("notificationsPage");
  const tNav = await getTranslations("nav");
  const { recipientId } = await searchParams;
  const isAdmin = user.role === "ADMIN";

  // Admin: god-mode view of every notification, optionally narrowed by
  // recipientId from the filter dropdown. Larger window (200) since
  // they're auditing across the org. Recipient details are joined in
  // for the "To: <name>" line on each card.
  // Sales/Purchasing: their own notifications only — searchParams.recipientId
  // is ignored entirely (not honored even if hand-typed). Recipient is
  // implicit (always self), so we don't bother joining.
  const notifications: NotificationView[] = isAdmin
    ? (
        await prisma.notification.findMany({
          where: recipientId ? { recipientId } : {},
          orderBy: { createdAt: "desc" },
          take: 200,
          include: {
            recipient: {
              select: { id: true, name: true, email: true, role: true },
            },
          },
        })
      ).map((n) => ({
        id: n.id,
        type: n.type,
        message: n.message,
        linkUrl: n.linkUrl,
        isRead: n.isRead,
        createdAt: n.createdAt.toISOString(),
        recipient: {
          id: n.recipient.id,
          name: n.recipient.name,
          email: n.recipient.email,
          role: n.recipient.role,
        },
      }))
    : (
        await prisma.notification.findMany({
          where: { recipientId: user.id },
          orderBy: { createdAt: "desc" },
          take: 100,
        })
      ).map((n) => ({
        id: n.id,
        type: n.type,
        message: n.message,
        linkUrl: n.linkUrl,
        isRead: n.isRead,
        createdAt: n.createdAt.toISOString(),
        recipient: null,
      }));

  // Filter dropdown's option list — only fetched for admin.
  let users: RecipientFilterUser[] = [];
  if (isAdmin) {
    const userRows = await prisma.user.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, email: true, role: true },
    });
    users = userRows;
  }

  // Counter reflects the visible set: for admin under a filter that's
  // the per-recipient unread count; otherwise it's the user's own. The
  // viewer reads it as "unread in what's on screen", which is what they
  // want.
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const subtitle = isAdmin
    ? recipientId
      ? t("subtitleAdminFiltered")
      : t("subtitleAdminAll")
    : t("subtitleOwn");

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-foreground">
          {tNav("notifications")}
          {unreadCount > 0 && (
            <span className="ml-2 text-base font-medium text-indigo-600">
              {t("unreadCount", { count: unreadCount })}
            </span>
          )}
        </h1>
        <p className="text-sm text-muted-foreground">{subtitle}</p>
      </div>

      <NotificationsClient
        notifications={notifications}
        currentUserRole={user.role}
        currentUserId={user.id}
        users={isAdmin ? users : undefined}
        selectedRecipientId={isAdmin ? (recipientId ?? null) : null}
      />
    </div>
  );
}
