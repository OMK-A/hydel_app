/*
  Warnings:

  - You are about to drop the column `confirmedDeliveryDays` on the `PurchaseRequestItem` table. All the data in the column will be lost.
  - You are about to drop the column `confirmedPrice` on the `PurchaseRequestItem` table. All the data in the column will be lost.
  - You are about to drop the column `confirmedQuantity` on the `PurchaseRequestItem` table. All the data in the column will be lost.
  - You are about to drop the column `selectedSupplierId` on the `PurchaseRequestItem` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "PurchaseRequestItem" DROP CONSTRAINT "PurchaseRequestItem_selectedSupplierId_fkey";

-- AlterTable
ALTER TABLE "PurchaseRequestItem" DROP COLUMN "confirmedDeliveryDays",
DROP COLUMN "confirmedPrice",
DROP COLUMN "confirmedQuantity",
DROP COLUMN "selectedSupplierId";

-- CreateTable
CREATE TABLE "PurchaseRequestItemSupplier" (
    "id" TEXT NOT NULL,
    "purchaseRequestItemId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "confirmedPrice" DECIMAL(12,2) NOT NULL,
    "confirmedQuantity" INTEGER NOT NULL,
    "confirmedDeliveryDays" INTEGER,
    "supplierNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseRequestItemSupplier_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PurchaseRequestItemSupplier_purchaseRequestItemId_idx" ON "PurchaseRequestItemSupplier"("purchaseRequestItemId");

-- CreateIndex
CREATE INDEX "PurchaseRequestItemSupplier_supplierId_idx" ON "PurchaseRequestItemSupplier"("supplierId");

-- AddForeignKey
ALTER TABLE "PurchaseRequestItemSupplier" ADD CONSTRAINT "PurchaseRequestItemSupplier_purchaseRequestItemId_fkey" FOREIGN KEY ("purchaseRequestItemId") REFERENCES "PurchaseRequestItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseRequestItemSupplier" ADD CONSTRAINT "PurchaseRequestItemSupplier_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
