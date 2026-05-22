import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/rbac";
import { resolveSellingPricesForOrder } from "@/domain/services/OrderPricingService";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  await requireRole(["SALES", "ADMIN"]);
  const { orderId } = await params;

  const priceMap = await resolveSellingPricesForOrder(orderId);

  return NextResponse.json({
    sellingPrices: Object.fromEntries(priceMap.entries()),
  });
}
