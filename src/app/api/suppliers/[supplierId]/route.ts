import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";

const optionalString = z
  .string()
  .trim()
  .max(200)
  .optional()
  .nullable()
  .transform((v) => (v === undefined || v === null || v === "" ? null : v));

const optionalEmail = z
  .union([z.literal(""), z.string().email().max(200), z.null()])
  .optional()
  .transform((v) => (v === undefined || v === null || v === "" ? null : v));

const score = z.number().min(0).max(5);

const SupplierUpdateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  contactEmail: optionalEmail,
  contactPhone: optionalString,
  paymentFlexibilityScore: score,
  availabilityScore: score,
  customerServiceScore: score,
});

type Ctx = { params: Promise<{ supplierId: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const { supplierId } = await ctx.params;

  const supplier = await prisma.supplier.findUnique({
    where: { id: supplierId },
    include: { createdBy: { select: { id: true, name: true } } },
  });
  if (!supplier || supplier.deletedAt !== null) {
    return NextResponse.json({ error: "Supplier not found" }, { status: 404 });
  }
  return NextResponse.json(supplier, { status: 200 });
}

export async function PATCH(req: Request, ctx: Ctx) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const { supplierId } = await ctx.params;

  const existing = await prisma.supplier.findUnique({
    where: { id: supplierId },
    select: { id: true, deletedAt: true },
  });
  if (!existing || existing.deletedAt !== null) {
    return NextResponse.json({ error: "Supplier not found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = SupplierUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const updated = await prisma.supplier.update({
      where: { id: supplierId },
      data: parsed.data,
    });
    return NextResponse.json(updated, { status: 200 });
  } catch (err) {
    console.error(`[PATCH /api/suppliers/${supplierId}] Unexpected error:`, err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const { supplierId } = await ctx.params;

  const existing = await prisma.supplier.findUnique({
    where: { id: supplierId },
    select: { id: true, deletedAt: true },
  });
  if (!existing || existing.deletedAt !== null) {
    return NextResponse.json({ error: "Supplier not found" }, { status: 404 });
  }

  try {
    // Soft-delete: keep the row so historical PR investigations and
    // SupplierProduct rows still resolve their supplier reference.
    await prisma.supplier.update({
      where: { id: supplierId },
      data: { deletedAt: new Date() },
    });
    return NextResponse.json({ id: supplierId }, { status: 200 });
  } catch (err) {
    console.error(`[DELETE /api/suppliers/${supplierId}] Unexpected error:`, err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
