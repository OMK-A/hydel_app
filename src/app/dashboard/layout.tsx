import { requireAuth } from "@/lib/rbac";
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

  return (
    <div className="flex min-h-screen bg-slate-50">
      <Sidebar role={user.role} />
      <div className="flex flex-1 flex-col">
        <Header userName={user.name} userEmail={user.email} userRole={user.role} />
        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
