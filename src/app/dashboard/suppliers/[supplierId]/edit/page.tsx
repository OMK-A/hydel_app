// /dashboard/suppliers/[id]/edit — Server Component fetches the
// supplier with all V2 children (phones, types, statuts, brand /
// category coverage, products), seeds the SupplierForm, and renders
// SupplierProductsManager underneath for per-product CRUD.
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { SupplierForm, type SupplierFormValues } from "../../SupplierForm";
import {
  SupplierProductsManager,
  type SupplierProductRow,
} from "./SupplierProductsManager";

type PageProps = { params: Promise<{ supplierId: string }> };

// "YYYY-MM-DD" for the <input type="date"> field. Pull straight off the
// Date's UTC components so the value matches what the DB stored.
function isoDate(d: Date | null): string {
  if (!d) return "";
  const yyyy = String(d.getUTCFullYear());
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export default async function EditSupplierPage({ params }: PageProps) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const { supplierId } = await params;

  const supplier = await prisma.supplier.findUnique({
    where: { id: supplierId },
    include: {
      products: {
        orderBy: { productCode: "asc" },
      },
      phones: true,
      types: true,
      statuts: true,
      brandCoverage: true,
      categoryCoverage: true,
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
    priceDate: p.priceDate?.toISOString() ?? null,
  }));

  const brandCoverageByFamily: Record<string, string> = {};
  for (const b of supplier.brandCoverage) {
    brandCoverageByFamily[b.family] = b.brandNames;
  }

  const initialValues: SupplierFormValues = {
    name: supplier.name,
    contactEmail: supplier.contactEmail ?? "",
    contactPhone: supplier.contactPhone ?? "",
    paymentFlexibilityScore: String(supplier.paymentFlexibilityScore),
    availabilityScore: String(supplier.availabilityScore),
    customerServiceScore: String(supplier.customerServiceScore),

    wilaya: supplier.wilaya ?? "",
    address: supplier.address ?? "",
    responsable: supplier.responsable ?? "",
    website: supplier.website ?? "",
    facebook: supplier.facebook ?? "",
    ouedkniss: supplier.ouedkniss ?? "",
    fax: supplier.fax ?? "",
    dateAppel: isoDate(supplier.dateAppel),
    dateMission: isoDate(supplier.dateMission),
    lastComment: supplier.lastComment ?? "",
    commentHistory: supplier.commentHistory ?? "",
    workedWithBefore: supplier.workedWithBefore,

    phones: supplier.phones.map((p) => ({ label: p.label, number: p.number })),
    types: supplier.types.map((t) => t.type),
    statuts: supplier.statuts.map((s) => s.statut),
    brandCoverageByFamily,
    categoryCoverage: supplier.categoryCoverage.map((c) => ({
      category: c.category,
      subCategory: c.subCategory,
    })),
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <h1 className="text-2xl font-bold text-slate-900">Edit Supplier</h1>
      <SupplierForm
        mode="edit"
        supplierId={supplier.id}
        initialValues={initialValues}
      />
      <hr className="border-slate-200" />
      <SupplierProductsManager
        supplierId={supplier.id}
        initialProducts={initialProducts}
      />
    </div>
  );
}
