/**
 * OrderAllocationService — F5.5 Sales-side allocation.
 *
 * Manages OrderItemAllocation rows: which quantities Sales has decided
 * to source from stock vs specific Purchasing-identified suppliers, and
 * at what per-unit price. The weighted-average of those rows becomes the
 * Layer-0 price in OrderPricingService, overriding the 3-layer fallback.
 *
 * GRASP: Information Expert — owns the replace-all-in-one-transaction
 * pattern and the weighted-average formula because it is the only service
 * that writes to OrderItemAllocation.
 */

import { prisma } from "@/lib/prisma";

export type AllocationInput = {
  sourceKind: "STOCK" | "SUPPLIER";
  supplierId: string | null;
  quantity: number;
  unitPrice: number;
};

/**
 * Load all allocations for every item in an order, hydrated with
 * supplier name. Returns a Map keyed by orderItemId.
 */
export async function getAllocationsForOrder(orderId: string) {
  const rows = await prisma.orderItemAllocation.findMany({
    where: { orderItem: { orderId } },
    include: { supplier: { select: { id: true, name: true } } },
    orderBy: { createdAt: "asc" },
  });

  const map = new Map<string, typeof rows>();
  for (const row of rows) {
    const bucket = map.get(row.orderItemId) ?? [];
    bucket.push(row);
    map.set(row.orderItemId, bucket);
  }
  return map;
}

/**
 * Atomically replace every allocation for one item.
 * deleteMany + createMany in a single transaction — same pattern used
 * by the Supplier V2 array fields.
 */
export async function replaceAllocationsForItem(
  orderItemId: string,
  inputs: AllocationInput[]
): Promise<void> {
  for (const a of inputs) {
    if (a.sourceKind === "STOCK" && a.supplierId !== null) {
      throw new Error("STOCK allocation must have supplierId = null");
    }
    if (a.sourceKind === "SUPPLIER" && !a.supplierId) {
      throw new Error("SUPPLIER allocation must have a non-null supplierId");
    }
    if (a.quantity <= 0) {
      throw new Error(`Quantity must be > 0 (got ${a.quantity})`);
    }
    if (a.unitPrice < 0) {
      throw new Error(`Unit price must be >= 0 (got ${a.unitPrice})`);
    }
  }

  await prisma.$transaction([
    prisma.orderItemAllocation.deleteMany({ where: { orderItemId } }),
    ...(inputs.length > 0
      ? [
          prisma.orderItemAllocation.createMany({
            data: inputs.map((a) => ({
              orderItemId,
              sourceKind: a.sourceKind,
              supplierId: a.supplierId,
              quantity: a.quantity,
              unitPrice: a.unitPrice,
            })),
          }),
        ]
      : []),
  ]);
}

/**
 * Pure weighted-average calculation. No DB access.
 * Returns null for perUnit when totalQty is 0 (nothing allocated).
 */
export function computeWeightedUnitPrice(
  allocations: { quantity: number; unitPrice: number }[]
): { totalQty: number; totalPrice: number; perUnit: number | null } {
  const totalQty = allocations.reduce((s, a) => s + a.quantity, 0);
  const totalPrice = allocations.reduce(
    (s, a) => s + a.quantity * a.unitPrice,
    0
  );
  const perUnit =
    totalQty > 0 ? Math.round((totalPrice / totalQty) * 100) / 100 : null;
  return { totalQty, totalPrice, perUnit };
}
