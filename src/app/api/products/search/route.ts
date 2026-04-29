// GET /api/products/search?q=… — Sales' product autocomplete. Searches
// StockSnapshot (Djawahir cache) accent-insensitively via Postgres
// unaccent + ILIKE. requireAuth (any logged-in user) — Sales needs
// this on the order-create flow.
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { StockSyncService } from "@/domain/services/StockSyncService";

// Raw row shape returned by the $queryRaw call below. We cast unitPrice
// to text on the SQL side to dodge Prisma's Decimal serialization quirks
// inside raw queries — a plain string is trivial to JSON-encode.
type SearchRow = {
  productCode: string;
  productName: string;
  quantityInStock: number;
  unitPrice: string | null;
};

export async function GET(req: NextRequest) {
  await requireAuth();

  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";

  // Short-circuit on too-short queries: avoids hammering the snapshot
  // table with one-character LIKE scans on every keystroke.
  if (q.length < 2) {
    return NextResponse.json([], { status: 200 });
  }

  // Bulkhead: a sync failure must not break search. Worst case we
  // search against a slightly stale snapshot — better than no results.
  try {
    await StockSyncService.syncFromDjawahir();
  } catch (err) {
    console.error("[GET /api/products/search] Djawahir sync failed:", err);
  }

  // Accent-insensitive search: unaccent() strips diacritics on both
  // sides so "manometre" matches "Manomètre". ILIKE handles case.
  // Requires the unaccent extension — see migration enable_unaccent.
  const pattern = `%${q}%`;
  const rows = await prisma.$queryRaw<SearchRow[]>`
    SELECT "productCode",
           "productName",
           "quantityInStock",
           "unitPrice"::text AS "unitPrice"
    FROM "StockSnapshot"
    WHERE unaccent("productCode") ILIKE unaccent(${pattern})
       OR unaccent("productName") ILIKE unaccent(${pattern})
    ORDER BY "productCode" ASC
    LIMIT 20
  `;

  const results = rows.map((r) => ({
    productCode: r.productCode,
    productName: r.productName,
    quantityInStock: r.quantityInStock,
    unitPrice: r.unitPrice === null ? null : Number(r.unitPrice),
  }));

  return NextResponse.json(results, { status: 200 });
}
