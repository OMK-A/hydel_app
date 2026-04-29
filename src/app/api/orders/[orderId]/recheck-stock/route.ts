// POST /api/orders/[orderId]/recheck-stock — manual re-classification
// triggered by Sales' "Re-check stock" button on the order detail page.
// Same orchestration as POST /api/orders (sync, then check) but only
// re-classifies un-pushed items because pushed items are frozen.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { StockSyncService } from "@/domain/services/StockSyncService";
import { StockCheckService } from "@/domain/services/StockCheckService";

export async function POST(
  _req: Request,
  ctx: { params: Promise<{ orderId: string }> }
) {
  const user = await requireRole(["SALES", "ADMIN"]);
  const { orderId } = await ctx.params;

  const order = await prisma.clientOrder.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      createdById: true,
      deletedAt: true,
      confirmationStatus: true,
      status: true,
    },
  });
  if (!order || order.deletedAt !== null) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }
  if (user.role === "SALES" && order.createdById !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (order.confirmationStatus !== "WORKING") {
    return NextResponse.json(
      { error: "Cannot re-check a non-WORKING order" },
      { status: 400 }
    );
  }
  if (
    order.status === "PURCHASING_CONFIRMED" ||
    order.status === "PROPOSAL_SENT" ||
    order.status === "PROFORMA_ISSUED" ||
    order.status === "CLOSED"
  ) {
    return NextResponse.json(
      {
        error:
          "This order's investigation has been completed. Confirm or dismiss the order to proceed.",
      },
      { status: 400 }
    );
  }

  // Bulkhead: a sync failure must not block the re-check. Worst case the
  // snapshot is stale and we classify against the last known state.
  try {
    await StockSyncService.syncFromDjawahir();
  } catch (syncErr) {
    console.error(
      `[POST /api/orders/${orderId}/recheck-stock] Djawahir sync failed; ` +
        `proceeding with last known StockSnapshot.`,
      syncErr
    );
  }

  try {
    const result = await StockCheckService.checkOrder(orderId, user.id);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    console.error(
      `[POST /api/orders/${orderId}/recheck-stock] Stock check failed:`,
      err
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
