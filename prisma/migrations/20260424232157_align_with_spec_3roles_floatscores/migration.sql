-- AlterEnum
BEGIN;
CREATE TYPE "Role_new" AS ENUM ('SALES', 'PURCHASING_TEAM', 'ADMIN');
ALTER TABLE "User" ALTER COLUMN "role" TYPE "Role_new" USING ("role"::text::"Role_new");
ALTER TYPE "Role" RENAME TO "Role_old";
ALTER TYPE "Role_new" RENAME TO "Role";
DROP TYPE "public"."Role_old";
COMMIT;

-- AlterTable
ALTER TABLE "Supplier" ADD COLUMN     "availabilityScore" DOUBLE PRECISION NOT NULL DEFAULT 2.5,
ALTER COLUMN "paymentFlexibilityScore" SET DEFAULT 2.5,
ALTER COLUMN "paymentFlexibilityScore" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "customerServiceScore" SET DEFAULT 2.5,
ALTER COLUMN "customerServiceScore" SET DATA TYPE DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "SupplierProduct" DROP COLUMN "isAvailable";
