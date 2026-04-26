/**
 * Throwaway script to verify Step 1: parser works against the sample CSV.
 * Delete after Step 2 verification.
 *
 * Run with: npx tsx scripts/test-sync.ts
 */

import { StockSyncService } from "../src/domain/services/StockSyncService";

console.log("SCRIPT STARTED. CSV path env:", process.env.DJAWAHIR_CSV_PATH);

async function main() {
  console.log("Reading from:", process.env.DJAWAHIR_CSV_PATH);

  const rows = await StockSyncService.parseFromDjawahir();

  console.log(`✅ Parsed ${rows.length} rows.`);
  console.log("First 3 rows:", rows.slice(0, 3));
  console.log("Last 3 rows:", rows.slice(-3));

  // Sanity check: every row should have all 3 fields populated
  const malformed = rows.filter(
    (r) => !r.productCode || !r.productName || !r.quantityInStock
  );
  if (malformed.length > 0) {
    console.warn(`⚠️  ${malformed.length} rows have missing fields:`, malformed);
  } else {
    console.log("✅ All rows have productCode, productName, quantityInStock.");
  }
}

main().catch((err) => {
  console.error("❌ FAILED:", err);
  process.exit(1);
});