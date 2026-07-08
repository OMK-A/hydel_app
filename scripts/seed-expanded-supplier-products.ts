/**
 * Reads the expanded djawahir-export.csv and populates SupplierProduct rows
 * for each product, distributed across active suppliers with:
 *   - 2-4 suppliers per product
 *   - ±5-15% price variation per supplier
 *   - 5-14 day delivery time
 *   - realistic priceDate within the last 6 months
 *
 * Idempotent: skips (supplierId, productCode) pairs that already exist.
 *
 * Usage:
 *   npx tsx scripts/seed-expanded-supplier-products.ts
 *
 * Run AFTER generate-expanded-djawahir-csv.ts.
 */

import { PrismaClient } from "@prisma/client";
import Papa from "papaparse";
import * as fs from "fs/promises";
import * as path from "path";

const prisma = new PrismaClient();

type CsvRow = {
  productCode: string;
  productName: string;
  quantityInStock: string;
  unitPrice: string;
};

function randomBetween(min: number, max: number): number {
  return Math.random() * (max - min) + min;
}

function randomDate(start: Date, end: Date): Date {
  return new Date(start.getTime() + Math.random() * (end.getTime() - start.getTime()));
}

async function main() {
  const csvPath = path.resolve(process.cwd(), "djawahir-sync/djawahir-export.csv");
  const csvContent = await fs.readFile(csvPath, "utf-8");

  const parsed = Papa.parse<CsvRow>(csvContent, {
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

  const now = new Date();
  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(now.getMonth() - 6);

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
      // ±5-15% price variation
      const variation = randomBetween(0.05, 0.15);
      const direction = Math.random() < 0.5 ? -1 : 1;
      const variedPrice = basePrice * (1 + direction * variation);

      candidates.push({
        supplierId: supplier.id,
        productCode,
        productName,
        unitPrice: Math.round(variedPrice * 100) / 100,
        deliveryTimeDays: 5 + Math.floor(Math.random() * 10),
        priceDate: randomDate(sixMonthsAgo, now),
      });
    }
  }

  console.log(`Prepared ${candidates.length} candidate rows`);

  // Skip pairs that already exist
  const existing = await prisma.supplierProduct.findMany({
    select: { supplierId: true, productCode: true },
  });
  const existingSet = new Set(existing.map((p) => `${p.supplierId}|${p.productCode}`));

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

  console.log("Done. Expanded supplier catalog populated.");

  // Summary stats
  const totalProducts = await prisma.supplierProduct.count();
  const withPriceDate = await prisma.supplierProduct.count({
    where: { priceDate: { not: null } },
  });
  console.log(`Total SupplierProduct rows: ${totalProducts}`);
  console.log(`Rows with priceDate: ${withPriceDate}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
