// /dashboard/suppliers/new — supplier creation. Hosts SupplierForm
// in "create" mode; same form file is reused for edit.
import { requireRole } from "@/lib/rbac";
import { SupplierForm } from "../SupplierForm";

export default async function NewSupplierPage() {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold text-foreground">New Supplier</h1>
      <SupplierForm mode="create" />
    </div>
  );
}
