import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";

// Empty string and null both mean "no contact info on file" — coerce to
// null so the DB stores one canonical absent representation.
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

const SupplierCreateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  contactEmail: optionalEmail,
  contactPhone: optionalString,
  paymentFlexibilityScore: score,
  availabilityScore: score,
  customerServiceScore: score,
});

export async function GET() {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);

  const suppliers = await prisma.supplier.findMany({
    where: { deletedAt: null },
    orderBy: { name: "asc" },
    include: { createdBy: { select: { id: true, name: true } } },
  });

  return NextResponse.json(suppliers, { status: 200 });
}

export async function POST(req: Request) {
  const user = await requireRole(["PURCHASING_TEAM", "ADMIN"]);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = SupplierCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const created = await prisma.supplier.create({
      data: { ...parsed.data, createdById: user.id },
    });
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    console.error("[POST /api/suppliers] Unexpected error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
