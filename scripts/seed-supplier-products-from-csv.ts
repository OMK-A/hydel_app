/**
 * Populates SupplierProduct rows from the Djawahir CSV so the ranking
 * algorithm has realistic test data across all active suppliers.
 *
 * Strategy:
 *  - Each product is assigned to 2–4 randomly chosen suppliers.
 *  - Unit price is varied ±5–15% around the CSV base price per supplier
 *    to give the min-max normalizer meaningful spread.
 *  - deliveryTimeDays is randomised 5–14 days per supplier.
 *  - Idempotent: existing (supplierId, productCode) pairs are skipped.
 *  - Products with unitPrice = 0 in the CSV are skipped (no price to vary).
 *
 * Usage:
 *   npx tsx scripts/seed-supplier-products-from-csv.ts
 */

import { PrismaClient } from "@prisma/client";
import Papa from "papaparse";
import * as fs from "fs/promises";
import * as path from "path";

const prisma = new PrismaClient();

type DjawahirCsvRow = {
  productCode: string;
  productName: string;
  quantityInStock: string;
  unitPrice: string;
};

async function main() {
  const csvPath = path.resolve(
    process.cwd(),
    "djawahir-sync/djawahir-export.csv"
  );

  console.log("Reading CSV from:", csvPath);
  const csvContent = await fs.readFile(csvPath, "utf-8");

  const parsed = Papa.parse<DjawahirCsvRow>(csvContent, {
    header: true,
    skipEmptyLines: true,
  });

  console.log(`Found ${parsed.data.length} products in CSV`);

  const suppliers = await prisma.supplier.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true },
  });

  console.log(`Found ${suppliers.length} active suppliers`);

  if (suppliers.length === 0) {
    console.error("No suppliers found. Run prisma db seed first.");
    return;
  }

  // Build candidate list: each product assigned to 2–4 random suppliers.
  const candidates: Array<{
    supplierId: string;
    productCode: string;
    productName: string;
    unitPrice: number;
    deliveryTimeDays: number;
    priceDate: Date;
  }> = [];

  for (const row of parsed.data) {
    const basePrice = parseFloat(row.unitPrice);
    if (!basePrice || basePrice <= 0) continue;

    const productCode = row.productCode.trim();
    const productName = row.productName.trim();
    if (!productCode) continue;

    // 2, 3, or 4 suppliers per product
    const numSuppliers = 2 + Math.floor(Math.random() * 3);
    const chosen = [...suppliers]
      .sort(() => Math.random() - 0.5)
      .slice(0, numSuppliers);

    for (const supplier of chosen) {
      // ±5–15% price variation
      const variation = 0.05 + Math.random() * 0.1;
      const direction = Math.random() < 0.5 ? -1 : 1;
      const variedPrice =
        Math.round(basePrice * (1 + direction * variation) * 100) / 100;

      // 5–14 day delivery
      const deliveryTimeDays = 5 + Math.floor(Math.random() * 10);

      candidates.push({
        supplierId: supplier.id,
        productCode,
        productName,
        unitPrice: variedPrice,
        deliveryTimeDays,
        priceDate: new Date(),
      });
    }
  }

  console.log(`Prepared ${candidates.length} candidate rows`);

  // Skip pairs that already exist
  const existing = await prisma.supplierProduct.findMany({
    select: { supplierId: true, productCode: true },
  });
  const existingSet = new Set(
    existing.map((p) => `${p.supplierId}|${p.productCode}`)
  );

  const toInsert = candidates.filter(
    (c) => !existingSet.has(`${c.supplierId}|${c.productCode}`)
  );

  console.log(
    `${candidates.length - toInsert.length} already exist, inserting ${toInsert.length} new rows`
  );

  if (toInsert.length === 0) {
    console.log("Nothing to insert.");
    return;
  }

  const batchSize = 500;
  for (let i = 0; i < toInsert.length; i += batchSize) {
    await prisma.supplierProduct.createMany({
      data: toInsert.slice(i, i + batchSize),
    });
    console.log(
      `Inserted batch ${Math.floor(i / batchSize) + 1} (${Math.min(i + batchSize, toInsert.length)} / ${toInsert.length})`
    );
  }

  console.log("Done. SupplierProduct catalog populated from CSV.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
