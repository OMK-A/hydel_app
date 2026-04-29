// POST /api/orders/[orderId]/dismiss — Sales walks away from the deal.
// Mirror of confirm: same cascade pattern, but PR closes to
// DISMISSED_BY_SALES instead of CONFIRMED_BY_SALES so Purchasing knows
// to stop sourcing.
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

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
        error: `Cannot dismiss an order that is already ${order.confirmationStatus}`,
      },
      { status: 400 }
    );
  }

  try {
    // Atomic: order flip + PR cascade. A dismissed order with a still-open
    // PR would leave Purchasing investigating a deal that no longer exists.
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.clientOrder.update({
        where: { id: orderId },
        data: {
          confirmationStatus: "DISMISSED",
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
            status: "DISMISSED_BY_SALES",
            // Cascade-closed PRs set investigationDoneAt for consistent
            // terminal-status timestamps; the semantic is "PR closed at
            // this time" regardless of how it closed.
            investigationDoneAt: new Date(),
          },
        });
        closedPRId = openPR.id;
      }

      return { updated, closedPRId };
    });

    return NextResponse.json(
      {
        ...result.updated,
        closedPurchaseRequestId: result.closedPRId,
        purchaseRequestClosed: result.closedPRId !== null,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error(`[POST /api/orders/${orderId}/dismiss] Unexpected error:`, err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
