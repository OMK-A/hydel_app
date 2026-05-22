// PATCH /api/orders/[orderId]/items/[itemId]/selling-price
// Sales sets the per-unit selling price for one order item — the price
// HYDEL charges the client. Distinct from unitPrice (Djawahir cost).
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

const SellingPriceSchema = z.object({
  sellingPrice: z.number().nonnegative().nullable(),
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

  const parsed = SellingPriceSchema.safeParse(body);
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
        },
      },
    },
  });

  if (!item || !item.order || item.order.deletedAt !== null) {
    return NextResponse.json({ error: "Item not found" }, { status: 404 });
  }
  if (item.orderId !== orderId) {
    return NextResponse.json(
      { error: "Item does not belong to this order" },
      { status: 400 }
    );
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

  try {
    await prisma.orderItem.update({
      where: { id: itemId },
      data: { sellingPrice: parsed.data.sellingPrice },
    });
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    console.error(
      `[PATCH /api/orders/${orderId}/items/${itemId}/selling-price]`,
      err
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
