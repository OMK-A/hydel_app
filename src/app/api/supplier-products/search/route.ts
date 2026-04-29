// GET /api/supplier-products/search?q=… — Catalog autocomplete.
// Parallel to /api/products/search but searches SupplierProduct
// (the supplier catalog) instead of StockSnapshot, deduped by
// productCode. Tighter auth: PURCHASING_TEAM + ADMIN only.
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";

// Raw row shape returned by the $queryRaw call below. Mirrors the
// Sales-side /api/products/search pattern: columns aliased explicitly
// because Prisma's raw query helper preserves Postgres' lowercase
// folding for unquoted identifiers, and we want camelCase keys back.
type SearchRow = {
  productCode: string;
  productName: string;
};

/**
 * Catalog autocomplete — searches SupplierProduct (the supplier
 * catalog), accent-insensitive, DISTINCT by productCode.
 *
 * Tighter than /api/products/search (which is open to any authenticated
 * user, including Sales): this endpoint is Purchasing/Admin only since
 * Sales never browses supplier offerings directly.
 */
export async function GET(req: NextRequest) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);

  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";

  // Empty / 1-char query: return up to 50 distinct codes most recently
  // touched. Useful when the user opens the dropdown without typing.
  if (q.length < 2) {
    const rows = await prisma.$queryRaw<SearchRow[]>`
      WITH dedup AS (
        SELECT DISTINCT ON (sp."productCode")
               sp."productCode",
               sp."productName",
               sp."updatedAt"
        FROM "SupplierProduct" sp
        JOIN "Supplier" s ON s."id" = sp."supplierId"
        WHERE s."deletedAt" IS NULL
        ORDER BY sp."productCode", sp."updatedAt" DESC
      )
      SELECT "productCode", "productName"
      FROM dedup
      ORDER BY "updatedAt" DESC
      LIMIT 50
    `;
    return NextResponse.json({ items: rows }, { status: 200 });
  }

  // Accent-insensitive search across productCode + productName, then
  // pick one row per productCode (the most recently updated offer).
  const pattern = `%${q}%`;
  const rows = await prisma.$queryRaw<SearchRow[]>`
    WITH dedup AS (
      SELECT DISTINCT ON (sp."productCode")
             sp."productCode",
             sp."productName",
             sp."updatedAt"
      FROM "SupplierProduct" sp
      JOIN "Supplier" s ON s."id" = sp."supplierId"
      WHERE s."deletedAt" IS NULL
        AND (unaccent(sp."productCode") ILIKE unaccent(${pattern})
          OR unaccent(sp."productName") ILIKE unaccent(${pattern}))
      ORDER BY sp."productCode", sp."updatedAt" DESC
    )
    SELECT "productCode", "productName"
    FROM dedup
    ORDER BY "productCode" ASC
    LIMIT 50
  `;

  return NextResponse.json({ items: rows }, { status: 200 });
}
