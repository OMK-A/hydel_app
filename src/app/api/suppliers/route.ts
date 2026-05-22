// /api/suppliers — Supplier collection endpoint.
//   GET  → list active suppliers (used by /dashboard/suppliers).
//   POST → create supplier with V2 fields + child relations
//          (phones, types, statuts, brand/category coverage). All
//          inserts run in a single $transaction so a partial failure
//          rolls back the supplier too.
import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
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

// `<input type="date">` returns "YYYY-MM-DD"; we accept that or full ISO,
// or empty/null. Conversion to Date happens in the handler so that an
// invalid date can be returned as a clear 400.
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

const SupplierCreateSchema = z.object({
  // Existing scalars
  name: z.string().trim().min(1).max(200),
  contactEmail: optionalEmail,
  contactPhone: optionalString,
  paymentFlexibilityScore: score,
  availabilityScore: score,
  customerServiceScore: score,

  // V2 scalars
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

  // V2 array relations (all optional)
  phones: z.array(PhoneEntry).optional(),
  types: z.array(SupplierTypeKindEnum).optional(),
  statuts: z.array(SupplierStatutEnum).optional(),
  brandCoverage: z.array(BrandCoverageEntry).optional(),
  categoryCoverage: z.array(CategoryCoverageEntry).optional(),
});

function parseOptionalDate(
  value: string | null
): { ok: true; value: Date | null } | { ok: false; field: string } {
  if (value === null) return { ok: true, value: null };
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return { ok: false, field: value };
  return { ok: true, value: d };
}

// De-dupe utilities — array relations have @@unique constraints in the
// schema, so we strip duplicates before insert to avoid P2002 surfaces.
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

const VALID_TYPES = [
  "IMPORTATEUR",
  "FABRICANT",
  "DISTRIBUTEUR",
  "REVENDEUR",
] as const;
const VALID_STATUTS = [
  "INTERESSANT",
  "A_RAPPELER",
  "A_VISITER",
  "DEJA_AVANCE",
] as const;
type ValidType = (typeof VALID_TYPES)[number];
type ValidStatut = (typeof VALID_STATUTS)[number];

export async function GET(req: Request) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);

  const { searchParams } = new URL(req.url);
  const supplierIdFilter = searchParams.get("supplierId")?.trim() || null;
  const categoryFilter = searchParams.get("category")?.trim() || null;
  const subCategoryFilter = searchParams.get("subCategory")?.trim() || null;
  const wilayaFilter = searchParams.get("wilaya")?.trim() || null;
  const workedParam = searchParams.get("worked");
  const workedFilter =
    workedParam === "yes" ? true : workedParam === "no" ? false : null;
  const typeParam = searchParams.get("type")?.trim();
  const typeFilter: ValidType | null =
    typeParam && (VALID_TYPES as readonly string[]).includes(typeParam)
      ? (typeParam as ValidType)
      : null;
  const statutParam = searchParams.get("statut")?.trim();
  const statutFilter: ValidStatut | null =
    statutParam && (VALID_STATUTS as readonly string[]).includes(statutParam)
      ? (statutParam as ValidStatut)
      : null;

  const where: Prisma.SupplierWhereInput = {
    deletedAt: null,
    ...(supplierIdFilter ? { id: supplierIdFilter } : {}),
    ...(wilayaFilter ? { wilaya: wilayaFilter } : {}),
    ...(workedFilter !== null ? { workedWithBefore: workedFilter } : {}),
    ...(typeFilter ? { types: { some: { type: typeFilter } } } : {}),
    ...(statutFilter ? { statuts: { some: { statut: statutFilter } } } : {}),
    ...(categoryFilter && !subCategoryFilter
      ? { categoryCoverage: { some: { category: categoryFilter } } }
      : {}),
    ...(categoryFilter && subCategoryFilter
      ? { categoryCoverage: { some: { category: categoryFilter, subCategory: subCategoryFilter } } }
      : {}),
  };

  const suppliers = await prisma.supplier.findMany({
    where,
    orderBy: { name: "asc" },
    include: {
      createdBy: { select: { id: true, name: true } },
      categoryCoverage: { select: { category: true, subCategory: true } },
    },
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
  const input = parsed.data;

  const dateAppelParsed = parseOptionalDate(input.dateAppel);
  if (!dateAppelParsed.ok) {
    return NextResponse.json(
      { error: `Invalid dateAppel: ${dateAppelParsed.field}` },
      { status: 400 }
    );
  }
  const dateMissionParsed = parseOptionalDate(input.dateMission);
  if (!dateMissionParsed.ok) {
    return NextResponse.json(
      { error: `Invalid dateMission: ${dateMissionParsed.field}` },
      { status: 400 }
    );
  }

  const phones = input.phones ?? [];
  const types = dedupeBy(input.types ?? [], (t) => t);
  const statuts = dedupeBy(input.statuts ?? [], (s) => s);
  const brandCoverage = dedupeBy(input.brandCoverage ?? [], (b) => b.family);
  const categoryCoverage = dedupeBy(
    input.categoryCoverage ?? [],
    (c) => `${c.category}::${c.subCategory}`
  );

  try {
    const created = await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.create({
        data: {
          name: input.name,
          contactEmail: input.contactEmail,
          contactPhone: input.contactPhone,
          paymentFlexibilityScore: input.paymentFlexibilityScore,
          availabilityScore: input.availabilityScore,
          customerServiceScore: input.customerServiceScore,
          wilaya: input.wilaya,
          address: input.address,
          responsable: input.responsable,
          website: input.website,
          facebook: input.facebook,
          ouedkniss: input.ouedkniss,
          fax: input.fax,
          dateAppel: dateAppelParsed.value,
          dateMission: dateMissionParsed.value,
          lastComment: input.lastComment,
          commentHistory: input.commentHistory,
          workedWithBefore: input.workedWithBefore ?? false,
          createdById: user.id,
        },
        select: { id: true },
      });

      if (phones.length > 0) {
        await tx.supplierPhone.createMany({
          data: phones.map((p) => ({
            supplierId: supplier.id,
            label: p.label,
            number: p.number,
          })),
        });
      }
      if (types.length > 0) {
        await tx.supplierTypeAssignment.createMany({
          data: types.map((t) => ({ supplierId: supplier.id, type: t })),
        });
      }
      if (statuts.length > 0) {
        await tx.supplierStatutAssignment.createMany({
          data: statuts.map((s) => ({ supplierId: supplier.id, statut: s })),
        });
      }
      if (brandCoverage.length > 0) {
        await tx.supplierBrandCoverage.createMany({
          data: brandCoverage.map((b) => ({
            supplierId: supplier.id,
            family: b.family,
            brandNames: b.brandNames,
          })),
        });
      }
      if (categoryCoverage.length > 0) {
        await tx.supplierCategoryCoverage.createMany({
          data: categoryCoverage.map((c) => ({
            supplierId: supplier.id,
            category: c.category,
            subCategory: c.subCategory,
          })),
        });
      }

      return supplier;
    });

    return NextResponse.json({ id: created.id }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/suppliers] Unexpected error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
