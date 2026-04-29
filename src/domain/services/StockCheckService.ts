/**
 * StockCheckService
 *
 * GRASP Controller for the stock check system operation. Classifies
 * each item of a ClientOrder against the current StockSnapshot,
 * persists the classification, and captures previousStatus for
 * change-detection on subsequent re-checks. Does NOT create
 * PurchaseRequests; does NOT send notifications. Pushing items to
 * Purchasing is a manual Sales action handled by PurchaseRequestService.
 *
 * This service is called from POST /api/orders (auto-check at order
 * creation) and from the "Re-check stock" action on the order detail
 * page. It deliberately does NOT trigger the CSV sync itself — that's
 * StockSyncService's responsibility. Caller orchestrates:
 *   StockSyncService.syncFromDjawahir()  // refresh snapshot
 *   StockCheckService.checkOrder(id)     // classify against snapshot
 *
 * Larman / GRASP rationale:
 *   - Information Expert: owns classification because it has the data
 *     (order items + stock snapshot) needed to decide.
 *   - High Cohesion: one job — classify items.
 *   - Low Coupling: depends only on Prisma — no HTTP, no filesystem,
 *     no notifications.
 */

import { prisma } from "@/lib/prisma";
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
  newOrderStatus: OrderStatus;
};

// Pure classification helper. Extracted so the rule is unit-testable
// in isolation without a database — Larman's "high cohesion" applied
// at function granularity, not just at service granularity.
//
// Spec mapping (CLAUDE.md):
//   no snapshot row at all (null/undefined) → UNKNOWN
//   snapshot exists, qty === 0              → MISSING
//   snapshot exists, 0 < qty < requested    → PARTIAL
//   snapshot exists, qty >= requested       → AVAILABLE
//
// DEFENSE: the original implementation collapsed null and 0 into the
// same MISSING branch. Day-5 fix split them so the spec's UNKNOWN ≠
// MISSING distinction holds. Re-running with a productCode that's NOT
// in the CSV must yield UNKNOWN, not a misleading MISSING.
//
// quantityAvailable is non-nullable in the schema (Int @default(0)),
// so UNKNOWN reports 0 here. The status enum is the source of truth
// for "does this product exist in Djawahir's catalog?".
function classifyItem(
  quantityRequested: number,
  quantityInStock: number | null | undefined
): { status: ItemStatus; quantityAvailable: number } {
  if (quantityInStock === null || quantityInStock === undefined) {
    return { status: "UNKNOWN", quantityAvailable: 0 };
  }
  if (quantityInStock === 0) {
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
   * update) and refresh each item's previousStatus + unitPrice.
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

    // ── 1b. Filter to un-pushed items only ────────────────────────────
    // DEFENSE: items already pushed to Purchasing are frozen at
    // push-time classification — Purchasing has read those values and
    // made decisions against them. Re-classifying would silently
    // rewrite a record someone else is actively using.
    // (On a fresh order no items are pushed yet, so this filter is a
    // no-op for the auto-check at order creation.)
    const itemsToClassify = order.items.filter(
      (item) => item.pushedToPurchasingAt === null
    );

    // ── 2. Look up snapshots for all referenced product codes in ONE query ─
    // Collecting the codes first and using `IN` is O(1) DB round-trips
    // regardless of item count — much better than findUnique per item.
    const productCodes = itemsToClassify.map((i) => i.productCode);
    const snapshots = await prisma.stockSnapshot.findMany({
      where: { productCode: { in: productCodes } },
    });
    const snapshotByCode = new Map(
      snapshots.map((s) => [s.productCode, s])
    );

    // ── 3. Classify each item and collect the updates ─────────────────
    // Capture each item's existing status as `previousStatus` so the UI
    // can flag changes after a re-check (e.g., MISSING → AVAILABLE).
    // Capture unitPrice from the snapshot when present; otherwise keep
    // whatever was already on the item.
    const classifications = itemsToClassify.map((item) => {
      // Pass undefined when no snapshot row exists — classifyItem
      // distinguishes "no row" (UNKNOWN) from "row with qty 0" (MISSING).
      // DO NOT collapse with `?? 0`; that's the bug we just fixed.
      const snapshot = snapshotByCode.get(item.productCode);
      const { status, quantityAvailable } = classifyItem(
        item.quantityRequested,
        snapshot?.quantityInStock
      );
      // UNKNOWN means the productCode isn't in Djawahir's catalog, so
      // there's no authoritative price either — clear it so a stale
      // unitPrice from a prior classification doesn't linger.
      const unitPrice =
        status === "UNKNOWN"
          ? null
          : (snapshot?.unitPrice ?? item.unitPrice ?? null);
      return {
        itemId: item.id,
        status,
        previousStatus: item.status,
        quantityAvailable,
        unitPrice,
      };
    });

    const itemsAvailable = classifications.filter((c) => c.status === "AVAILABLE").length;
    const itemsPartial = classifications.filter((c) => c.status === "PARTIAL").length;
    const itemsMissing = classifications.filter((c) => c.status === "MISSING").length;
    // Classification always lands in STOCK_CHECKED. Transition to
    // AWAITING_PURCHASING happens later, only when Sales pushes items
    // (PurchaseRequestService.pushItemsToPurchasing) — not here.
    const newOrderStatus: OrderStatus = "STOCK_CHECKED";

    // ── 4. Persist everything in one transaction ──────────────────────
    // Atomic: either every item update + status change + audit log lands,
    // or none does. Prevents the order from ending up in an inconsistent
    // half-classified state if the DB connection drops mid-operation.
    await prisma.$transaction(async (tx) => {
      // 4a. Update each OrderItem with its classification, capturing
      //     previousStatus and the snapshot's unitPrice when available.
      await Promise.all(
        classifications.map((c) =>
          tx.orderItem.update({
            where: { id: c.itemId },
            data: {
              status: c.status,
              previousStatus: c.previousStatus,
              quantityAvailable: c.quantityAvailable,
              unitPrice: c.unitPrice,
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
          rowsProcessed: classifications.length,
        },
      });
    });

    return {
      orderId,
      itemsClassified: classifications.length,
      itemsAvailable,
      itemsPartial,
      itemsMissing,
      newOrderStatus,
    };
  },
};