// /api/suppliers/[supplierId]/products — per-supplier product CRUD,
// driven by SupplierProductsManager.tsx on the supplier edit page.
// One row per (supplier, productCode). Used by the ranking algorithm:
// the same productCode legitimately appears across many suppliers.
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";

const SupplierProductCreateSchema = z.object({
  productCode: z.string().trim().min(1).max(100),
  productName: z.string().trim().min(1).max(300),
  unitPrice: z.number().positive(),
  deliveryTimeDays: z.number().int().positive().default(7),
  priceDate: z.string().nullable().optional(),
});

type Ctx = { params: Promise<{ supplierId: string }> };

async function ensureSupplier(supplierId: string) {
  const supplier = await prisma.supplier.findUnique({
    where: { id: supplierId },
    select: { id: true, deletedAt: true },
  });
  if (!supplier || supplier.deletedAt !== null) return null;
  return supplier;
}

export async function GET(_req: Request, ctx: Ctx) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const { supplierId } = await ctx.params;

  const supplier = await ensureSupplier(supplierId);
  if (!supplier) {
    return NextResponse.json({ error: "Supplier not found" }, { status: 404 });
  }

  const rows = await prisma.supplierProduct.findMany({
    where: { supplierId },
    orderBy: { productCode: "asc" },
  });

  // Decimal serializes awkwardly over JSON; coerce to number for the
  // client. SupplierProduct.unitPrice is non-nullable (Decimal, not Decimal?).
  const products = rows.map((r) => ({
    id: r.id,
    productCode: r.productCode,
    productName: r.productName,
    unitPrice: Number(r.unitPrice),
    deliveryTimeDays: r.deliveryTimeDays,
    priceDate: r.priceDate?.toISOString() ?? null,
    updatedAt: r.updatedAt.toISOString(),
  }));

  return NextResponse.json(products, { status: 200 });
}

export async function POST(req: Request, ctx: Ctx) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const { supplierId } = await ctx.params;

  const supplier = await ensureSupplier(supplierId);
  if (!supplier) {
    return NextResponse.json({ error: "Supplier not found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = SupplierProductCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const created = await prisma.supplierProduct.create({
      data: {
        supplierId,
        productCode: parsed.data.productCode,
        productName: parsed.data.productName,
        // Prisma Decimal accepts string input — toFixed(2) keeps precision
        // consistent with the StockSnapshot price column.
        unitPrice: parsed.data.unitPrice.toFixed(2),
        deliveryTimeDays: parsed.data.deliveryTimeDays,
        priceDate: parsed.data.priceDate ? new Date(parsed.data.priceDate) : null,
      },
    });

    return NextResponse.json(
      {
        id: created.id,
        productCode: created.productCode,
        productName: created.productName,
        unitPrice: Number(created.unitPrice),
        deliveryTimeDays: created.deliveryTimeDays,
        priceDate: created.priceDate?.toISOString() ?? null,
        updatedAt: created.updatedAt.toISOString(),
      },
      { status: 201 }
    );
  } catch (err) {
    console.error(
      `[POST /api/suppliers/${supplierId}/products] Unexpected error:`,
      err
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
