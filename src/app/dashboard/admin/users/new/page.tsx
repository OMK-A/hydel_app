// /dashboard/admin/users/new — Admin creates a user. UserForm in
// "create" mode shows the role select + initial password fields.
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/rbac";
import { UserForm } from "../UserForm";

export default async function NewUserPage() {
  await requireRole(["ADMIN"]);
  const t = await getTranslations("usersList");
  const tCommon = await getTranslations("common");

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-1">
        <Link
          href="/dashboard/admin/users"
          className="text-sm text-muted-foreground hover:underline"
        >
          {tCommon("backTo", { destination: t("title") })}
        </Link>
        <h1 className="text-2xl font-bold text-foreground">{t("newUserTitle")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("newUserDescription")}
        </p>
      </div>

      <UserForm mode="create" />
    </div>
  );
}
