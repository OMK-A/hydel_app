// POST /api/admin/orders/[orderId]/reopen
// Reverts a CONFIRMED_BY_CLIENT or DISMISSED order back to WORKING.
// Cascade: CONFIRMED_BY_SALES / DISMISSED_BY_SALES PRs → IN_PROGRESS.
// RESOLVED PRs (submitted before confirmation) stay RESOLVED.
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ orderId: string }> };

export async function POST(_req: Request, ctx: Ctx) {
  await requireRole(["ADMIN"]);
  const { orderId } = await ctx.params;

  const order = await prisma.clientOrder.findUnique({
    where: { id: orderId },
    select: { id: true, confirmationStatus: true },
  });
  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }
  if (order.confirmationStatus === "WORKING") {
    return NextResponse.json(
      { error: "Order is already in WORKING state" },
      { status: 400 }
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.clientOrder.update({
      where: { id: orderId },
      data: {
        confirmationStatus: "WORKING",
        confirmedAt: null,
        confirmedById: null,
      },
    });

    // Only revert PRs that were cascade-closed by the confirm/dismiss action.
    // RESOLVED PRs closed on their own (investigation submitted) and stay closed.
    await tx.purchaseRequest.updateMany({
      where: {
        orderId,
        status: { in: ["CONFIRMED_BY_SALES", "DISMISSED_BY_SALES"] },
      },
      data: {
        status: "IN_PROGRESS",
        investigationDoneAt: null,
      },
    });
  });

  return NextResponse.json({ ok: true });
}
