/**
 * PurchaseRequestService — implements spec feature 2 (push to Purchasing).
 *
 * DEFENSE: notice the split from StockCheckService. Classification is
 * automatic at order create; the push is a manual Sales action with
 * its own service. This split came from a use-case diagram correction
 * — the original draft treated "inform purchasing" as a side effect
 * of stock-check, but Sales must still review classifications before
 * notifying anyone.
 *
 * Handles Sales' explicit "push items to Purchasing" action: persists the
 * push, freezes the relevant notes/timestamps, and fans out one
 * MISSING_ITEMS notification to the Purchasing team.
 *
 * Intentionally separate from StockCheckService. StockCheckService
 * classifies items only; it never creates a PurchaseRequest. This split
 * reflects a use case diagram correction:
 * InformPurchasingDepartmentAboutMissingProducts is a Sales-driven action,
 * not a side-effect of CheckProductAvailability.
 *
 * Larman / GRASP rationale:
 *   - Information Expert: owns the freeze + PR-upsert logic because it
 *     has both the order's items and the PR's lifecycle data.
 *   - High Cohesion: one job — persist a push decision atomically.
 *   - Low Coupling: depends on Prisma + NotificationService through
 *     named methods only; no HTTP, no filesystem, no React.
 *
 * Note on the one-shot per-order salesToPurchasingNote: it captures
 * what Sales told Purchasing at the START of the investigation. Later
 * batched pushes do NOT rewrite it, because Purchasing has already read
 * it and decisions on the floor would have been made against that text.
 * Per-item notes ARE per-push because they describe the items being
 * pushed in that batch.
 */

import { prisma } from "@/lib/prisma";
import { NotificationService } from "./NotificationService";

export type PushPayload = {
  orderId: string;
  itemIds: string[];
  perItemNotes: Record<string, string>;
  perOrderNote?: string;
  triggeredByUserId: string;
};

export type PushResult = {
  purchaseRequestId: string;
  itemsAdded: number;
  isFirstPush: boolean;
  notificationsSent: number;
};

export const PurchaseRequestService = {
  async pushItemsToPurchasing(payload: PushPayload): Promise<PushResult> {
    // ── 1. Validate ────────────────────────────────────────────────────
    if (payload.itemIds.length === 0) {
      throw new Error("No items selected to push");
    }

    const order = await prisma.clientOrder.findUnique({
      where: { id: payload.orderId },
      include: { items: true, createdBy: true },
    });

    if (!order) {
      throw new Error(`Order not found: ${payload.orderId}`);
    }
    if (order.deletedAt !== null) {
      throw new Error("Cannot push items from a soft-deleted order");
    }
    if (order.confirmationStatus !== "WORKING") {
      throw new Error(
        `Cannot push items from a non-WORKING order (status: ${order.confirmationStatus})`
      );
    }

    const itemsById = new Map(order.items.map((i) => [i.id, i]));
    for (const itemId of payload.itemIds) {
      const item = itemsById.get(itemId);
      if (!item) {
        throw new Error(
          `Item ${itemId} does not belong to order ${payload.orderId}`
        );
      }
      if (item.pushedToPurchasingAt !== null) {
        throw new Error(
          `Item ${itemId} already pushed at ${item.pushedToPurchasingAt.toISOString()}`
        );
      }
      if (item.status === "AVAILABLE") {
        throw new Error(
          `Cannot push AVAILABLE item ${itemId}; only PARTIAL, MISSING, or UNKNOWN items need procurement`
        );
      }
    }

    // ── 2-5. Persist atomically ───────────────────────────────────────
    // Wrapping push in a transaction keeps the PR, order status, item
    // freeze, and PR-item rows mutually consistent — no half-pushed state.
    const { purchaseRequestId, isFirstPush } = await prisma.$transaction(
      async (tx) => {
        // 2. Find-or-create the open PurchaseRequest for this order.
        const existingPR = await tx.purchaseRequest.findFirst({
          where: {
            orderId: payload.orderId,
            status: { in: ["PENDING", "IN_PROGRESS"] },
          },
        });
        const isFirstPush = existingPR === null;
        const pr =
          existingPR ??
          (await tx.purchaseRequest.create({
            data: {
              orderId: payload.orderId,
              requestedById: payload.triggeredByUserId,
              status: "PENDING",
            },
          }));

        // 3. Freeze per-order data on the FIRST push only.
        if (isFirstPush) {
          await tx.clientOrder.update({
            where: { id: payload.orderId },
            data: {
              salesToPurchasingNote: payload.perOrderNote ?? null,
              pushFrozenAt: new Date(),
              status: "AWAITING_PURCHASING",
            },
          });
        } else if (order.status !== "AWAITING_PURCHASING") {
          // Subsequent push: only nudge the workflow status if it
          // somehow drifted (e.g., an admin walked it back). Never
          // touch the frozen note or pushFrozenAt.
          await tx.clientOrder.update({
            where: { id: payload.orderId },
            data: { status: "AWAITING_PURCHASING" },
          });
        }

        // 4. Freeze per-item data and create the matching PR items.
        await Promise.all(
          payload.itemIds.map(async (itemId) => {
            const orderItem = itemsById.get(itemId)!;
            await tx.orderItem.update({
              where: { id: itemId },
              data: {
                pushedToPurchasingAt: new Date(),
                salesToPurchasingNote: payload.perItemNotes[itemId] ?? null,
              },
            });
            await tx.purchaseRequestItem.create({
              data: {
                purchaseRequestId: pr.id,
                productCode: orderItem.productCode,
                productName: orderItem.productName,
                // PARTIAL items only need the shortfall procured.
                quantityNeeded:
                  orderItem.quantityRequested - orderItem.quantityAvailable,
              },
            });
          })
        );

        return { purchaseRequestId: pr.id, isFirstPush };
      }
    );

    // ── 6. Notify (outside the transaction) ───────────────────────────
    // Bulkhead pattern: notification failure must NOT roll back the push.
    // Worst case: items are correctly pushed but Purchasing didn't get
    // a notification — they'll see the new PR on their next page load.
    let notificationsSent = 0;
    try {
      const notifications = await NotificationService.notifyRole(
        "PURCHASING_TEAM",
        {
          type: "MISSING_ITEMS",
          message: `Order ${payload.orderId.slice(
            0,
            8
          )} has ${payload.itemIds.length} new item(s) needing procurement.`,
          linkUrl: `/dashboard/market-investigation/${purchaseRequestId}`,
        }
      );
      notificationsSent = notifications.length;
    } catch (err) {
      console.error(
        `[PurchaseRequestService] Notification failed for order ${payload.orderId} after push committed.`,
        err
      );
    }

    return {
      purchaseRequestId,
      itemsAdded: payload.itemIds.length,
      isFirstPush,
      notificationsSent,
    };
  },
};
