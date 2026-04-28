import { notFound } from "next/navigation";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { SupplierForm } from "../../SupplierForm";
import {
  SupplierProductsManager,
  type SupplierProductRow,
} from "./SupplierProductsManager";

type PageProps = { params: Promise<{ supplierId: string }> };

export default async function EditSupplierPage({ params }: PageProps) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const { supplierId } = await params;

  const supplier = await prisma.supplier.findUnique({
    where: { id: supplierId },
    include: {
      products: {
        orderBy: { productCode: "asc" },
      },
    },
  });
  if (!supplier || supplier.deletedAt !== null) {
    notFound();
  }

  // Decimal → number for the client (server passes plain JSON-safe data).
  const initialProducts: SupplierProductRow[] = supplier.products.map((p) => ({
    id: p.id,
    productCode: p.productCode,
    productName: p.productName,
    unitPrice: Number(p.unitPrice),
    deliveryTimeDays: p.deliveryTimeDays,
  }));

  return (
    <div className="mx-auto max-w-4xl space-y-8">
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
      <hr className="border-slate-200" />
      <SupplierProductsManager
        supplierId={supplier.id}
        initialProducts={initialProducts}
      />
    </div>
  );
}
