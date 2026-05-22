/**
 * ProcurementOrderService
 *
 * Snapshots the Sales Decision section (OrderItemAllocation rows) into a
 * ProcurementOrder + ProcurementOrderLine[] when an order is confirmed.
 *
 * Both STOCK and SUPPLIER allocation kinds are captured — Purchasing sees the
 * full sourcing picture for the order, not just the supplier portion.
 *
 * Pattern: Memento (GoF). The PO is an immutable snapshot of the allocations
 * at confirm time, decoupling Purchasing's execution checklist from Sales'
 * working tables.
 */

import type { Prisma, PrismaClient } from '@prisma/client';

type TxClient = Prisma.TransactionClient | PrismaClient;

export const ProcurementOrderService = {
  /**
   * Generate a ProcurementOrder for the given confirmed order.
   *
   * MUST be called from inside the order-confirm transaction so the snapshot
   * is atomic with the status flip.
   *
   * Returns the created ProcurementOrder, or null if there were no allocations
   * to snapshot (in which case no PO is created and the caller should NOT send
   * a notification).
   */
  async generateFromConfirmedOrder(orderId: string, tx: TxClient) {
    // Guard: orderId is @unique on ProcurementOrder so a duplicate create would
    // throw P2002 — the explicit check gives a clearer code path.
    const existing = await tx.procurementOrder.findUnique({
      where: { orderId },
      select: { id: true },
    });
    if (existing) return null;

    const allocations = await tx.orderItemAllocation.findMany({
      where: { orderItem: { orderId } },
      include: {
        orderItem: {
          select: { productCode: true, productName: true },
        },
        supplier: {
          select: { id: true, name: true },
        },
      },
    });

    if (allocations.length === 0) return null;

    const lines = allocations.map((a) => {
      const isSupplier = a.sourceKind === 'SUPPLIER';
      const totalPrice = a.unitPrice.mul(a.quantity);
      return {
        productCode: a.orderItem.productCode,
        productName: a.orderItem.productName,
        sourceKind: a.sourceKind,
        supplierId: isSupplier ? a.supplierId : null,
        supplierNameSnapshot: isSupplier
          ? (a.supplier?.name ?? 'Unknown supplier')
          : null,
        quantity: a.quantity,
        unitPrice: a.unitPrice,
        totalPrice,
      };
    });

    const po = await tx.procurementOrder.create({
      data: {
        orderId,
        lines: { create: lines },
      },
      select: { id: true, orderId: true },
    });

    return po;
  },
};
