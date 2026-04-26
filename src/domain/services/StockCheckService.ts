/**
 * StockCheckService
 *
 * GRASP Controller for the stock check system operation. Classifies
 * each item of a ClientOrder against the current StockSnapshot,
 * persists the classification, and — if any item is not fully
 * available — creates a PurchaseRequest and notifies the Purchasing
 * Department.
 *
 * This service is called from POST /api/orders (auto-check at order
 * creation) and from a future "Re-check stock" action on the order
 * detail page. It deliberately does NOT trigger the CSV sync itself
 * — that's StockSyncService's responsibility. Caller orchestrates:
 *   StockSyncService.syncFromDjawahir()  // refresh snapshot
 *   StockCheckService.checkOrder(id)     // classify against snapshot
 *
 * Larman / GRASP rationale:
 *   - Information Expert: owns classification because it has the data
 *     (order items + stock snapshot) needed to decide.
 *   - High Cohesion: one job — classify and react.
 *   - Low Coupling: depends on Prisma + NotificationService through
 *     named methods, not on HTTP, not on filesystem.
 */

import { prisma } from "@/lib/prisma";
import { NotificationService } from "./NotificationService";
import type { ItemStatus, OrderStatus } from "@prisma/client";

// ──────────────────────────────────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────────────────────────────────

export type CheckResult = {
  orderId: string;
  itemsClassified: number;
  itemsAvailable: number;
  itemsPartial: number;
  itemsMissing: number;
  purchaseRequestCreated: boolean;
  purchaseRequestId: string | null;
  newOrderStatus: OrderStatus;
};

// Pure classification helper. Extracted so the rule is unit-testable
// in isolation without a database — Larman's "high cohesion" applied
// at function granularity, not just at service granularity.
function classifyItem(
  quantityRequested: number,
  quantityInStock: number | null
): { status: ItemStatus; quantityAvailable: number } {
  if (quantityInStock === null || quantityInStock === 0) {
    return { status: "MISSING", quantityAvailable: 0 };
  }
  if (quantityInStock < quantityRequested) {
    return { status: "PARTIAL", quantityAvailable: quantityInStock };
  }
  return { status: "AVAILABLE", quantityAvailable: quantityInStock };
}

// ──────────────────────────────────────────────────────────────────────────
// Service
// ──────────────────────────────────────────────────────────────────────────

export const StockCheckService = {
  /**
   * Run a stock check against the current StockSnapshot for one order.
   * Idempotent: safe to call multiple times — re-running on an already
   * classified order will re-classify (e.g., after a Djawahir CSV
   * update) and update the existing PurchaseRequest if one exists.
   */
  async checkOrder(
    orderId: string,
    triggeredByUserId: string
  ): Promise<CheckResult> {
    // ── 1. Fetch the order with its items ─────────────────────────────
    const order = await prisma.clientOrder.findUnique({
      where: { id: orderId },
      include: { items: true },
    });

    if (!order) {
      throw new Error(`Order not found: ${orderId}`);
    }
    if (order.deletedAt !== null) {
      throw new Error(`Cannot check stock for a soft-deleted order: ${orderId}`);
    }

    // ── 2. Look up snapshots for all referenced product codes in ONE query ─
    // Collecting the codes first and using `IN` is O(1) DB round-trips
    // regardless of item count — much better than findUnique per item.
    const productCodes = order.items.map((i) => i.productCode);
    const snapshots = await prisma.stockSnapshot.findMany({
      where: { productCode: { in: productCodes } },
    });
    const snapshotByCode = new Map(
      snapshots.map((s) => [s.productCode, s])
    );

    // ── 3. Classify each item and collect the updates ─────────────────
    const classifications = order.items.map((item) => {
      const snapshot = snapshotByCode.get(item.productCode) ?? null;
      const { status, quantityAvailable } = classifyItem(
        item.quantityRequested,
        snapshot?.quantityInStock ?? null
      );
      return { itemId: item.id, status, quantityAvailable };
    });

    const itemsAvailable = classifications.filter((c) => c.status === "AVAILABLE").length;
    const itemsPartial = classifications.filter((c) => c.status === "PARTIAL").length;
    const itemsMissing = classifications.filter((c) => c.status === "MISSING").length;
    const allAvailable = itemsPartial === 0 && itemsMissing === 0;
    const newOrderStatus: OrderStatus = allAvailable
      ? "STOCK_CHECKED"
      : "AWAITING_PURCHASING";

    // ── 4. Persist everything in one transaction ──────────────────────
    // Atomic: either every item update + status change + audit log lands,
    // or none does. Prevents the order from ending up in an inconsistent
    // half-classified state if the DB connection drops mid-operation.
    const { purchaseRequest } = await prisma.$transaction(async (tx) => {
      // 4a. Update each OrderItem with its classification
      await Promise.all(
        classifications.map((c) =>
          tx.orderItem.update({
            where: { id: c.itemId },
            data: {
              status: c.status,
              quantityAvailable: c.quantityAvailable,
            },
          })
        )
      );

      // 4b. Update the order's status
      await tx.clientOrder.update({
        where: { id: orderId },
        data: { status: newOrderStatus },
      });

      // 4c. Audit log: record this stock check in StockCheckSession
      await tx.stockCheckSession.create({
        data: {
          csvFileName: process.env.DJAWAHIR_CSV_PATH ?? "(unknown)",
          uploadedById: triggeredByUserId,
          orderId,
          rowsProcessed: order.items.length,
        },
      });

      // 4d. If anything is unavailable, ensure a PurchaseRequest exists
      let pr = null;
      if (!allAvailable) {
        // Use upsert-by-find to handle re-runs: if a PR already exists
        // for this order, replace its items rather than create a duplicate.
        // Realistic scenario: Sales re-runs stock check after Djawahir
        // updates the CSV; we don't want two PRs for the same order.
        const existingPR = await tx.purchaseRequest.findFirst({
          where: { orderId, status: { in: ["PENDING", "IN_PROGRESS"] } },
        });

        if (existingPR) {
          // Wipe and replace the items list
          await tx.purchaseRequestItem.deleteMany({
            where: { purchaseRequestId: existingPR.id },
          });
          pr = existingPR;
        } else {
          pr = await tx.purchaseRequest.create({
            data: {
              orderId,
              requestedById: triggeredByUserId,
              status: "PENDING",
            },
          });
        }

        // Add an item per non-AVAILABLE OrderItem
        const unavailableItems = order.items.filter((item) => {
          const c = classifications.find((cl) => cl.itemId === item.id)!;
          return c.status !== "AVAILABLE";
        });

        await tx.purchaseRequestItem.createMany({
          data: unavailableItems.map((item) => {
            const c = classifications.find((cl) => cl.itemId === item.id)!;
            return {
              purchaseRequestId: pr!.id,
              productCode: item.productCode,
              productName: item.productName,
              // For PARTIAL items, only the shortfall needs to be procured.
              quantityNeeded: item.quantityRequested - c.quantityAvailable,
            };
          }),
        });
      }

      return { purchaseRequest: pr };
    });

    // ── 5. Notify Purchasing if work was created for them ─────────────
    // Outside the transaction on purpose: notification failure must NOT
    // roll back the classification. Worst case: items are classified
    // correctly but Purchasing didn't get a notification — recoverable.
    if (purchaseRequest) {
      await NotificationService.notifyRole("PURCHASING_TEAM", {
        type: "MISSING_ITEMS",
        message: `Order ${orderId.slice(0, 8)} has ${
          itemsMissing + itemsPartial
        } item(s) needing procurement.`,
        linkUrl: `/dashboard/purchase-requests/${purchaseRequest.id}`,
      });
    }

    return {
      orderId,
      itemsClassified: classifications.length,
      itemsAvailable,
      itemsPartial,
      itemsMissing,
      purchaseRequestCreated: purchaseRequest !== null,
      purchaseRequestId: purchaseRequest?.id ?? null,
      newOrderStatus,
    };
  },
};