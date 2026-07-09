// /dashboard layout — wraps every page under /dashboard. Defense in
// depth: middleware blocks unauthenticated users at the network edge,
// requireAuth() here is the second check that also yields the user
// object for the sidebar/header. Also fetches the unread notification
// count once per page load to drive the sidebar badge.
import { requireAuth } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Sidebar } from "@/components/dashboard/sidebar";
import { Header } from "@/components/dashboard/header";

/**
 * Dashboard layout — wraps every /dashboard/* page.
 * The requireAuth() call is a redundancy with middleware — middleware blocks
 * unauthenticated users at the perimeter, and this is a defense-in-depth
 * second check that also gives us the user object for the sidebar/header.
 */
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireAuth();

  // Sidebar badge: refreshes per page navigation. Real-time updates are
  // out of scope for v1.
  const unreadNotificationCount = await prisma.notification.count({
    where: { recipientId: user.id, isRead: false },
  });

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar
        role={user.role}
        unreadNotificationCount={unreadNotificationCount}
      />
      <div className="flex flex-1 flex-col">
        <Header userName={user.name} userEmail={user.email} userRole={user.role} />
        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
