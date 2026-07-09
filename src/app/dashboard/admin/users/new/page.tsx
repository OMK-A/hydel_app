// /dashboard/admin/users/new — Admin creates a user. UserForm in
// "create" mode shows the role select + initial password fields.
import Link from "next/link";
import { requireRole } from "@/lib/rbac";
import { UserForm } from "../UserForm";

export default async function NewUserPage() {
  await requireRole(["ADMIN"]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-1">
        <Link
          href="/dashboard/admin/users"
          className="text-sm text-muted-foreground hover:underline"
        >
          ← Back to User Management
        </Link>
        <h1 className="text-2xl font-bold text-foreground">New User</h1>
        <p className="text-sm text-muted-foreground">
          Set the role and an initial password. The user can sign in
          immediately with the credentials you set.
        </p>
      </div>

      <UserForm mode="create" />
    </div>
  );
}
