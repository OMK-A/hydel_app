// POST /api/orders/[orderId]/push-to-purchasing — manual push trigger.
// Thin Controller: zod-validates, enforces SALES-owns-this-order, then
// delegates to PurchaseRequestService. Freezing rules live in the
// service so this file stays a transport-layer concern.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { PurchaseRequestService } from "@/domain/services/PurchaseRequestService";

// Thin controller: validates the request, enforces creator ownership for
// SALES, and hands off to PurchaseRequestService. All freezing, PR-upsert,
// and notification logic lives in the service.
const PushSchema = z
  .object({
    itemIds: z.array(z.string().min(1)).min(1),
    perItemNotes: z.record(z.string(), z.string()).optional(),
    perOrderNote: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.perItemNotes) return;
    const ids = new Set(data.itemIds);
    for (const key of Object.keys(data.perItemNotes)) {
      if (!ids.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["perItemNotes", key],
          message: `Note key '${key}' is not in itemIds`,
        });
      }
    }
  });

// Service throws plain Errors with these prefixes for expected validation
// failures. Anything else is treated as an unexpected 500.
const KNOWN_VALIDATION_PREFIXES = [
  "No items selected",
  "Order not found",
  "Cannot push items",
  "Item ",
  "Cannot push AVAILABLE",
];

export async function POST(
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

  const parsed = PushSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  // Creator-restriction: SALES can only push their own orders. ADMIN bypasses.
  const order = await prisma.clientOrder.findUnique({
    where: { id: orderId },
    select: { createdById: true, status: true },
  });
  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }
  if (user.role === "SALES" && order.createdById !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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
    const result = await PurchaseRequestService.pushItemsToPurchasing({
      orderId,
      itemIds: parsed.data.itemIds,
      perItemNotes: parsed.data.perItemNotes ?? {},
      perOrderNote: parsed.data.perOrderNote,
      triggeredByUserId: user.id,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    const isKnownValidation = KNOWN_VALIDATION_PREFIXES.some((p) =>
      message.startsWith(p)
    );
    if (isKnownValidation) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    console.error(
      `[POST /api/orders/${orderId}/push-to-purchasing] Unexpected error:`,
      err
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
