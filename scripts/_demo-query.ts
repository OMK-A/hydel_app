import { PrismaClient } from '@prisma/client';
import { StockSyncService } from '../src/domain/services/StockSyncService';

const p = new PrismaClient();

async function main() {
  // Re-run CSV sync to freshen StockSnapshot
  const result = await StockSyncService.syncFromDjawahir();
  console.log('=== CSV SYNC RESULT ===');
  console.log(result);

  // 1. Products with qty=0 in StockSnapshot (MISSING candidates)
  const zeroStock = await p.stockSnapshot.findMany({
    where: { quantityInStock: 0 },
    select: { productCode: true, productName: true, quantityInStock: true },
    orderBy: { productCode: 'asc' },
  });
  console.log('\n=== ZERO STOCK (MISSING) ===');
  console.log(JSON.stringify(zeroStock, null, 2));

  // 2. Total StockSnapshot row count
  const snapshotCount = await p.stockSnapshot.count();
  console.log(`\nTotal StockSnapshot rows: ${snapshotCount}`);

  // 3. Top productCodes by supplier count in SupplierProduct
  const spCounts = await p.supplierProduct.groupBy({
    by: ['productCode'],
    _count: { supplierId: true },
    orderBy: { _count: { supplierId: 'desc' } },
    take: 10,
  });
  console.log('\n=== TOP 10 CODES BY SUPPLIER COUNT ===');
  for (const r of spCounts) {
    console.log(`  ${r.productCode}: ${r._count.supplierId} suppliers`);
  }

  // 4. Supplier details for the top code
  const topCode = spCounts[0].productCode;
  const topDetails = await p.supplierProduct.findMany({
    where: { productCode: topCode },
    include: { supplier: { select: { name: true, paymentFlexibilityScore: true, availabilityScore: true, customerServiceScore: true } } },
    orderBy: { unitPrice: 'asc' },
  });
  console.log(`\n=== SUPPLIER DETAILS FOR TOP CODE: ${topCode} ===`);
  for (const r of topDetails) {
    console.log(`  Supplier: ${r.supplier.name} | Price: ${r.unitPrice} DZD | P/A/C scores: ${r.supplier.paymentFlexibilityScore}/${r.supplier.availabilityScore}/${r.supplier.customerServiceScore}`);
  }

  // 5. Check if top code exists in StockSnapshot
  const inStock = await p.stockSnapshot.findUnique({ where: { productCode: topCode } });
  console.log(`\nTop code in StockSnapshot: ${inStock ? `qty=${inStock.quantityInStock}` : 'NOT PRESENT (→ UNKNOWN if ordered)'}`);
}

main().catch(console.error).finally(() => p.$disconnect());
