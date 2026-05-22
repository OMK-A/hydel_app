// PUT /api/orders/[orderId]/items/[itemId]/allocations
// Sales saves the sourcing decision for one order item.
// Atomically replaces all existing allocations for the item.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { replaceAllocationsForItem } from "@/domain/services/OrderAllocationService";

const AllocationSchema = z.object({
  allocations: z.array(
    z.object({
      sourceKind: z.enum(["STOCK", "SUPPLIER"]),
      supplierId: z.string().nullable(),
      quantity: z.number().int().positive(),
      unitPrice: z.number().nonnegative(),
    })
  ),
});

export async function PUT(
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

  const parsed = AllocationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  // Load item with its parent order for authorization + lock checks.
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
        error: `Cannot allocate on a non-WORKING order (status: ${item.order.confirmationStatus})`,
      },
      { status: 400 }
    );
  }

  try {
    await replaceAllocationsForItem(itemId, parsed.data.allocations);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal server error";
    const isValidation =
      message.includes("must have") ||
      message.includes("must be") ||
      message.includes("Quantity") ||
      message.includes("Unit price");
    if (isValidation) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    console.error(`[PUT /api/orders/${orderId}/items/${itemId}/allocations]`, err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
