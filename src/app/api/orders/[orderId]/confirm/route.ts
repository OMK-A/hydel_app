// POST /api/orders/[orderId]/confirm — Sales marks the order
// CONFIRMED_BY_CLIENT after the client has signed the proforma.
//
// DEFENSE: cascade rule. Any open PR (PENDING/IN_PROGRESS) for this
// order auto-closes to CONFIRMED_BY_SALES inside the same transaction.
// Without this, Purchasing's queue would carry zombie PRs after the
// deal is locked in.
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { ProcurementOrderService } from "@/domain/services/ProcurementOrderService";
import { NotificationService } from "@/domain/services/NotificationService";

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
      clientName: true,
      createdById: true,
      deletedAt: true,
      confirmationStatus: true,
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
      {
        error: `Cannot confirm an order that is already ${order.confirmationStatus}`,
      },
      { status: 400 }
    );
  }

  try {
    // Atomic: order flip + PR cascade. We never want a confirmed order
    // sitting with a PENDING PR — that would leave Purchasing with a
    // task they can no longer act on.
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.clientOrder.update({
        where: { id: orderId },
        data: {
          confirmationStatus: "CONFIRMED_BY_CLIENT",
          confirmedAt: new Date(),
          confirmedById: user.id,
        },
        select: { id: true, confirmationStatus: true },
      });

      const openPR = await tx.purchaseRequest.findFirst({
        where: {
          orderId,
          status: { in: ["PENDING", "IN_PROGRESS"] },
        },
        select: { id: true },
      });

      let closedPRId: string | null = null;
      if (openPR) {
        await tx.purchaseRequest.update({
          where: { id: openPR.id },
          data: {
            status: "CONFIRMED_BY_SALES",
            investigationDoneAt: new Date(),
          },
        });
        closedPRId = openPR.id;
      }

      // Snapshot Sales' Decision section allocations into a ProcurementOrder.
      // Must be inside this tx so the snapshot is atomic with the status flip.
      const po = await ProcurementOrderService.generateFromConfirmedOrder(orderId, tx);

      return { updated, closedPRId, poId: po?.id ?? null };
    });

    // Bulkhead: notification failure must NOT affect the already-confirmed order.
    if (result.poId) {
      try {
        await NotificationService.notifyRole("PURCHASING_TEAM", {
          type: "NEW_PROCUREMENT_ORDER",
          message: `Nouvelle commande d'achat pour ${order.clientName}`,
          linkUrl: `/dashboard/purchase-requests/${result.poId}`,
        });
      } catch (err) {
        console.error(
          `[POST /api/orders/${orderId}/confirm] Notification failed after PO ${result.poId} created.`,
          err
        );
      }
    }

    return NextResponse.json(
      {
        ...result.updated,
        closedPurchaseRequestId: result.closedPRId,
        purchaseRequestClosed: result.closedPRId !== null,
        procurementOrderId: result.poId,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error(`[POST /api/orders/${orderId}/confirm] Unexpected error:`, err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
