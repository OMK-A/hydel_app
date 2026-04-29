import { requireAuth } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import {
  NotificationsClient,
  type NotificationView,
} from "./NotificationsClient";

export default async function NotificationsPage() {
  const user = await requireAuth();

  const rows = await prisma.notification.findMany({
    where: { recipientId: user.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  const notifications: NotificationView[] = rows.map((n) => ({
    id: n.id,
    type: n.type,
    message: n.message,
    linkUrl: n.linkUrl,
    isRead: n.isRead,
    createdAt: n.createdAt.toISOString(),
  }));

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-slate-900">
          Notifications
          {unreadCount > 0 && (
            <span className="ml-2 text-base font-medium text-indigo-600">
              ({unreadCount} unread)
            </span>
          )}
        </h1>
        <p className="text-sm text-slate-500">
          Your 100 most recent notifications.
        </p>
      </div>

      <NotificationsClient notifications={notifications} />
    </div>
  );
}
