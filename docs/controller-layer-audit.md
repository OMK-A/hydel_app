# Controller-Layer Audit — `src/domain/services/`

Read-only audit. Supersedes the Controller section of the earlier
`controller-boundary-audit.md`, which incorrectly mapped API route handlers
(thin, no business logic — see CLAUDE.md) to "Controller" classes. Per
CLAUDE.md's own architecture ("GRASP Controller for the system operation",
"Information Expert", "Low Coupling: no HTTP") the domain services under
`src/domain/services/` are the actual Controller-layer classes: they own
the logic that reads/writes entity attributes and coordinate between
entities. API routes are Boundary-adjacent infrastructure (see Step 3).

---

## STEP 1 — Service file inventory (9 files)

All nine are **function-based services, not classes** — confirmed per file.
Two styles are used and both are exported as plain objects/functions, never
`class ... {}`:
- Object-literal namespace with async methods: `NotificationService`,
  `ProcurementOrderService`, `PurchaseRequestService`, `StockCheckService`,
  `StockSyncService`, `SupplierRankingService` (6 files) — `export const X = { async method() {...} }`.
- Bare named function exports, no wrapping object: `DocumentNumberService`,
  `OrderAllocationService`, `OrderPricingService` (3 files) — `export async function foo() {...}`.

This is a stylistic split only; both map 1:1 to a UML class with static-style
operations for the class diagram (a "class" here is a cohesive module, not a
literal `class` keyword — consistent with how the entity diagram already
treats Prisma models as classes despite Prisma also not using `class`).

| File | Exports | What it does | Entities read/written | Calls other services | Called from (API routes) |
|---|---|---|---|---|---|
| `DocumentNumberService.ts` | `generateProposalNumber()`, `generateProformaNumber()` | Generates sequential `HYD-BA-######/MM/YYYY` / `HYD-FP-######/MM/YYYY` document numbers, scoped per month. | Reads/counts `CommercialProposal`, `ProformaInvoice`. | none | `orders/[orderId]/commercial-document/route.ts` |
| `NotificationService.ts` | `NotificationService.notifyUser()`, `NotificationService.notifyRole()` | Façade over notification creation — single user or fan-out to a whole role. | Reads `User` (existence/active check), writes `Notification`. | none | `orders/[orderId]/confirm/route.ts` (direct); `purchase-requests/[prId]/submit/route.ts` (direct); also called **indirectly** by `PurchaseRequestService.pushItemsToPurchasing` (so transitively reachable from `push-to-purchasing/route.ts` too) |
| `OrderAllocationService.ts` | `getAllocationsForOrder()`, `replaceAllocationsForItem()`, `computeWeightedUnitPrice()` | Owns Sales' Decision-section allocations (`OrderItemAllocation`): load, atomically replace-all-in-transaction, and a pure weighted-average helper. | Reads/writes `OrderItemAllocation`; reads `Supplier` (name only, via include). | none | `orders/[orderId]/items/[itemId]/allocations/route.ts` (uses `replaceAllocationsForItem`) |
| `OrderPricingService.ts` | `resolveUnitPriceForOrderItem()`, `resolveUnitPricesForOrder()`, `resolveUnitPriceWithAllocations()`, `resolveUnitPricesForOrderWithAllocations()`, `resolveSellingPricesForOrder()`, `resolveOrderTotals()` | Resolves "best available" unit/selling price per `OrderItem` via a layered fallback (allocation → stock → PR supplier offers → null), plus order-level cost/margin aggregates. | Reads `OrderItem`, `ClientOrder`, `PurchaseRequest`, `PurchaseRequestItem`, `PurchaseRequestItemSupplier`, `OrderItemAllocation`. No writes (pure resolver). | Calls `OrderAllocationService.computeWeightedUnitPrice()` | `orders/[orderId]/selling-prices/route.ts` (via `resolveSellingPricesForOrder`). **Also called directly from a page, not a route** — see Step 3 flag. |
| `ProcurementOrderService.ts` | `ProcurementOrderService.generateFromConfirmedOrder(orderId, tx)` | Snapshots (Memento) all `OrderItemAllocation` rows into a `ProcurementOrder` + `ProcurementOrderLine[]` at order-confirm time. | Reads `OrderItemAllocation` (+ joined `OrderItem`, `Supplier`); writes `ProcurementOrder`, `ProcurementOrderLine`. | none | `orders/[orderId]/confirm/route.ts` (composed into the confirm transaction) |
| `PurchaseRequestService.ts` | `PurchaseRequestService.pushItemsToPurchasing(payload)` | Sales' manual "push to Purchasing" action: find-or-create `PurchaseRequest`, freeze per-order/per-item notes and timestamps, create `PurchaseRequestItem` rows, transition order status, fan out one notification. | Reads/writes `ClientOrder`, `OrderItem`; writes `PurchaseRequest`, `PurchaseRequestItem`. | Calls `NotificationService.notifyRole()` | `orders/[orderId]/push-to-purchasing/route.ts` |
| `StockCheckService.ts` | `StockCheckService.checkOrder(orderId, triggeredByUserId)` | Classifies each un-pushed `OrderItem` against `StockSnapshot` (AVAILABLE/PARTIAL/MISSING/UNKNOWN), captures `previousStatus`, logs a `StockCheckSession`. **File Claude Code must not modify per CLAUDE.md.** | Reads `ClientOrder`, `StockSnapshot`; writes `OrderItem` (status/quantityAvailable/unitPrice/previousStatus), `ClientOrder.status`, creates `StockCheckSession`. | none | `orders/route.ts` (auto-check on create), `orders/[orderId]/items/route.ts` (re-check on item edit — CLAUDE.md notes this route inlines its own copy rather than fully delegating), `orders/[orderId]/recheck-stock/route.ts` |
| `StockSyncService.ts` | `StockSyncService.syncFromDjawahir()` | Anti-Corruption Layer: reads the Djawahir CSV, parses with papaparse, upserts every row into `StockSnapshot`. mtime-cached to skip redundant syncs. | Reads external CSV file; writes `StockSnapshot`. | none | `orders/route.ts`, `orders/[orderId]/recheck-stock/route.ts`, `products/search/route.ts` |
| `SupplierRankingService.ts` | `SupplierRankingService.rankSuppliersFor(productCode, criteria?)`, `computePriceScore()` | **Defense-critical.** Weighted multi-criteria ranking of suppliers offering a productCode (payment flexibility 0.40, availability 0.30, price 0.20 normalized, customer service 0.10). **File Claude Code must not modify per CLAUDE.md.** | Reads `SupplierProduct` joined with `Supplier` (excludes soft-deleted). No writes (pure query + scoring). | none | `suppliers/rank/route.ts` |

### Notable finding (flag, not a fix — read-only audit)
`OrderAllocationService.getAllocationsForOrder()` is exported but has **zero
call sites anywhere in `src/`** outside its own definition. The order detail
page (`orders/[id]/page.tsx`) reads `OrderItemAllocation` rows via its own
inline Prisma query instead of calling this helper. This is dead code from
the Controller-layer's perspective — worth deciding whether to model it on
the diagram as a real operation (it exists and is exported) or omit it (it's
unreachable in practice). I list it in Step 2 but flag it there too.

---

## STEP 2 — Proposed Controller classes (one per file — no merges)

I did **not** merge any two files into one class. None of the 9 are both
"trivially small" and "tightly coupled" enough to justify it —
`DocumentNumberService` is small (44 lines of logic) but is not coupled to
any other service (zero cross-service calls in or out), so it stays
separate. The two genuine coupling edges that exist
(`PurchaseRequestService → NotificationService`, `OrderPricingService →
OrderAllocationService`) are both cases where the calling service does
substantially more than the one function it borrows — a `uses` dependency
arrow, not a merge candidate.

**Naming convention used:** kept the existing `Service` suffix rather than
renaming to `Controller` (e.g. `StockCheckService`, not
`StockCheckController`). Reasoning: CLAUDE.md's own text already calls these
"GRASP Controller for the system operation" while naming the file
`*Service` — the suffix is a transaction-script naming convention, not a
rename signal. Renaming on the diagram would create a naming mismatch
against the actual codebase (and against CLAUDE.md prose), which seems
worse than the stereotype label `<<Controller>>` doing the layer-classification
work instead. **Flagging this as a judgment call** — if you want the diagram
to literally say `StockCheckController` etc. to make the 3-layer pattern
visually unambiguous, that's a one-line rename in the diagram tool, not in
code.

### 1. `DocumentNumberService` «Controller»
```
+generateProposalNumber(): Promise<string>
+generateProformaNumber(): Promise<string>
```
Associated entities: `CommercialProposal`, `ProformaInvoice` (read/count only).

### 2. `NotificationService` «Controller»
```
+notifyUser(userId: string, payload: NotificationPayload): Promise<Notification>
+notifyRole(role: Role, payload: NotificationPayload): Promise<Notification[]>
```
Associated entities: `User` (read), `Notification` (write).

### 3. `OrderAllocationService` «Controller»
```
+getAllocationsForOrder(orderId: string): Promise<Map<string, Allocation[]>>   [flag: no call sites — see Step 1]
+replaceAllocationsForItem(orderItemId: string, inputs: AllocationInput[]): Promise<void>
+computeWeightedUnitPrice(allocations: {quantity,unitPrice}[]): {totalQty, totalPrice, perUnit}
```
Associated entities: `OrderItemAllocation` (read/write), `Supplier` (read, name only), `OrderItem` (associative FK only).

### 4. `OrderPricingService` «Controller»
```
+resolveUnitPriceForOrderItem(orderItemId: string): Promise<number|null>
+resolveUnitPricesForOrder(orderId: string): Promise<Map<string,number|null>>
+resolveUnitPriceWithAllocations(orderItemId: string): Promise<number|null>
+resolveUnitPricesForOrderWithAllocations(orderId: string): Promise<Map<string,number|null>>
+resolveSellingPricesForOrder(orderId: string): Promise<Map<string,number|null>>
+resolveOrderTotals(orderId: string): Promise<OrderTotals>
```
Associated entities: `ClientOrder`, `OrderItem`, `PurchaseRequest`, `PurchaseRequestItem`, `PurchaseRequestItemSupplier`, `OrderItemAllocation` (all read-only).
Depends on: `OrderAllocationService` (uses `computeWeightedUnitPrice`).

**Note:** CLAUDE.md's "Files Claude Code MUST NOT MODIFY" list names
`OrderPricingService.ts` only implicitly via "the Proforma Invoice tax/total
math (in `CommercialDocumentPDF.tsx` + `OrderPricingService.ts`)" — meaning
only the tax/total math portion is protected, not the whole file. Worth
keeping in mind if this diagram informs later refactors of this class.

### 5. `ProcurementOrderService` «Controller»
```
+generateFromConfirmedOrder(orderId: string, tx: TxClient): Promise<ProcurementOrder|null>
```
Associated entities: `OrderItemAllocation` (read), `OrderItem` (read, joined), `Supplier` (read, joined), `ProcurementOrder` (write), `ProcurementOrderLine` (write).

### 6. `PurchaseRequestService` «Controller»
```
+pushItemsToPurchasing(payload: PushPayload): Promise<PushResult>
```
Associated entities: `ClientOrder` (read/write), `OrderItem` (read/write), `PurchaseRequest` (write), `PurchaseRequestItem` (write).
Depends on: `NotificationService` (calls `notifyRole`).

### 7. `StockCheckService` «Controller» — *(protected file per CLAUDE.md)*
```
+checkOrder(orderId: string, triggeredByUserId: string): Promise<CheckResult>
```
Associated entities: `ClientOrder` (read/write status), `OrderItem` (read/write), `StockSnapshot` (read), `StockCheckSession` (write).

### 8. `StockSyncService` «Controller»
```
+syncFromDjawahir(): Promise<SyncResult>
```
Associated entities: `StockSnapshot` (write). External dependency: Djawahir CSV file (not an entity).

### 9. `SupplierRankingService` «Controller» — *(protected file per CLAUDE.md)*
```
+rankSuppliersFor(productCode: string, criteria?: RankingCriteria): Promise<RankedSupplier[]>
+computePriceScore(price: number, allPrices: number[]): number
```
Associated entities: `SupplierProduct` (read), `Supplier` (read, joined).

**Controller (service-layer) total: 9** — no merges applied.

---

## STEP 3 — Reconciliation with the API route layer

### Which routes call which Controller

| Controller | Calling route(s) |
|---|---|
| `DocumentNumberService` | `POST /api/orders/[orderId]/commercial-document` |
| `NotificationService` | `POST /api/orders/[orderId]/confirm` (direct); `POST /api/purchase-requests/[prId]/submit` (direct); transitively via `PurchaseRequestService` from `POST /api/orders/[orderId]/push-to-purchasing` |
| `OrderAllocationService` | `PUT /api/orders/[orderId]/items/[itemId]/allocations` |
| `OrderPricingService` | `GET /api/orders/[orderId]/selling-prices`; **also called directly from `src/app/dashboard/orders/[id]/page.tsx`** (a Server Component boundary calling the service with no route in between — see flag below) |
| `ProcurementOrderService` | `POST /api/orders/[orderId]/confirm` (composed into its transaction) |
| `PurchaseRequestService` | `POST /api/orders/[orderId]/push-to-purchasing` |
| `StockCheckService` | `POST /api/orders`, `PATCH /api/orders/[orderId]/items`, `POST /api/orders/[orderId]/recheck-stock` |
| `StockSyncService` | `POST /api/orders`, `POST /api/orders/[orderId]/recheck-stock`, `GET /api/products/search` |
| `SupplierRankingService` | `GET /api/suppliers/rank` |

**Flag — a boundary bypasses the route layer entirely:** `orders/[id]/page.tsx`
(a Server Component) imports `resolveSellingPricesForOrder` and
`resolveOrderTotals` from `OrderPricingService` and calls them directly at
render time, with no API route in between. This mirrors the earlier finding
in the boundary audit that the admin users list page reads Prisma directly.
It means the "Boundary → Route → Controller" chain is not universal in this
codebase — some Server Component boundaries call Controllers directly, and
some (`admin/users/page.tsx`) call entities (Prisma) directly, skipping the
Controller layer altogether. If the diagram wants to show real dependency
arrows rather than an idealized layering, both of these need direct
Boundary→Controller (or Boundary→Entity) edges rather than routing
everything through a Route/Controller stage.

### Should the API route layer appear on the diagram?

Two options, as requested — **recommendation given, but this is your call:**

**(a) Omit routes entirely.** Routes are infrastructure (HTTP method
dispatch, `requireRole` auth guard, Zod validation, JSON marshaling) with no
business logic of their own — every route file that has real behavior
delegates it to exactly one of the 9 services above (or, per the flag
above, to Prisma directly for a couple of the simplest CRUD cases like
`SupplierController`-shaped resources, which have no domain service at
all). A strict 3-layer diagram (Boundary/Control/Entity) has no natural slot
for "thin dispatcher with a role guard" — it's not a UI screen and it's not
business logic. Precedent: CLAUDE.md itself frames the domain services as
the Controllers, which is the premise of this whole audit.

**(b) Include routes as a thin pass-through Boundary layer**, positioned
between the page Boundary classes and the Controllers. If you want this,
here's a proposed grouping by resource (mirrors the resource groupings from
the earlier, now-superseded audit, since the *routes* didn't change — only
their classification did): `OrderRoutes`, `CommercialDocumentRoutes`,
`PurchaseRequestRoutes`, `ProcurementOrderRoutes`, `SupplierRoutes`,
`SupplierProductRoutes`, `ProductSearchRoutes`, `NotificationRoutes`,
`UserRoutes` — **9 classes**, one per resource, each stereotyped
`«boundary»` rather than `«control»` since they carry no logic of their own
(they're a network-transport boundary, conceptually adjacent to the UI
boundary rather than part of the business logic).

**My recommendation: (a), omit routes from the class diagram.** They add 9
boxes that are 1:1 with the existing Controller list in resource shape,
carry zero distinct business logic, and would visually suggest a 4-layer
architecture that doesn't match either CLAUDE.md's stated model or the two
flagged cases where a boundary calls a Controller/entity directly, skipping
the route entirely. A short annotation note on the diagram ("HTTP routes in
`src/app/api/` are thin dispatchers omitted from this diagram — see
`docs/controller-boundary-audit.md` Step 1 for the full route→service
mapping") preserves the traceability without adding boxes. But flagging
this explicitly as a judgment call, not a default I'm locking in — if your
advisor or rubric expects to literally see the route layer represented
(e.g., to demonstrate the app is a REST API), option (b) is a clean,
defensible fallback.

---

## STEP 4 — Totals

| Layer | Count |
|---|---|
| Controller (service-layer, proposed here) | 9 |
| Boundary (already audited) | 20 |
| Entity (already audited) | 21 |
| **Grand total** | **50** |

(Unchanged from the previous audit's grand total of 50 — this audit
reclassifies which 9 classes occupy the Controller slot, it doesn't add a
10th layer. If you choose Step 3 option (b) and add the 9 route-boundary
classes, the grand total becomes **59**.)
