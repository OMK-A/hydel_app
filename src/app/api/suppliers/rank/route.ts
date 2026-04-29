// GET /api/suppliers/rank?productCode=X — thin Controller over
// SupplierRankingService. Used by the PR Investigation supplier
// picker. Read-only. PURCHASING_TEAM and ADMIN only.
import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/rbac";
import { SupplierRankingService } from "@/domain/services/SupplierRankingService";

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
  return NextResponse.json(ranked, { status: 200 });
}
