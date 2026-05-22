/**
 * OrderPricingService — used by the commercial-document generator
 * (Bon d'Achat / Pro-forma) to pre-fill line prices.
 *
 * DEFENSE: the three-layer fallback is the cleanest expression of
 * "three universes of product data" from CLAUDE.md. Memorize this
 * sequence — it's the easiest defense question to nail.
 *
 * OrderPricingService — resolve "best available" unit price per OrderItem.
 *
 * Three-layer fallback that mirrors the three universes of product data:
 *
 *   1. Djawahir stock items: OrderItem.unitPrice was populated by
 *      StockCheckService from StockSnapshot. If non-null, use it as-is.
 *   2. Procurement-sourced items: Sales pushed the item to Purchasing,
 *      Purchasing investigated, multiple supplier offers came back. We
 *      use a quantity-weighted average of confirmedPrice across all
 *      PurchaseRequestItemSupplier rows for this item's productCode.
 *   3. Genuinely unsourced items: nothing on either side → null.
 *      The PDF renders "—" and adds a footnote prompting Sales to
 *      complete the line manually before sending.
 *
 * GRASP rationale:
 *   - Information Expert: owns the resolution rule because it has the
 *     two data sources (OrderItem.unitPrice and PR supplier offers).
 *   - High Cohesion: one job — pick a unit price.
 *   - Low Coupling: depends on Prisma only. No HTTP, no React.
 */

import { prisma } from "@/lib/prisma";
import { computeWeightedUnitPrice } from "./OrderAllocationService";

const ROUND = (n: number) => Math.round(n * 100) / 100;

/**
 * Resolve a single OrderItem's unit price. Returns null if neither
 * Djawahir nor Purchasing has produced a usable number.
 */
export async function resolveUnitPriceForOrderItem(
  orderItemId: string
): Promise<number | null> {
  const item = await prisma.orderItem.findUnique({
    where: { id: orderItemId },
    select: { id: true, productCode: true, unitPrice: true, orderId: true },
  });
  if (!item) return null;

  if (item.unitPrice !== null) return Number(item.unitPrice);

  // Layer 2: weighted average across all supplier offers tied to this
  // productCode through any PR for this order.
  const offers = await prisma.purchaseRequestItemSupplier.findMany({
    where: {
      purchaseRequestItem: {
        productCode: item.productCode,
        purchaseRequest: { orderId: item.orderId },
      },
    },
    select: { confirmedPrice: true, confirmedQuantity: true },
  });

  if (offers.length === 0) return null;

  let weightedSum = 0;
  let qtySum = 0;
  for (const o of offers) {
    const price = Number(o.confirmedPrice);
    const qty = o.confirmedQuantity;
    weightedSum += price * qty;
    qtySum += qty;
  }
  if (qtySum <= 0) return null;
  return ROUND(weightedSum / qtySum);
}

/**
 * Bulk variant. Returns a Map keyed by OrderItem.id with the resolved
 * unit price (or null) for each item in the order. Single round-trip
 * to the database — preferred over calling the per-item version in a
 * loop when rendering an entire order.
 */
export async function resolveUnitPricesForOrder(
  orderId: string
): Promise<Map<string, number | null>> {
  const order = await prisma.clientOrder.findUnique({
    where: { id: orderId },
    select: {
      items: {
        select: { id: true, productCode: true, unitPrice: true },
      },
      purchaseRequests: {
        select: {
          items: {
            select: {
              productCode: true,
              suppliers: {
                select: { confirmedPrice: true, confirmedQuantity: true },
              },
            },
          },
        },
      },
    },
  });

  const out = new Map<string, number | null>();
  if (!order) return out;

  // Group all supplier offers by productCode so each OrderItem can be
  // matched in O(1).
  const offersByCode = new Map<
    string,
    { price: number; qty: number }[]
  >();
  for (const pr of order.purchaseRequests) {
    for (const prItem of pr.items) {
      const bucket = offersByCode.get(prItem.productCode) ?? [];
      for (const s of prItem.suppliers) {
        bucket.push({
          price: Number(s.confirmedPrice),
          qty: s.confirmedQuantity,
        });
      }
      if (bucket.length > 0) offersByCode.set(prItem.productCode, bucket);
    }
  }

  for (const it of order.items) {
    if (it.unitPrice !== null) {
      out.set(it.id, Number(it.unitPrice));
      continue;
    }
    const offers = offersByCode.get(it.productCode);
    if (!offers || offers.length === 0) {
      out.set(it.id, null);
      continue;
    }
    let weightedSum = 0;
    let qtySum = 0;
    for (const o of offers) {
      weightedSum += o.price * o.qty;
      qtySum += o.qty;
    }
    out.set(it.id, qtySum > 0 ? ROUND(weightedSum / qtySum) : null);
  }

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// F5.5 allocation-aware variants (Layer 0 added; existing logic untouched).
//
// Layer 0 (new): if OrderItemAllocation rows exist with totalQty > 0, return
//   the quantity-weighted average of those Sales-decided prices.
// Layer 1-3: delegate to the existing resolvers above.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Single-item variant with allocation Layer-0 check.
 */
export async function resolveUnitPriceWithAllocations(
  orderItemId: string
): Promise<number | null> {
  const allocations = await prisma.orderItemAllocation.findMany({
    where: { orderItemId },
    select: { quantity: true, unitPrice: true },
  });

  if (allocations.length > 0) {
    let totalQty = 0;
    let totalPrice = 0;
    for (const a of allocations) {
      totalQty += a.quantity;
      totalPrice += a.quantity * Number(a.unitPrice);
    }
    if (totalQty > 0) return ROUND(totalPrice / totalQty);
  }

  return resolveUnitPriceForOrderItem(orderItemId);
}

/**
 * Bulk variant with allocation Layer-0 check. Preferred over calling the
 * per-item variant in a loop. Single round-trip to the database.
 */
export async function resolveUnitPricesForOrderWithAllocations(
  orderId: string
): Promise<Map<string, number | null>> {
  const order = await prisma.clientOrder.findUnique({
    where: { id: orderId },
    select: {
      items: {
        select: {
          id: true,
          productCode: true,
          unitPrice: true,
          allocations: {
            select: { quantity: true, unitPrice: true },
          },
        },
      },
      purchaseRequests: {
        select: {
          items: {
            select: {
              productCode: true,
              suppliers: {
                select: { confirmedPrice: true, confirmedQuantity: true },
              },
            },
          },
        },
      },
    },
  });

  const out = new Map<string, number | null>();
  if (!order) return out;

  // Build supplier offer map — same as resolveUnitPricesForOrder.
  const offersByCode = new Map<string, { price: number; qty: number }[]>();
  for (const pr of order.purchaseRequests) {
    for (const prItem of pr.items) {
      const bucket = offersByCode.get(prItem.productCode) ?? [];
      for (const s of prItem.suppliers) {
        bucket.push({
          price: Number(s.confirmedPrice),
          qty: s.confirmedQuantity,
        });
      }
      if (bucket.length > 0) offersByCode.set(prItem.productCode, bucket);
    }
  }

  for (const it of order.items) {
    // Layer 0: Sales-decided allocation weighted average.
    if (it.allocations.length > 0) {
      let totalQty = 0;
      let totalPrice = 0;
      for (const a of it.allocations) {
        totalQty += a.quantity;
        totalPrice += a.quantity * Number(a.unitPrice);
      }
      if (totalQty > 0) {
        out.set(it.id, ROUND(totalPrice / totalQty));
        continue;
      }
    }

    // Layer 1: Djawahir stock price.
    if (it.unitPrice !== null) {
      out.set(it.id, Number(it.unitPrice));
      continue;
    }

    // Layer 2: Purchasing-confirmed weighted average.
    const offers = offersByCode.get(it.productCode);
    if (!offers || offers.length === 0) {
      out.set(it.id, null);
      continue;
    }
    let weightedSum = 0;
    let qtySum = 0;
    for (const o of offers) {
      weightedSum += o.price * o.qty;
      qtySum += o.qty;
    }
    out.set(it.id, qtySum > 0 ? ROUND(weightedSum / qtySum) : null);
  }

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// F5.5 selling-price resolver — used for Proforma / Bon d'Achat pre-fill.
//
// Priority is SELLING price first (what HYDEL charges the client), NOT the
// allocation cost (what HYDEL pays to source). The cascade is:
//   Layer 0: OrderItem.sellingPrice   — Sales-decided client price
//   Layer 1: OrderItem.unitPrice      — Djawahir stock price
//   Layer 2: allocation weighted avg  — computed sourcing cost
//   Layer 3: PR supplier weighted avg — Purchasing-confirmed cost
//
// Layers 1-3 are cost proxies used only when Sales has not yet set a selling
// price; they give a reasonable starting number to fill the dialog.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Bulk resolver for document pre-fill. Returns the best available SELLING
 * price per OrderItem. Prefer to call this instead of per-item variants when
 * rendering the whole order.
 */
export async function resolveSellingPricesForOrder(
  orderId: string
): Promise<Map<string, number | null>> {
  const order = await prisma.clientOrder.findUnique({
    where: { id: orderId },
    select: {
      items: {
        select: {
          id: true,
          productCode: true,
          sellingPrice: true,
          unitPrice: true,
          allocations: {
            select: { quantity: true, unitPrice: true },
          },
        },
      },
      purchaseRequests: {
        select: {
          items: {
            select: {
              productCode: true,
              suppliers: {
                select: { confirmedPrice: true, confirmedQuantity: true },
              },
            },
          },
        },
      },
    },
  });

  const out = new Map<string, number | null>();
  if (!order) return out;

  // Build supplier offer map.
  const offersByCode = new Map<string, { price: number; qty: number }[]>();
  for (const pr of order.purchaseRequests) {
    for (const prItem of pr.items) {
      const bucket = offersByCode.get(prItem.productCode) ?? [];
      for (const s of prItem.suppliers) {
        bucket.push({
          price: Number(s.confirmedPrice),
          qty: s.confirmedQuantity,
        });
      }
      if (bucket.length > 0) offersByCode.set(prItem.productCode, bucket);
    }
  }

  for (const it of order.items) {
    // Layer 0: Sales-set selling price (client-facing).
    if (it.sellingPrice !== null) {
      out.set(it.id, Number(it.sellingPrice));
      continue;
    }

    // Layer 1: Djawahir stock price (cost proxy).
    if (it.unitPrice !== null) {
      out.set(it.id, Number(it.unitPrice));
      continue;
    }

    // Layer 2: allocation weighted average (sourcing cost proxy).
    if (it.allocations.length > 0) {
      let totalQty = 0;
      let totalPrice = 0;
      for (const a of it.allocations) {
        totalQty += a.quantity;
        totalPrice += a.quantity * Number(a.unitPrice);
      }
      if (totalQty > 0) {
        out.set(it.id, ROUND(totalPrice / totalQty));
        continue;
      }
    }

    // Layer 3: PR supplier weighted average (Purchasing-confirmed cost proxy).
    const spOffers = offersByCode.get(it.productCode);
    if (!spOffers || spOffers.length === 0) {
      out.set(it.id, null);
      continue;
    }
    let spWeightedSum = 0;
    let spQtySum = 0;
    for (const o of spOffers) {
      spWeightedSum += o.price * o.qty;
      spQtySum += o.qty;
    }
    out.set(it.id, spQtySum > 0 ? ROUND(spWeightedSum / spQtySum) : null);
  }

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Order-level aggregates — cost, selling, margin across all items.
// Only items with sellingPrice > 0 AND at least one allocation contribute.
// ─────────────────────────────────────────────────────────────────────────────

export async function resolveOrderTotals(orderId: string): Promise<{
  totalCost: number | null;
  totalSelling: number | null;
  totalMarginPercent: number | null;
  itemsContributing: number;
  itemsTotal: number;
}> {
  const order = await prisma.clientOrder.findUnique({
    where: { id: orderId },
    select: {
      items: {
        select: {
          sellingPrice: true,
          quantityRequested: true,
          allocations: {
            select: { quantity: true, unitPrice: true },
          },
        },
      },
    },
  });

  const noContributors = (total: number) => ({
    totalCost: null as null,
    totalSelling: null as null,
    totalMarginPercent: null as null,
    itemsContributing: 0,
    itemsTotal: total,
  });

  if (!order) return noContributors(0);

  const itemsTotal = order.items.length;
  let totalCost = 0;
  let totalSelling = 0;
  let itemsContributing = 0;

  for (const item of order.items) {
    const sp = item.sellingPrice !== null ? Number(item.sellingPrice) : null;
    if (!sp || sp <= 0) continue;

    const { perUnit } = computeWeightedUnitPrice(
      item.allocations.map((a) => ({
        quantity: a.quantity,
        unitPrice: Number(a.unitPrice),
      }))
    );
    if (perUnit === null) continue;

    totalCost += perUnit * item.quantityRequested;
    totalSelling += sp * item.quantityRequested;
    itemsContributing++;
  }

  if (itemsContributing === 0) return noContributors(itemsTotal);

  const totalMarginPercent =
    totalSelling > 0
      ? Math.round(((totalSelling - totalCost) / totalSelling) * 1000) / 10
      : null;

  return {
    totalCost: ROUND(totalCost),
    totalSelling: ROUND(totalSelling),
    totalMarginPercent,
    itemsContributing,
    itemsTotal,
  };
}
