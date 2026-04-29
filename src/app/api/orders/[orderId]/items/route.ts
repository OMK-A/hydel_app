// PATCH /api/orders/[orderId]/items — Sales edits the order body.
// Receives the FULL desired state of un-pushed items; pushed items are
// kept on the side and never appear in the payload.
//
// STUDY-LATER: this endpoint inlines its own classification rather
// than calling StockCheckService.checkOrder. Reason: checkOrder
// iterates ALL items and would overwrite the frozen pushed-item
// classifications. A safer refactor is to add a `where` filter to
// checkOrder and replace this duplicate. CLAUDE.md flags this.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import type { ItemStatus } from "@prisma/client";

// PATCH receives the FULL desired state of un-pushed items. Pushed items
// are never in the payload — they stay frozen. Items absent from the
// payload that exist in the DB (and are un-pushed) are interpreted as
// deletions.
const PatchItemsSchema = z.object({
  items: z.array(
    z.object({
      id: z.string().optional(),
      productCode: z.string().min(1),
      productName: z.string().min(1),
      quantityRequested: z.number().int().positive(),
      salesInternalNote: z.string().nullable().optional(),
    })
  ),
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

  const parsed = PatchItemsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const order = await prisma.clientOrder.findUnique({
    where: { id: orderId },
    include: { items: true },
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

  const pushedItems = order.items.filter(
    (i) => i.pushedToPurchasingAt !== null
  );
  const unpushedItems = order.items.filter(
    (i) => i.pushedToPurchasingAt === null
  );
  const unpushedById = new Map(unpushedItems.map((i) => [i.id, i]));
  const pushedIdSet = new Set(pushedItems.map((i) => i.id));

  // Validate every payload id refers to an existing un-pushed item.
  const payloadIdSet = new Set<string>();
  for (const item of parsed.data.items) {
    if (!item.id) continue;
    if (pushedIdSet.has(item.id)) {
      return NextResponse.json(
        { error: `Cannot edit pushed item: ${item.id}` },
        { status: 400 }
      );
    }
    if (!unpushedById.has(item.id)) {
      return NextResponse.json(
        { error: `Item ${item.id} does not belong to this order` },
        { status: 400 }
      );
    }
    payloadIdSet.add(item.id);
  }

  // Total emptiness check: pushed + payload final state must be > 0.
  if (pushedItems.length + parsed.data.items.length === 0) {
    return NextResponse.json(
      { error: "Order must have at least one item." },
      { status: 400 }
    );
  }

  const itemsToUpdate = parsed.data.items.filter(
    (i): i is typeof i & { id: string } => Boolean(i.id)
  );
  const itemsToCreate = parsed.data.items.filter((i) => !i.id);
  const itemsToDelete = unpushedItems.filter((i) => !payloadIdSet.has(i.id));

  // Apply the diff atomically.
  await prisma.$transaction(async (tx) => {
    if (itemsToDelete.length > 0) {
      await tx.orderItem.deleteMany({
        where: { id: { in: itemsToDelete.map((i) => i.id) } },
      });
    }
    for (const item of itemsToUpdate) {
      await tx.orderItem.update({
        where: { id: item.id },
        data: {
          productCode: item.productCode,
          productName: item.productName,
          quantityRequested: item.quantityRequested,
          salesInternalNote: item.salesInternalNote ?? null,
        },
      });
    }
    for (const item of itemsToCreate) {
      await tx.orderItem.create({
        data: {
          orderId,
          productCode: item.productCode,
          productName: item.productName,
          quantityRequested: item.quantityRequested,
          salesInternalNote: item.salesInternalNote ?? null,
        },
      });
    }
  });

  // Inline re-classification of UN-PUSHED items only.
  // Duplicates classifyItem from StockCheckService deliberately:
  // checkOrder iterates all items and would overwrite frozen pushed-item
  // classifications. Modifying that service requires the student.
  const refreshed = await prisma.orderItem.findMany({
    where: { orderId, pushedToPurchasingAt: null },
  });
  const codes = refreshed.map((i) => i.productCode);
  const snapshots = await prisma.stockSnapshot.findMany({
    where: { productCode: { in: codes } },
  });
  const snapshotByCode = new Map(snapshots.map((s) => [s.productCode, s]));

  await prisma.$transaction(async (tx) => {
    for (const item of refreshed) {
      const snapshot = snapshotByCode.get(item.productCode);
      let status: ItemStatus;
      let quantityAvailable: number;
      if (snapshot === undefined) {
        // No snapshot row at all → product not in Djawahir's catalog.
        status = "UNKNOWN";
        quantityAvailable = 0;
      } else if (snapshot.quantityInStock === 0) {
        status = "MISSING";
        quantityAvailable = 0;
      } else if (snapshot.quantityInStock < item.quantityRequested) {
        status = "PARTIAL";
        quantityAvailable = snapshot.quantityInStock;
      } else {
        status = "AVAILABLE";
        quantityAvailable = snapshot.quantityInStock;
      }
      // UNKNOWN means we have no authoritative price; clear any stale
      // unitPrice from a previous classification so the data layer
      // matches the status enum.
      const unitPrice =
        status === "UNKNOWN"
          ? null
          : (snapshot?.unitPrice ?? item.unitPrice ?? null);
      await tx.orderItem.update({
        where: { id: item.id },
        data: {
          status,
          previousStatus: item.status,
          quantityAvailable,
          unitPrice,
        },
      });
    }
  });

  return NextResponse.json({ id: orderId, itemsCount: refreshed.length + pushedItems.length }, { status: 200 });
}
