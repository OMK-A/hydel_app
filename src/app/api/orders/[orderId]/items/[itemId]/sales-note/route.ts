// PATCH /api/orders/[orderId]/items/[itemId]/sales-note — per-item
// internal Sales note. Editable even on pushed items because
// Purchasing never sees this field.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

// TYPE-1 note (Sales-only). Push state is irrelevant — Purchasing never
// sees this field. Push-freezing applies only to TYPE-2 notes.
const SalesNoteSchema = z.object({
  salesInternalNote: z.string().max(2000).nullable(),
});

export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ orderId: string; itemId: string }> }
) {
  const user = await requireRole(["SALES", "ADMIN"]);
  const { orderId, itemId } = await ctx.params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = SalesNoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const item = await prisma.orderItem.findUnique({
    where: { id: itemId },
    select: {
      id: true,
      orderId: true,
      order: {
        select: {
          id: true,
          createdById: true,
          deletedAt: true,
          confirmationStatus: true,
          status: true,
        },
      },
    },
  });
  if (!item) {
    return NextResponse.json({ error: "Item not found" }, { status: 404 });
  }
  // Defense-in-depth: prevents a PATCH to /orders/<A>/items/<itemB-from-C>
  // from succeeding by mismatching the URL's order id with the item's owner.
  if (item.orderId !== orderId) {
    return NextResponse.json(
      { error: "Item does not belong to this order" },
      { status: 400 }
    );
  }
  if (!item.order || item.order.deletedAt !== null) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }
  if (user.role === "SALES" && item.order.createdById !== user.id) {
    return NextResponse.json(
      { error: "You can only edit your own orders" },
      { status: 403 }
    );
  }
  if (item.order.confirmationStatus !== "WORKING") {
    return NextResponse.json(
      {
        error: `Cannot edit a non-WORKING order (status: ${item.order.confirmationStatus})`,
      },
      { status: 400 }
    );
  }
  if (
    item.order.status === "PURCHASING_CONFIRMED" ||
    item.order.status === "PROPOSAL_SENT" ||
    item.order.status === "PROFORMA_ISSUED" ||
    item.order.status === "CLOSED"
  ) {
    return NextResponse.json(
      {
        error:
          "This order's investigation has been completed. Confirm or dismiss the order to proceed.",
      },
      { status: 400 }
    );
  }

  try {
    const updated = await prisma.orderItem.update({
      where: { id: itemId },
      data: { salesInternalNote: parsed.data.salesInternalNote },
      select: { salesInternalNote: true },
    });
    return NextResponse.json(
      { ok: true, salesInternalNote: updated.salesInternalNote },
      { status: 200 }
    );
  } catch (err) {
    console.error(
      `[PATCH /api/orders/${orderId}/items/${itemId}/sales-note] Unexpected error:`,
      err
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
