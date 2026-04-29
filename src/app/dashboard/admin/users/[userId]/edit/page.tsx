// /dashboard/admin/users/[id]/edit — Admin updates name/email only.
// Role is shown read-only; password reset is not in scope (deferred —
// admin would need to re-create the user to change password).
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { UserForm } from "../../UserForm";

type PageProps = {
  params: Promise<{ userId: string }>;
};

export default async function EditUserPage({ params }: PageProps) {
  await requireRole(["ADMIN"]);
  const { userId } = await params;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, role: true },
  });
  if (!user) notFound();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-1">
        <Link
          href="/dashboard/admin/users"
          className="text-sm text-slate-500 hover:underline"
        >
          ← Back to User Management
        </Link>
        <h1 className="text-2xl font-bold text-slate-900">Edit User</h1>
        <p className="text-sm text-slate-500">
          Update the name or email. To change a user&apos;s role or password,
          deactivate the account and create a new one.
        </p>
      </div>

      <UserForm mode="edit" initialUser={user} />
    </div>
  );
}
