import { notFound } from "next/navigation";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { SupplierForm } from "../../SupplierForm";

type PageProps = { params: Promise<{ supplierId: string }> };

export default async function EditSupplierPage({ params }: PageProps) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const { supplierId } = await params;

  const supplier = await prisma.supplier.findUnique({
    where: { id: supplierId },
  });
  if (!supplier || supplier.deletedAt !== null) {
    notFound();
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold text-slate-900">Edit Supplier</h1>
      <SupplierForm
        mode="edit"
        supplierId={supplier.id}
        initialValues={{
          name: supplier.name,
          contactEmail: supplier.contactEmail ?? "",
          contactPhone: supplier.contactPhone ?? "",
          paymentFlexibilityScore: String(supplier.paymentFlexibilityScore),
          availabilityScore: String(supplier.availabilityScore),
          customerServiceScore: String(supplier.customerServiceScore),
        }}
      />
    </div>
  );
}
