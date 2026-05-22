// PATCH/DELETE single SupplierProduct row. Mutated from the supplier
// edit page's products manager. DELETE is hard-delete here (the parent
// supplier carries the soft-delete flag instead).
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";

const SupplierProductUpdateSchema = z.object({
  productCode: z.string().trim().min(1).max(100),
  productName: z.string().trim().min(1).max(300),
  unitPrice: z.number().positive(),
  deliveryTimeDays: z.number().int().positive(),
  priceDate: z.string().nullable().optional(),
});

type Ctx = { params: Promise<{ supplierId: string; productId: string }> };

async function loadSupplierAndProduct(supplierId: string, productId: string) {
  const supplier = await prisma.supplier.findUnique({
    where: { id: supplierId },
    select: { id: true, deletedAt: true },
  });
  if (!supplier || supplier.deletedAt !== null) {
    return { error: "Supplier not found" as const, status: 404 };
  }
  const product = await prisma.supplierProduct.findUnique({
    where: { id: productId },
    select: { id: true, supplierId: true },
  });
  if (!product) {
    return { error: "Product not found" as const, status: 404 };
  }
  if (product.supplierId !== supplierId) {
    return {
      error: "Product does not belong to this supplier" as const,
      status: 400,
    };
  }
  return { ok: true as const };
}

export async function PATCH(req: Request, ctx: Ctx) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const { supplierId, productId } = await ctx.params;

  const guard = await loadSupplierAndProduct(supplierId, productId);
  if ("error" in guard) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = SupplierProductUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const updated = await prisma.supplierProduct.update({
      where: { id: productId },
      data: {
        productCode: parsed.data.productCode,
        productName: parsed.data.productName,
        unitPrice: parsed.data.unitPrice.toFixed(2),
        deliveryTimeDays: parsed.data.deliveryTimeDays,
        priceDate: parsed.data.priceDate !== undefined
          ? (parsed.data.priceDate ? new Date(parsed.data.priceDate) : null)
          : undefined,
      },
    });
    return NextResponse.json(
      {
        id: updated.id,
        productCode: updated.productCode,
        productName: updated.productName,
        unitPrice: Number(updated.unitPrice),
        deliveryTimeDays: updated.deliveryTimeDays,
        priceDate: updated.priceDate?.toISOString() ?? null,
        updatedAt: updated.updatedAt.toISOString(),
      },
      { status: 200 }
    );
  } catch (err) {
    console.error(
      `[PATCH /api/suppliers/${supplierId}/products/${productId}] Unexpected error:`,
      err
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const { supplierId, productId } = await ctx.params;

  const guard = await loadSupplierAndProduct(supplierId, productId);
  if ("error" in guard) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }

  try {
    // Hard delete: SupplierProduct rows are easy to recreate and aren't
    // referenced from PurchaseRequestItems (the PR snapshot stores its
    // own confirmedPrice / confirmedQuantity, not a SupplierProduct FK).
    await prisma.supplierProduct.delete({ where: { id: productId } });
    return NextResponse.json({ id: productId }, { status: 200 });
  } catch (err) {
    console.error(
      `[DELETE /api/suppliers/${supplierId}/products/${productId}] Unexpected error:`,
      err
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
