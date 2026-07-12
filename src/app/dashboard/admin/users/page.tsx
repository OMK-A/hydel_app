// /dashboard/admin/users — ADMIN-only user management list. The "(you)"
// label flags the current admin's row; ToggleActiveButton hides the
// deactivate option on that row to enforce no-self-deactivation.
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { roleBadgeStyle, roleLabelKey } from "./role-badge";
import { ToggleActiveButton } from "./ToggleActiveButton";

export default async function AdminUsersPage() {
  const admin = await requireRole(["ADMIN"]);
  const t = await getTranslations("usersList");
  const tUserForm = await getTranslations("userForm");
  const tOrders = await getTranslations("orders");
  const tList = await getTranslations("listCommon");
  const tCommon = await getTranslations("common");

  const users = await prisma.user.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      createdAt: true,
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-foreground">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">
            {t("description")}
          </p>
        </div>
        <Link
          href="/dashboard/admin/users/new"
          className={buttonVariants({ variant: "default", size: "sm" })}
        >
          {t("newUser")}
        </Link>
      </div>

      {users.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-12 text-center">
          <p className="text-muted-foreground">{t("noUsersYet")}</p>
        </div>
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tOrders("name")}</TableHead>
                <TableHead>{tOrders("email")}</TableHead>
                <TableHead>{t("role")}</TableHead>
                <TableHead>{t("active")}</TableHead>
                <TableHead>{tList("createdAt")}</TableHead>
                <TableHead className="text-right">{tList("actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => {
                const role = roleBadgeStyle(u.role);
                const isSelf = u.id === admin.id;
                return (
                  <TableRow key={u.id}>
                    <TableCell className="font-medium">
                      {u.name}
                      {isSelf && (
                        <span className="ml-2 text-xs text-muted-foreground">
                          {t("you")}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-foreground">{u.email}</TableCell>
                    <TableCell>
                      <Badge variant={role.variant} className={role.className}>
                        {tUserForm(roleLabelKey(u.role))}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {u.isActive ? (
                        <Badge
                          variant="secondary"
                          className="bg-emerald-100 text-emerald-800"
                        >
                          {t("active")}
                        </Badge>
                      ) : (
                        <Badge
                          variant="secondary"
                          className="bg-red-100 text-red-800"
                        >
                          {t("deactivated")}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {u.createdAt.toLocaleDateString()}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-3">
                        <Link
                          href={`/dashboard/admin/users/${u.id}/edit`}
                          className="text-sm font-medium text-indigo-600 hover:underline"
                        >
                          {tCommon("edit")}
                        </Link>
                        <ToggleActiveButton
                          userId={u.id}
                          isActive={u.isActive}
                          isSelf={isSelf}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
