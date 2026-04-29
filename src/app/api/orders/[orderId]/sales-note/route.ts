// PATCH /api/orders/[orderId]/sales-note — internal Sales note on the
// order. One of three note types in the system; see CLAUDE.md
// "Note Types" table for the full matrix.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

// TYPE-1 note (Sales-only). Editable while the order is WORKING. Push state
// is irrelevant — Purchasing never sees this field, so push-freezing it
// would needlessly restrict Sales' private commentary.
const SalesNoteSchema = z.object({
  salesInternalNote: z.string().max(2000).nullable(),
});

export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ orderId: string }> }
) {
  const user = await requireRole(["SALES", "ADMIN"]);
  const { orderId } = await ctx.params;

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
    return NextResponse.json(
      { error: "You can only edit your own orders" },
      { status: 403 }
    );
  }
  if (order.confirmationStatus !== "WORKING") {
    return NextResponse.json(
      {
        error: `Cannot edit a non-WORKING order (status: ${order.confirmationStatus})`,
      },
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

  try {
    const updated = await prisma.clientOrder.update({
      where: { id: orderId },
      data: { salesInternalNote: parsed.data.salesInternalNote },
      select: { salesInternalNote: true },
    });
    return NextResponse.json(
      { ok: true, salesInternalNote: updated.salesInternalNote },
      { status: 200 }
    );
  } catch (err) {
    console.error(
      `[PATCH /api/orders/${orderId}/sales-note] Unexpected error:`,
      err
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
