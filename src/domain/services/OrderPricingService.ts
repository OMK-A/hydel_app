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
