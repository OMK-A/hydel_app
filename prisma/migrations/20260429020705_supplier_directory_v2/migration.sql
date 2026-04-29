-- CreateEnum
CREATE TYPE "SupplierTypeKind" AS ENUM ('IMPORTATEUR', 'FABRICANT', 'DISTRIBUTEUR', 'REVENDEUR');

-- CreateEnum
CREATE TYPE "SupplierStatut" AS ENUM ('INTERESSANT', 'A_RAPPELER', 'A_VISITER', 'DEJA_AVANCE');

-- AlterTable
ALTER TABLE "Supplier" ADD COLUMN     "address" TEXT,
ADD COLUMN     "commentHistory" TEXT,
ADD COLUMN     "dateAppel" TIMESTAMP(3),
ADD COLUMN     "dateMission" TIMESTAMP(3),
ADD COLUMN     "facebook" TEXT,
ADD COLUMN     "fax" TEXT,
ADD COLUMN     "lastComment" TEXT,
ADD COLUMN     "ouedkniss" TEXT,
ADD COLUMN     "responsable" TEXT,
ADD COLUMN     "website" TEXT,
ADD COLUMN     "wilaya" TEXT,
ADD COLUMN     "workedWithBefore" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "SupplierPhone" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "number" TEXT NOT NULL,

    CONSTRAINT "SupplierPhone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierTypeAssignment" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "type" "SupplierTypeKind" NOT NULL,

    CONSTRAINT "SupplierTypeAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierStatutAssignment" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "statut" "SupplierStatut" NOT NULL,

    CONSTRAINT "SupplierStatutAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierBrandCoverage" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "family" TEXT NOT NULL,
    "brandNames" TEXT NOT NULL,

    CONSTRAINT "SupplierBrandCoverage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierCategoryCoverage" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "subCategory" TEXT NOT NULL,

    CONSTRAINT "SupplierCategoryCoverage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SupplierPhone_supplierId_idx" ON "SupplierPhone"("supplierId");

-- CreateIndex
CREATE INDEX "SupplierTypeAssignment_supplierId_idx" ON "SupplierTypeAssignment"("supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierTypeAssignment_supplierId_type_key" ON "SupplierTypeAssignment"("supplierId", "type");

-- CreateIndex
CREATE INDEX "SupplierStatutAssignment_supplierId_idx" ON "SupplierStatutAssignment"("supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierStatutAssignment_supplierId_statut_key" ON "SupplierStatutAssignment"("supplierId", "statut");

-- CreateIndex
CREATE INDEX "SupplierBrandCoverage_supplierId_idx" ON "SupplierBrandCoverage"("supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierBrandCoverage_supplierId_family_key" ON "SupplierBrandCoverage"("supplierId", "family");

-- CreateIndex
CREATE INDEX "SupplierCategoryCoverage_supplierId_idx" ON "SupplierCategoryCoverage"("supplierId");

-- CreateIndex
CREATE INDEX "SupplierCategoryCoverage_category_subCategory_idx" ON "SupplierCategoryCoverage"("category", "subCategory");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierCategoryCoverage_supplierId_category_subCategory_key" ON "SupplierCategoryCoverage"("supplierId", "category", "subCategory");

-- AddForeignKey
ALTER TABLE "SupplierPhone" ADD CONSTRAINT "SupplierPhone_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierTypeAssignment" ADD CONSTRAINT "SupplierTypeAssignment_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierStatutAssignment" ADD CONSTRAINT "SupplierStatutAssignment_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierBrandCoverage" ADD CONSTRAINT "SupplierBrandCoverage_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCategoryCoverage" ADD CONSTRAINT "SupplierCategoryCoverage_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;
