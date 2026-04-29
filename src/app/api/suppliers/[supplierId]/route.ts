// /api/suppliers/[supplierId] — single Supplier mutations.
//   GET    → full supplier with all V2 children.
//   PATCH  → partial update; replaces array children using the
//            "deleteMany then createMany" pattern inside a transaction
//            (simpler than diffing arrays, atomic by construction).
//   DELETE → soft-delete via deletedAt — keeps historical PR + product
//            references resolvable.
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

const optionalLongString = z
  .string()
  .trim()
  .max(5000)
  .optional()
  .nullable()
  .transform((v) => (v === undefined || v === null || v === "" ? null : v));

const optionalEmail = z
  .union([z.literal(""), z.string().email().max(200), z.null()])
  .optional()
  .transform((v) => (v === undefined || v === null || v === "" ? null : v));

const optionalDateString = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v === undefined || v === null || v === "" ? null : v));

const score = z.number().min(0).max(5);

const SupplierTypeKindEnum = z.enum([
  "IMPORTATEUR",
  "FABRICANT",
  "DISTRIBUTEUR",
  "REVENDEUR",
]);
const SupplierStatutEnum = z.enum([
  "INTERESSANT",
  "A_RAPPELER",
  "A_VISITER",
  "DEJA_AVANCE",
]);

const PhoneEntry = z.object({
  label: z.string().trim().min(1).max(50),
  number: z.string().trim().min(1).max(50),
});
const BrandCoverageEntry = z.object({
  family: z.string().trim().min(1).max(100),
  brandNames: z.string().trim().min(1).max(500),
});
const CategoryCoverageEntry = z.object({
  category: z.string().trim().min(1).max(100),
  subCategory: z.string().trim().min(1).max(200),
});

// All fields optional — only update what's sent.
const SupplierUpdateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  contactEmail: optionalEmail,
  contactPhone: optionalString,
  paymentFlexibilityScore: score.optional(),
  availabilityScore: score.optional(),
  customerServiceScore: score.optional(),

  wilaya: optionalString,
  address: optionalLongString,
  responsable: optionalString,
  website: optionalString,
  facebook: optionalString,
  ouedkniss: optionalString,
  fax: optionalString,
  dateAppel: optionalDateString,
  dateMission: optionalDateString,
  lastComment: optionalLongString,
  commentHistory: optionalLongString,
  workedWithBefore: z.boolean().optional(),

  phones: z.array(PhoneEntry).optional(),
  types: z.array(SupplierTypeKindEnum).optional(),
  statuts: z.array(SupplierStatutEnum).optional(),
  brandCoverage: z.array(BrandCoverageEntry).optional(),
  categoryCoverage: z.array(CategoryCoverageEntry).optional(),
});

function parseOptionalDate(
  value: string | null | undefined
): { ok: true; value: Date | null } | { ok: false; field: string } {
  if (value === undefined) return { ok: true, value: null };
  if (value === null) return { ok: true, value: null };
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return { ok: false, field: value };
  return { ok: true, value: d };
}

function dedupeBy<T, K>(arr: T[], keyFn: (t: T) => K): T[] {
  const seen = new Set<K>();
  const out: T[] = [];
  for (const item of arr) {
    const key = keyFn(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

type Ctx = { params: Promise<{ supplierId: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const { supplierId } = await ctx.params;

  const supplier = await prisma.supplier.findUnique({
    where: { id: supplierId },
    include: {
      createdBy: { select: { id: true, name: true } },
      phones: true,
      types: true,
      statuts: true,
      brandCoverage: true,
      categoryCoverage: true,
    },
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
  const input = parsed.data;
  const bodyKeys = body && typeof body === "object" ? Object.keys(body) : [];
  const sent = (k: string) => bodyKeys.includes(k);

  // Validate dates only if present in the payload.
  let dateAppelValue: Date | null | undefined = undefined;
  if (sent("dateAppel")) {
    const r = parseOptionalDate(input.dateAppel);
    if (!r.ok) {
      return NextResponse.json(
        { error: `Invalid dateAppel: ${r.field}` },
        { status: 400 }
      );
    }
    dateAppelValue = r.value;
  }
  let dateMissionValue: Date | null | undefined = undefined;
  if (sent("dateMission")) {
    const r = parseOptionalDate(input.dateMission);
    if (!r.ok) {
      return NextResponse.json(
        { error: `Invalid dateMission: ${r.field}` },
        { status: 400 }
      );
    }
    dateMissionValue = r.value;
  }

  // Build the scalar update payload only with keys actually sent — avoids
  // accidentally writing nulls to fields the caller never mentioned.
  const scalarUpdate: Record<string, unknown> = {};
  if (sent("name")) scalarUpdate.name = input.name;
  if (sent("contactEmail")) scalarUpdate.contactEmail = input.contactEmail;
  if (sent("contactPhone")) scalarUpdate.contactPhone = input.contactPhone;
  if (sent("paymentFlexibilityScore"))
    scalarUpdate.paymentFlexibilityScore = input.paymentFlexibilityScore;
  if (sent("availabilityScore"))
    scalarUpdate.availabilityScore = input.availabilityScore;
  if (sent("customerServiceScore"))
    scalarUpdate.customerServiceScore = input.customerServiceScore;

  if (sent("wilaya")) scalarUpdate.wilaya = input.wilaya;
  if (sent("address")) scalarUpdate.address = input.address;
  if (sent("responsable")) scalarUpdate.responsable = input.responsable;
  if (sent("website")) scalarUpdate.website = input.website;
  if (sent("facebook")) scalarUpdate.facebook = input.facebook;
  if (sent("ouedkniss")) scalarUpdate.ouedkniss = input.ouedkniss;
  if (sent("fax")) scalarUpdate.fax = input.fax;
  if (sent("dateAppel")) scalarUpdate.dateAppel = dateAppelValue;
  if (sent("dateMission")) scalarUpdate.dateMission = dateMissionValue;
  if (sent("lastComment")) scalarUpdate.lastComment = input.lastComment;
  if (sent("commentHistory"))
    scalarUpdate.commentHistory = input.commentHistory;
  if (sent("workedWithBefore"))
    scalarUpdate.workedWithBefore = input.workedWithBefore;

  try {
    await prisma.$transaction(async (tx) => {
      if (Object.keys(scalarUpdate).length > 0) {
        await tx.supplier.update({
          where: { id: supplierId },
          data: scalarUpdate,
        });
      }

      // Replace strategy on each array field that was sent — simpler
      // than a diff and safe under the transaction.
      if (sent("phones")) {
        await tx.supplierPhone.deleteMany({ where: { supplierId } });
        const rows = input.phones ?? [];
        if (rows.length > 0) {
          await tx.supplierPhone.createMany({
            data: rows.map((p) => ({
              supplierId,
              label: p.label,
              number: p.number,
            })),
          });
        }
      }
      if (sent("types")) {
        await tx.supplierTypeAssignment.deleteMany({ where: { supplierId } });
        const rows = dedupeBy(input.types ?? [], (t) => t);
        if (rows.length > 0) {
          await tx.supplierTypeAssignment.createMany({
            data: rows.map((t) => ({ supplierId, type: t })),
          });
        }
      }
      if (sent("statuts")) {
        await tx.supplierStatutAssignment.deleteMany({
          where: { supplierId },
        });
        const rows = dedupeBy(input.statuts ?? [], (s) => s);
        if (rows.length > 0) {
          await tx.supplierStatutAssignment.createMany({
            data: rows.map((s) => ({ supplierId, statut: s })),
          });
        }
      }
      if (sent("brandCoverage")) {
        await tx.supplierBrandCoverage.deleteMany({ where: { supplierId } });
        const rows = dedupeBy(input.brandCoverage ?? [], (b) => b.family);
        if (rows.length > 0) {
          await tx.supplierBrandCoverage.createMany({
            data: rows.map((b) => ({
              supplierId,
              family: b.family,
              brandNames: b.brandNames,
            })),
          });
        }
      }
      if (sent("categoryCoverage")) {
        await tx.supplierCategoryCoverage.deleteMany({
          where: { supplierId },
        });
        const rows = dedupeBy(
          input.categoryCoverage ?? [],
          (c) => `${c.category}::${c.subCategory}`
        );
        if (rows.length > 0) {
          await tx.supplierCategoryCoverage.createMany({
            data: rows.map((c) => ({
              supplierId,
              category: c.category,
              subCategory: c.subCategory,
            })),
          });
        }
      }
    });

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (err) {
    console.error(
      `[PATCH /api/suppliers/${supplierId}] Unexpected error:`,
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
    console.error(
      `[DELETE /api/suppliers/${supplierId}] Unexpected error:`,
      err
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
