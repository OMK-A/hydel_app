import { requireAuth } from "@/lib/rbac";

/**
 * Dashboard home — simple per-role welcome screen.
 * Real per-role widgets (open orders, pending requests, etc.) are added in Day 5.
 */
export default async function DashboardHome() {
  const user = await requireAuth();

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-foreground">
        Welcome, {user.name}
      </h1>
      <p className="text-muted-foreground">
        You are signed in as <strong>{user.role}</strong>.
      </p>
      <p className="text-muted-foreground">
        Use the sidebar to navigate. Per-role dashboard widgets will appear here.
      </p>
    </div>
  );
}
