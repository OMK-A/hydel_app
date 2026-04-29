/**
 * SupplierRankingService — DEFENSE-CRITICAL.
 *
 * Implements spec feature 4 (Supplier Selection Algorithm). Read this
 * file end-to-end during defense prep — the juror will ask about the
 * weighted formula, the price normalization, and the Strategy hook.
 *
 * GRASP Controller for the "rank suppliers offering this product" system
 * operation. Given a productCode, returns every supplier currently offering
 * that product, scored and ordered by a weighted multi-criteria model.
 *
 * Architecture
 * ------------
 *   - Pure TypeScript service. Depends only on Prisma (no Next.js, no
 *     React, no HTTP) so the same code can be reused from a CLI, a job
 *     runner, or a test harness without dragging the framework in.
 *   - Strategy pattern via the `criteria` parameter: callers pass in
 *     a `RankingCriteria` weight bundle. v1 hardcodes `DEFAULT_CRITERIA`,
 *     but the algorithm itself is criteria-agnostic — when the business
 *     decides "raise availability to 0.35", we tweak one constant or
 *     pass an alternative bundle and nothing else changes. This is the
 *     specific lever called out in CLAUDE.md (weights configurable later
 *     if Day 5 has time).
 *   - Information Expert: this service owns ranking because it has the
 *     data (SupplierProduct + Supplier joined together) needed to decide.
 *   - High Cohesion: one job — score and rank suppliers for a productCode.
 *   - Low Coupling: no domain dependency on PurchaseRequestService,
 *     StockSyncService, or the notification stack. Investigations consume
 *     ranking results; ranking does not consume investigations.
 *
 * The four weighted criteria (priority order w₁ > w₂ > w₃ > w₄)
 * --------------------------------------------------------------
 *   1. Payment flexibility   — `Supplier.paymentFlexibilityScore` (0-5),
 *                              weight w₁ = 0.40 (highest priority)
 *   2. Product availability  — `Supplier.availabilityScore`       (0-5),
 *                              weight w₂ = 0.30
 *   3. Price                 — `SupplierProduct.unitPrice`, min-max
 *                              normalized across competing offers and
 *                              scaled to 0-5,
 *                              weight w₃ = 0.20
 *   4. Customer service      — `Supplier.customerServiceScore`    (0-5),
 *                              weight w₄ = 0.10 (lowest priority)
 *
 * Weights sum to 1.0 and respect strict priority ordering.
 *
 * Price normalization
 * -------------------
 * The raw 0-5 scores live on the supplier; price is a real currency
 * value that can vary by orders of magnitude across products. To make
 * the price contribution comparable to the other criteria, we min-max
 * normalize unit prices across the *competing offers for the same
 * productCode* (not globally), then scale to 0-5: cheapest = 5, most
 * expensive = 0, linearly interpolated between.
 *
 * Single-supplier edge case: when only one supplier offers a product
 * (or when all offers happen to share an identical price), `min === max`
 * and there is no meaningful spread to normalize against. We return a
 * neutral `priceScore = 1.0` rather than dividing by zero or returning
 * the maximum 5 — picking the max would unfairly inflate a sole offer.
 *
 * Soft-deleted suppliers
 * ----------------------
 * Suppliers with `deletedAt !== null` are excluded from the offer set
 * before scoring. This keeps the price normalization honest (a deleted
 * supplier's stale price would otherwise warp the min/max range) and
 * prevents the UI from suggesting a supplier that was already retired.
 *
 * Defense framing
 * ---------------
 * Weighted multi-criteria scoring (sometimes called the simple-additive-
 * weighting variant of Multi-Criteria Decision Analysis): each
 * alternative is scored on each criterion, criterion-scores are scaled
 * to a common range, and the weighted sum determines the ordering. The
 * Strategy pattern hides the weight bundle behind a parameter so the
 * rule can be replaced without touching the algorithm body.
 */

import { prisma } from "@/lib/prisma";

// ──────────────────────────────────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────────────────────────────────

export type RankingCriteria = {
  paymentFlexibilityWeight: number;
  availabilityWeight: number;
  priceWeight: number;
  customerServiceWeight: number;
};

export const DEFAULT_CRITERIA: RankingCriteria = {
  paymentFlexibilityWeight: 0.4,
  availabilityWeight: 0.3,
  priceWeight: 0.2,
  customerServiceWeight: 0.1,
};

export type RankedSupplier = {
  supplierId: string;
  supplierName: string;
  supplierContactEmail: string | null;
  supplierContactPhone: string | null;
  supplierProductId: string;
  productCode: string;
  productName: string;
  unitPrice: number;
  deliveryTimeDays: number;
  paymentFlexibilityScore: number;
  availabilityScore: number;
  customerServiceScore: number;
  priceScore: number;
  rawScore: number;
  rank: number;
};

// ──────────────────────────────────────────────────────────────────────────
// Pure helper (extracted for unit-testability)
// ──────────────────────────────────────────────────────────────────────────

/**
 * Min-max normalize a unit price against the set of competing prices
 * and scale to 0-5. Cheapest becomes 5, most expensive becomes 0,
 * everything else is linearly interpolated between.
 *
 * Edge cases:
 *   - empty `allPrices`: return 0 (no signal — caller normally avoids
 *     calling for an empty set, but this keeps the function total).
 *   - `min === max` (single offer or identical prices): return 1.0,
 *     a neutral "cannot meaningfully normalize" score, instead of
 *     dividing by zero or unfairly granting the max 5.
 */
export function computePriceScore(price: number, allPrices: number[]): number {
  if (allPrices.length === 0) return 0;
  const min = Math.min(...allPrices);
  const max = Math.max(...allPrices);
  if (min === max) return 1.0;
  return ((max - price) / (max - min)) * 5;
}

// ──────────────────────────────────────────────────────────────────────────
// Service
// ──────────────────────────────────────────────────────────────────────────

export const SupplierRankingService = {
  /**
   * Rank all suppliers offering the given productCode using the
   * weighted multi-criteria scoring model. Returns suppliers ordered
   * best-to-worst with `rank` assigned (1 = best). Ties share a rank
   * — e.g., 1, 2, 2, 4 (the next rank after a tie skips the slots
   * the tie consumed, the standard "competition ranking" convention).
   *
   * Returns an empty array if no active supplier offers the product.
   * Suppliers with `deletedAt !== null` are excluded.
   */
  async rankSuppliersFor(
    productCode: string,
    criteria: RankingCriteria = DEFAULT_CRITERIA
  ): Promise<RankedSupplier[]> {
    // 1. Fetch every SupplierProduct row for this productCode, joined
    //    with its supplier, excluding soft-deleted suppliers at the
    //    query level so they can't pollute the price normalization range.
    //
    //    DEFENSE: name fallback for free-text product items.
    //    The match is `productCode === key OR productName === key`
    //    (case-insensitive on the name). Reason: when Sales' product
    //    picker doesn't find a Djawahir StockSnapshot match, its
    //    "free-text fallback" stores the typed string as BOTH the
    //    OrderItem.productCode AND productName. That string then
    //    becomes the PurchaseRequestItem.productCode at push time. Many
    //    V2 imported supplier products live only in SupplierProduct
    //    (not StockSnapshot), so Sales tends to paste the human-readable
    //    name. A name fallback lets ranking still surface their real
    //    suppliers for those items. Real productCode matches still win
    //    when present — they're picked up by the same query.
    const offers = await prisma.supplierProduct.findMany({
      where: {
        supplier: { deletedAt: null },
        OR: [
          { productCode },
          { productName: { equals: productCode, mode: "insensitive" } },
        ],
      },
      include: { supplier: true },
    });

    if (offers.length === 0) return [];

    // 2. Collect all competing prices for the normalization step.
    //    Decimal → number conversion happens here. The values are unit
    //    prices in DA — comfortably within Number's safe integer range
    //    for the foreseeable HYDEL catalog.
    const allPrices = offers.map((o) => Number(o.unitPrice));

    // 3. Score each offer. The four supplier-attached scores are already
    //    on a 0-5 scale; priceScore arrives normalized to the same range.
    //    The weighted sum therefore stays in [0, 5].
    const scored: RankedSupplier[] = offers.map((offer) => {
      const price = Number(offer.unitPrice);
      const priceScore = computePriceScore(price, allPrices);

      const rawScore =
        criteria.paymentFlexibilityWeight *
          offer.supplier.paymentFlexibilityScore +
        criteria.availabilityWeight * offer.supplier.availabilityScore +
        criteria.priceWeight * priceScore +
        criteria.customerServiceWeight * offer.supplier.customerServiceScore;

      return {
        supplierId: offer.supplier.id,
        supplierName: offer.supplier.name,
        supplierContactEmail: offer.supplier.contactEmail,
        supplierContactPhone: offer.supplier.contactPhone,
        supplierProductId: offer.id,
        productCode: offer.productCode,
        productName: offer.productName,
        unitPrice: price,
        deliveryTimeDays: offer.deliveryTimeDays,
        paymentFlexibilityScore: offer.supplier.paymentFlexibilityScore,
        availabilityScore: offer.supplier.availabilityScore,
        customerServiceScore: offer.supplier.customerServiceScore,
        priceScore,
        rawScore,
        rank: 0, // assigned below after sort
      };
    });

    // 4. Sort descending by rawScore, then assign rank with shared-tie
    //    semantics (competition ranking). Initial sentinel +Infinity means
    //    the first element always triggers a rank update.
    scored.sort((a, b) => b.rawScore - a.rawScore);
    let lastScore = Number.POSITIVE_INFINITY;
    let lastRank = 0;
    scored.forEach((s, i) => {
      if (s.rawScore < lastScore) {
        lastRank = i + 1;
        lastScore = s.rawScore;
      }
      s.rank = lastRank;
    });

    return scored;
  },
};
