// GET /api/suppliers/rank?productCode=X — thin Controller over
// SupplierRankingService. Used by the PR Investigation supplier
// picker. Read-only. PURCHASING_TEAM and ADMIN only.
//
// SupplierRankingService (protected file) doesn't expose workedWithBefore,
// so we enrich the response with a single batch query here.
import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/rbac";
import { SupplierRankingService } from "@/domain/services/SupplierRankingService";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);

  const productCode = req.nextUrl.searchParams.get("productCode")?.trim() ?? "";
  if (productCode.length === 0) {
    return NextResponse.json(
      { error: "productCode query param required" },
      { status: 400 }
    );
  }

  const ranked = await SupplierRankingService.rankSuppliersFor(productCode);

  if (ranked.length === 0) {
    return NextResponse.json(ranked, { status: 200 });
  }

  const supplierIds = ranked.map((r) => r.supplierId);
  const productIds = ranked.map((r) => r.supplierProductId);

  const [suppliers, products] = await Promise.all([
    prisma.supplier.findMany({
      where: { id: { in: supplierIds } },
      select: { id: true, workedWithBefore: true },
    }),
    prisma.supplierProduct.findMany({
      where: { id: { in: productIds } },
      select: { id: true, priceDate: true },
    }),
  ]);

  const workedMap = new Map(suppliers.map((s) => [s.id, s.workedWithBefore]));
  const priceDateMap = new Map(products.map((p) => [p.id, p.priceDate]));

  const enriched = ranked.map((r) => ({
    ...r,
    workedWithBefore: workedMap.get(r.supplierId) ?? false,
    priceDate: priceDateMap.get(r.supplierProductId)?.toISOString() ?? null,
  }));

  return NextResponse.json(enriched, { status: 200 });
}
