-- CreateEnum
CREATE TYPE "OrderConfirmationStatus" AS ENUM ('WORKING', 'CONFIRMED_BY_CLIENT', 'DISMISSED');

-- CreateEnum
CREATE TYPE "ItemFoundStatus" AS ENUM ('FOUND', 'NOT_FOUND', 'PARTIAL');

-- AlterEnum
ALTER TYPE "PurchaseRequestStatus" RENAME VALUE 'CONFIRMED' TO 'INVESTIGATION_DONE';

-- AlterTable
ALTER TABLE "ClientOrder" ADD COLUMN     "confirmationStatus" "OrderConfirmationStatus" NOT NULL DEFAULT 'WORKING',
ADD COLUMN     "confirmedAt" TIMESTAMP(3),
ADD COLUMN     "confirmedById" TEXT,
ADD COLUMN     "pushFrozenAt" TIMESTAMP(3),
ADD COLUMN     "salesInternalNote" TEXT,
ADD COLUMN     "salesToPurchasingNote" TEXT;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "previousStatus" "ItemStatus",
ADD COLUMN     "pushedToPurchasingAt" TIMESTAMP(3),
ADD COLUMN     "salesInternalNote" TEXT,
ADD COLUMN     "salesToPurchasingNote" TEXT;

-- AlterTable
ALTER TABLE "PurchaseRequest" ADD COLUMN     "investigationDoneAt" TIMESTAMP(3),
ADD COLUMN     "purchasingOrderNote" TEXT;

-- AlterTable
ALTER TABLE "PurchaseRequestItem" ADD COLUMN     "confirmedQuantity" INTEGER,
ADD COLUMN     "foundStatus" "ItemFoundStatus",
ADD COLUMN     "purchasingNote" TEXT;

-- AlterTable
ALTER TABLE "StockSnapshot" ADD COLUMN     "unitPrice" DECIMAL(12,2);

-- AddForeignKey
ALTER TABLE "ClientOrder" ADD CONSTRAINT "ClientOrder_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
