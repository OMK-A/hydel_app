-- Rename + re-type: confirmedDeliveryDays (Int) → confirmedPriceValidUntil (DateTime?)
-- The old values were integer day-counts (delivery lead time).
-- The new field stores a calendar date (when the quoted price expires).
-- No semantically valid conversion exists between the two; old data
-- is intentionally discarded. All prior values were dev-test data.

ALTER TABLE "PurchaseRequestItemSupplier"
  DROP COLUMN "confirmedDeliveryDays",
  ADD COLUMN "confirmedPriceValidUntil" TIMESTAMP(3);
