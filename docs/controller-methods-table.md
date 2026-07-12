| Controller | Method | Parameters | Returns |
|---|---|---|---|
| DocumentNumberService | generateProposalNumber | () | Promise<string> |
| DocumentNumberService | generateProformaNumber | () | Promise<string> |
| NotificationService | notifyUser | userId: string, payload: NotificationPayload | Promise<Notification> |
| NotificationService | notifyRole | role: Role, payload: NotificationPayload | Promise<Notification[]> |
| OrderAllocationService | getAllocationsForOrder | orderId: string | Promise<Map<string, AllocationRow[]>> |
| OrderAllocationService | replaceAllocationsForItem | orderItemId: string, inputs: AllocationInput[] | Promise<void> |
| OrderAllocationService | computeWeightedUnitPrice | allocations: { quantity: number; unitPrice: number }[] | { totalQty: number; totalPrice: number; perUnit: number \| null } |
| OrderPricingService | resolveUnitPriceForOrderItem | orderItemId: string | Promise<number \| null> |
| OrderPricingService | resolveUnitPricesForOrder | orderId: string | Promise<Map<string, number \| null>> |
| OrderPricingService | resolveUnitPriceWithAllocations | orderItemId: string | Promise<number \| null> |
| OrderPricingService | resolveUnitPricesForOrderWithAllocations | orderId: string | Promise<Map<string, number \| null>> |
| OrderPricingService | resolveSellingPricesForOrder | orderId: string | Promise<Map<string, number \| null>> |
| OrderPricingService | resolveOrderTotals | orderId: string | Promise<{ totalCost: number \| null; totalSelling: number \| null; totalMarginPercent: number \| null; itemsContributing: number; itemsTotal: number }> |
| ProcurementOrderService | generateFromConfirmedOrder | orderId: string, tx: TxClient | Promise<ProcurementOrder \| null> |
| PurchaseRequestService | pushItemsToPurchasing | payload: PushPayload | Promise<PushResult> |
| StockCheckService | checkOrder | orderId: string, triggeredByUserId: string | Promise<CheckResult> |
| StockSyncService | syncFromDjawahir | () | Promise<SyncResult> |
| SupplierRankingService | rankSuppliersFor | productCode: string, criteria?: RankingCriteria | Promise<RankedSupplier[]> |
| SupplierRankingService | computePriceScore | price: number, allPrices: number[] | number |
