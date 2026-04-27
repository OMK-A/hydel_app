-- AlterEnum: rename two existing values
ALTER TYPE "PurchaseRequestStatus" RENAME VALUE 'INVESTIGATION_DONE' TO 'RESOLVED';
ALTER TYPE "PurchaseRequestStatus" RENAME VALUE 'REJECTED' TO 'DISMISSED_BY_SALES';

-- AlterEnum: add new value
ALTER TYPE "PurchaseRequestStatus" ADD VALUE 'CONFIRMED_BY_SALES';
