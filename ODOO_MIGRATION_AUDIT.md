# HYDEL → Odoo Migration Audit

Read-only, code-verified ground truth as of **2026-08-05**, HEAD commit `1f8d971`
("number fix"). Written for a separate Claude project rebuilding this system in
Odoo, which only has an older CLAUDE.md frozen at "Day 5" (missing everything
from the ProcurementOrder / OrderItemAllocation / Market Investigation work
onward). This document supersedes that older copy — where it disagrees with
CLAUDE.md (current, in this repo) or the older doc set, that disagreement is
called out explicitly in §4, not silently resolved.

Everything below was verified by reading the actual source: `prisma/schema.prisma`
in full, all 9 files under `src/domain/services/`, all 29 `route.ts` files under
`src/app/api/`, `src/lib/rbac.ts`, `src/middleware.ts`, all 18 `page.tsx` files
under `src/app/dashboard/` (role guards), `package.json`, and `git log` (59 commits
total, all inspected). No file was modified.

---

## 1. Entities and fields (verified from schema.prisma)

### Enums

```
Role: SALES | PURCHASING_TEAM | ADMIN

OrderStatus: DRAFT | STOCK_CHECKED | AWAITING_PURCHASING | PURCHASING_CONFIRMED
           | PROPOSAL_SENT | PROFORMA_ISSUED | CLOSED
  ⚠ CLOSED is declared and defensively checked in gate conditions throughout
    the codebase, but NO code path anywhere sets status: "CLOSED". Verified by
    grepping every occurrence — all are comparisons/terminal-state array
    membership checks (e.g. `PROFORMA_TERMINAL = [...,"CLOSED"]`), never an
    assignment. Effectively unreachable/reserved in the current build.

ItemStatus: AVAILABLE | MISSING | PARTIAL | UNKNOWN
  UNKNOWN = productCode has no StockSnapshot row at all (not in Djawahir's
  catalog). MISSING = snapshot row exists with quantityInStock = 0. This
  distinction is load-bearing — see §2.

PurchaseRequestStatus: PENDING | IN_PROGRESS | RESOLVED | CONFIRMED_BY_SALES
                      | DISMISSED_BY_SALES
  RESOLVED was previously named INVESTIGATION_DONE; DISMISSED_BY_SALES was
  previously REJECTED (both renamed via clean ALTER TYPE migrations, per
  in-schema comments).

NotificationType: MISSING_ITEMS | STOCK_CONFIRMED | NEW_ASSIGNMENT | GENERIC
                 | NEW_PROCUREMENT_ORDER
  ⚠ 5 values, not 4. NEW_ASSIGNMENT has ZERO server-side call sites (grepped
  all of src/) — it's referenced only in the client-side notification-icon
  switch statement (NotificationsClient.tsx), never created by any service or
  route. Reserved/dead, like assignedToId on PurchaseRequest (see below).
  GENERIC likewise has no call site.

OrderConfirmationStatus: WORKING | CONFIRMED_BY_CLIENT | DISMISSED

ItemFoundStatus: FOUND | NOT_FOUND | PARTIAL
  Server-derived only (see §2 — Purchasing investigation submit), never
  accepted as client input.

SupplierTypeKind: IMPORTATEUR | FABRICANT | DISTRIBUTEUR | REVENDEUR

SupplierStatut: INTERESSANT | A_RAPPELER | A_VISITER | DEJA_AVANCE

AllocationSourceKind: STOCK | SUPPLIER
  Shared by OrderItemAllocation (Sales' working decision layer) and
  ProcurementOrderLine (Purchasing's frozen execution snapshot).
```

### Models — every field, exact type, nullability, default

**User**
| Field | Type | Notes |
|---|---|---|
| id | String @id @default(cuid()) | |
| email | String @unique | |
| name | String | |
| passwordHash | String | bcrypt, cost 10 |
| role | Role | set at creation, never editable after (enforced by UI + PATCH endpoint always requiring `role` in payload — see §3) |
| isActive | Boolean @default(true) | checked in NextAuth `authorize()`; deactivated users can't sign in |
| createdAt | DateTime @default(now()) | |

Back-relations: ordersCreated, ordersConfirmed, stockChecks, suppliersCreated,
purchaseRequests (as requester), assignedRequests (as assignee — see PR note
below), notifications, proformasGenerated, proposalsGenerated,
procurementOrdersCompleted.

**ClientOrder**
| Field | Type | Notes |
|---|---|---|
| id | String @id @default(cuid()) | |
| clientName | String | |
| clientEmail | String? | |
| clientPhone | String? | validated server-side as Algerian phone format (`isValidAlgerianPhone`) at creation only |
| status | OrderStatus @default(DRAFT) | workflow-position axis |
| createdById | String → User | |
| createdAt | DateTime @default(now()) | |
| updatedAt | DateTime @updatedAt | |
| deletedAt | DateTime? | soft delete |
| salesInternalNote | String? | TYPE-1 note |
| salesToPurchasingNote | String? | TYPE-2 note, per-order, one-shot (frozen on first push) |
| pushFrozenAt | DateTime? | set on first push |
| confirmationStatus | OrderConfirmationStatus @default(WORKING) | deal-lifecycle axis |
| confirmedAt | DateTime? | also cleared to null by the reopen endpoint — see §4 |
| confirmedById | String? → User | |

Back-relations: items, stockChecks, purchaseRequests, proposal (1:1
CommercialProposal), proforma (1:1 ProformaInvoice), procurementOrder (1:1
ProcurementOrder).

**OrderItem**
| Field | Type | Notes |
|---|---|---|
| id | String @id @default(cuid()) | |
| orderId | String → ClientOrder (CASCADE) | |
| productCode | String | free text if not matched in StockSnapshot — see §2 ranking fallback |
| productName | String | |
| quantityRequested | Int | |
| quantityAvailable | Int @default(0) | non-nullable; UNKNOWN rows show 0 (status enum is the real discriminator, not this field) |
| unitPrice | Decimal? @db.Decimal(12,2) | cost price from Djawahir; cleared to null on UNKNOWN |
| sellingPrice | Decimal? @db.Decimal(12,2) | **⚠ not documented in current CLAUDE.md at all.** What HYDEL charges the client (F5.5). Distinct axis from unitPrice (cost). Set via dedicated PATCH endpoint. |
| status | ItemStatus @default(MISSING) | |
| salesInternalNote | String? | TYPE-1, editable even on pushed items |
| salesToPurchasingNote | String? | TYPE-2, frozen at push |
| pushedToPurchasingAt | DateTime? | freeze marker |
| previousStatus | ItemStatus? | for re-check change-detection |

Back-relation: allocations (OrderItemAllocation[]).

**OrderItemAllocation** — F5.5 Sales-side sourcing decision. CLAUDE.md
references this model by name but never gives its shape; full shape below.
| Field | Type | Notes |
|---|---|---|
| id | String @id @default(cuid()) | |
| orderItemId | String → OrderItem (CASCADE) | |
| sourceKind | AllocationSourceKind | STOCK or SUPPLIER |
| supplierId | String? → Supplier | null iff sourceKind = STOCK; enforced in service code, not a DB constraint |
| quantity | Int | must be > 0 (service-level validation) |
| unitPrice | Decimal @db.Decimal(12,2) | must be >= 0 |
| createdAt | DateTime @default(now()) | |
| updatedAt | DateTime @updatedAt | |

Indexes: [orderItemId], [supplierId]. Multiple rows per OrderItem support
mixed sourcing (e.g. 5 units from stock + 3 from Supplier X). Written only via
`OrderAllocationService.replaceAllocationsForItem` — full delete+recreate per
item, transactional.

**StockCheckSession** (audit log)
id, csvFileName, uploadedById → User, orderId? → ClientOrder, processedAt
@default(now()), rowsProcessed Int @default(0).

**StockSnapshot** (Djawahir mirror, one writer)
productCode String @id, productName String, quantityInStock Int,
unitPrice Decimal? @db.Decimal(12,2), lastUpdatedAt DateTime @updatedAt.

**Supplier**
| Field | Type | Notes |
|---|---|---|
| id, name, contactEmail?, contactPhone? | | base fields |
| paymentFlexibilityScore | Float @default(2.5) | criterion 1, weight 0.40 |
| availabilityScore | Float @default(2.5) | criterion 2, weight 0.30 |
| customerServiceScore | Float @default(2.5) | criterion 4, weight 0.10 |
| createdById → User, createdAt, deletedAt? | | soft delete |
| wilaya, address, responsable, website, facebook, ouedkniss, fax | String? | V2 fields |
| dateAppel, dateMission | DateTime? | V2 CRM fields |
| lastComment, commentHistory | String? | V2 CRM fields |
| workedWithBefore | Boolean @default(false) | UI metadata only — NOT folded into ranking score (confirmed in SupplierRankingService, see §2) |

Back-relations: products (SupplierProduct[]), purchaseRequestItemSuppliers,
phones, types, statuts, brandCoverage, categoryCoverage, allocations
(OrderItemAllocation[]), procurementOrderLines.

**SupplierProduct**
id, supplierId → Supplier (CASCADE), productCode, productName,
unitPrice Decimal @db.Decimal(12,2) (criterion 3, non-nullable),
deliveryTimeDays Int @default(7),
**priceDate DateTime?** — ⚠ not in current CLAUDE.md's Supplier V2 field list
(added later, migration `20260522155542_add_supplier_product_price_date`);
"when this price was quoted/confirmed by supplier",
updatedAt DateTime @updatedAt. Index: [productCode].

**PurchaseRequest**
id, orderId → ClientOrder, requestedById → User ("RequestCreator"),
assignedToId? → User ("RequestAssignee") — ⚠ **schema comment says "reserved
for a future 'Purchasing claimed' transition; currently always null."**
Verified: no route ever writes `assignedToId`. status PurchaseRequestStatus
@default(PENDING), createdAt, **confirmedAt DateTime?** — ⚠ schema comment
confirms this is unused/redundant with investigationDoneAt, "slated for
removal", purchasingOrderNote String?, investigationDoneAt DateTime?.

**PurchaseRequestItem**
id, purchaseRequestId → PurchaseRequest (CASCADE), productCode, productName,
quantityNeeded Int, foundStatus ItemFoundStatus? (server-derived, see §2),
purchasingNote String?.

**PurchaseRequestItemSupplier** — multi-supplier per PR item
| Field | Type | Notes |
|---|---|---|
| id | String @id | |
| purchaseRequestItemId | → PurchaseRequestItem (CASCADE) | |
| supplierId | → Supplier | |
| confirmedPrice | Decimal @db.Decimal(12,2) | required, > 0 |
| confirmedQuantity | Int | required, > 0 |
| confirmedPriceValidUntil | DateTime? | **⚠ DRIFT — current CLAUDE.md's Purchasing Investigation Flow section calls this field `confirmedDeliveryDays` (an Int, "delivery days"). It was renamed to `confirmedPriceValidUntil` (a DateTime, "how long this price is valid") by migration `20260518120000_rename_delivery_days_to_price_valid_until`. The field's MEANING changed, not just its name — CLAUDE.md's field name/semantics here are stale. See §4.** |
| supplierNote | String? | |
| createdAt | DateTime @default(now()) | |

Indexes: [purchaseRequestItemId], [supplierId].

**Notification**
id, recipientId → User, type NotificationType, message String, linkUrl String?,
isRead Boolean @default(false), createdAt. Index: [recipientId, isRead].

**CommercialProposal** (Bon d'Achat)
id, orderId String @unique → ClientOrder, generatedById → User, notes String?,
validUntil DateTime? (always null in practice — Bon d'Achat has no expiry by
design), pdfPath String?, createdAt. No taxRate field (HT-only by omission).

**ProformaInvoice**
id, orderId String @unique, generatedById → User, invoiceNumber String @unique
(format `HYD-FP-NNNNNN/MM/YYYY`), taxRate Decimal @db.Decimal(5,2) @default(19.00)
— ⚠ stored as **0** at generation time regardless of the 19.00 schema default
(see §2, commercial-document route always writes `new Prisma.Decimal(0)`),
totalHT Decimal @db.Decimal(12,2), totalTTC Decimal @db.Decimal(12,2) (always
equals totalHT in current code), pdfPath String?, createdAt.

**SupplierPhone**: id, supplierId (CASCADE), label String, number String. Index: [supplierId].

**SupplierTypeAssignment**: id, supplierId (CASCADE), type SupplierTypeKind. Unique [supplierId, type].

**SupplierStatutAssignment**: id, supplierId (CASCADE), statut SupplierStatut. Unique [supplierId, statut].

**SupplierBrandCoverage**: id, supplierId (CASCADE), family String, brandNames String (free text, e.g. "GRUNDFOS, WILO"). Unique [supplierId, family].

**SupplierCategoryCoverage**: id, supplierId (CASCADE), category String, subCategory String. Unique [supplierId, category, subCategory]. Indexes: [supplierId], [category, subCategory].

**ProcurementOrder** — full shape (CLAUDE.md references it but the field-level
detail below is the verified current state)
| Field | Type | Notes |
|---|---|---|
| id | String @id | |
| orderId | String @unique → ClientOrder | one PO per order |
| isCompleted | Boolean @default(false) | only lifecycle field — no enum |
| completedAt | DateTime? | |
| completedById | String? → User | |
| createdAt | DateTime @default(now()) | |

Index: [isCompleted]. Back-relation: lines (ProcurementOrderLine[]).

**ProcurementOrderLine**
| Field | Type | Notes |
|---|---|---|
| id | String @id | |
| procurementOrderId | → ProcurementOrder (CASCADE) | |
| productCode, productName | String | snapshotted from OrderItem at confirm time |
| sourceKind | AllocationSourceKind | |
| supplierId | String? → Supplier | null iff STOCK |
| supplierNameSnapshot | String? | denormalized — survives supplier soft-delete |
| quantity | Int | |
| unitPrice | Decimal @db.Decimal(12,2) | |
| totalPrice | Decimal @db.Decimal(12,2) | pre-computed `unitPrice.mul(quantity)`, Decimal arithmetic (no float drift) |
| createdAt | DateTime @default(now()) | |

Index: [procurementOrderId].

---

## 2. Business rules and workflows (verified from actual service/route code)

### Stock classification (`StockCheckService.checkOrder`)
Pure function `classifyItem(quantityRequested, quantityInStock)`:
- `quantityInStock === null/undefined` (no StockSnapshot row) → **UNKNOWN**, quantityAvailable=0, unitPrice forced to `null`
- `quantityInStock === 0` → **MISSING**, quantityAvailable=0
- `0 < quantityInStock < quantityRequested` → **PARTIAL**, quantityAvailable=quantityInStock
- `quantityInStock >= quantityRequested` → **AVAILABLE**, quantityAvailable=quantityInStock

Runs only on items where `pushedToPurchasingAt IS NULL` (pushed items are
frozen — re-running never touches them). Captures `previousStatus` before
overwriting. Always ends with order.status = `STOCK_CHECKED` (never sets
`AWAITING_PURCHASING` — that only happens on push). All writes (item updates +
order status + `StockCheckSession` audit row) happen inside one
`prisma.$transaction`. **Never creates a PurchaseRequest and never sends a
notification** — by design, classification and "informing Purchasing" are
deliberately separate actions (documented use-case-diagram correction from
early in the project).

`PATCH /api/orders/[orderId]/items` (item edit) **duplicates this
classification logic inline** rather than calling `StockCheckService.checkOrder`
— confirmed in code, with an explicit comment citing the reason: `checkOrder`
iterates ALL items and would overwrite frozen pushed-item classifications; a
`where` filter isn't there yet. Two independent copies of the same rule exist
in the codebase today. (CLAUDE.md already flags this as a known deferred
refactor — not new drift, just confirming it's still true.)

### Djawahir sync (`StockSyncService.syncFromDjawahir`)
Reads `DJAWAHIR_CSV_PATH`, parses with papaparse, upserts every row into
`StockSnapshot`. **mtime-cached**: if the file's mtime hasn't changed since
last sync, the entire parse+upsert is skipped (in-memory module-level cache,
resets on process restart / dev-mode hot-reload). Never decrements stock.
Called from: order creation, re-check-stock, `/api/products/search` (Sales
product combobox) — always wrapped in try/catch by the caller (bulkhead);
sync failure is logged and swallowed, never propagated.

### Push to Purchasing (`PurchaseRequestService.pushItemsToPurchasing`)
Manual, Sales-triggered. Validates: order exists, not soft-deleted,
`confirmationStatus === WORKING`, every itemId belongs to the order and is not
already pushed. Then, in one transaction:
1. Find-or-create the order's open `PurchaseRequest` (status PENDING/IN_PROGRESS)
2. **First push only**: freeze `salesToPurchasingNote` (per-order) +
   `pushFrozenAt`, set order status to `AWAITING_PURCHASING`
3. **Subsequent pushes**: never touch the frozen per-order note; only nudge
   order status to `AWAITING_PURCHASING` if it had somehow drifted away
4. Per item: set `pushedToPurchasingAt` + freeze `salesToPurchasingNote`
   (per-item), create a matching `PurchaseRequestItem` with
   `quantityNeeded = quantityRequested` (⚠ note: NOT
   `quantityRequested - quantityAvailable` as older docs may say — verified
   directly in code, it's the full requested quantity, not a delta)
5. Outside the transaction (bulkhead): notify all `PURCHASING_TEAM` with type
   `MISSING_ITEMS`, `linkUrl: /dashboard/market-investigation/{prId}`.
   Notification failure is caught/logged, never rolls back the push.

### Supplier ranking (`SupplierRankingService.rankSuppliersFor`) — DEFENSE-CRITICAL, unmodifiable file
Weighted multi-criteria scoring, weights hardcoded in `DEFAULT_CRITERIA`:
`paymentFlexibilityWeight=0.4, availabilityWeight=0.3, priceWeight=0.2, customerServiceWeight=0.1`.
Query matches `SupplierProduct` where `productCode === input OR productName
(case-insensitive) === input`, excluding soft-deleted suppliers at the query
level (keeps price-normalization range honest). **The name-fallback exists
because Sales' free-text product entry stores the typed string as BOTH
productCode and productName when no StockSnapshot match is found** — this
string then becomes the PurchaseRequestItem.productCode too, so ranking must
match on name to surface real suppliers for those items.

Price scoring: `computePriceScore(price, allPrices)` — min-max normalize
against the *competing offers for that productCode only* (not global), scale
to 0-5 (cheapest=5, priciest=0). If `min === max` (single offer, or all
offers identically priced) → neutral `1.0`, not 0 or 5.

Ranking: `rawScore = Σ(weight_i × score_i)`, sorted descending, ranks assigned
with **competition ranking** semantics (ties share a rank; the next rank after
a tie skips the consumed slots — e.g. 1,2,2,4). `workedWithBefore` is
confirmed NOT part of `rawScore` — display-only, enriched onto the response by
the calling route (`/api/suppliers/rank`), not the service itself.

### Purchasing investigation submit (`POST /api/purchase-requests/[prId]/submit`)
Validates PR is PENDING/IN_PROGRESS, order is still WORKING, every payload
item id belongs to the PR, and payload covers exactly the PR's full item set
(rejects partial submissions — count mismatch is a 400). Then in one
transaction, per item:
- **`foundStatus` is server-derived, never client-supplied**: 0 suppliers →
  `NOT_FOUND`; `Σ confirmedQuantity >= quantityNeeded` → `FOUND`; otherwise
  `PARTIAL`. This guarantees the status can never disagree with the actual
  supplier data.
- Freezes `purchasingNote`, wipes and recreates all
  `PurchaseRequestItemSupplier` rows for that item (full replace, not diff).

Then: PR → `RESOLVED` + `investigationDoneAt` set, order → `PURCHASING_CONFIRMED`.
Outside the transaction (bulkhead): notify the order's original creator, type
`STOCK_CONFIRMED`, `linkUrl: /dashboard/orders/{orderId}`.

### Confirm / Dismiss cascade
Both `POST /api/orders/[orderId]/confirm` and `.../dismiss`: requireRole(SALES
or ADMIN); SALES restricted to orders they created (403 otherwise, checked
directly in the route, not just rbac); requires `confirmationStatus === WORKING`.
Transaction: flip confirmationStatus + set confirmedAt/confirmedById, then
find any open PR (PENDING/IN_PROGRESS) and close it to `CONFIRMED_BY_SALES` or
`DISMISSED_BY_SALES` respectively, setting `investigationDoneAt` on the PR
either way (both terminal transitions get a consistent timestamp field).
PRs already terminal (RESOLVED, or already cascaded) are untouched.

**Confirm only** — inside the same transaction — additionally calls
`ProcurementOrderService.generateFromConfirmedOrder(orderId, tx)`: guards
against a duplicate PO (`orderId` is `@unique`; explicit findUnique check
first for a clearer error path than relying on the P2002 constraint), reads
ALL `OrderItemAllocation` rows for the order (both STOCK and SUPPLIER kinds —
Purchasing sees the *full* sourcing picture, not just the supplier portion),
snapshots each into a `ProcurementOrderLine` with `totalPrice = unitPrice.mul(quantity)`
(Decimal arithmetic, no float drift), and `supplierNameSnapshot` captured at
snapshot time so it survives a later supplier soft-delete. Returns `null` (no
PO created) if there are zero allocations — this is a valid state, not an
error. If a PO WAS created, a `NEW_PROCUREMENT_ORDER` notification fires to
all PURCHASING_TEAM outside the transaction (bulkhead — failure never rolls
back the already-confirmed order). Dismiss never generates a PO.

### ⚠ Reopen (undocumented in current CLAUDE.md — see §4)
`POST /api/admin/orders/[orderId]/reopen`, ADMIN-only. Reverts a
CONFIRMED_BY_CLIENT or DISMISSED order back to WORKING (clears confirmedAt/
confirmedById too). Cascade: any PR in CONFIRMED_BY_SALES or
DISMISSED_BY_SALES reverts to IN_PROGRESS (investigationDoneAt cleared to
null). PRs that reached RESOLVED on their own (i.e. Purchasing genuinely
finished the investigation before confirm/dismiss happened) **stay RESOLVED**
— only cascade-closed PRs are reverted. 400 if the order is already WORKING.
No notification fires. **This is a direct, working exception to the
"immutable once closed" invariant** stated elsewhere.

### Commercial document generation
Gate is **`confirmationStatus` only** — `WORKING` or `CONFIRMED_BY_CLIENT` are
both allowed (confirmed as literally true in code: comment explicitly says
"`OrderStatus` is intentionally NOT consulted here"); `DISMISSED` is blocked
with a 400. `OrderStatus` is nudged forward (`PROPOSAL_SENT` /
`PROFORMA_ISSUED`) as an audit trail only, **forward-only** (checked against a
`_TERMINAL` array before writing, so re-generating never regresses the
status), and this nudge happens **even for non-WORKING orders** — the code
comment states this is deliberately safe because nothing downstream reads
`OrderStatus` past the WORKING phase.

Proforma is always persisted with `taxRate = Decimal(0)` and
`totalTTC = totalHT` regardless of the schema's `@default(19.00)` — the
default only applies if a row is created without specifying taxRate, which
never happens in the actual code path (HT-only by construction, matching
HYDEL's reference document). Both document types use `upsert` keyed on
`orderId` — regenerating updates the existing row (idempotent), including a
refreshed `createdAt` on the proposal branch.

### Unit price / selling price resolution (`OrderPricingService`) — layered fallback
Two independent fallback chains exist, verified in code:

**Cost-price chain** (`resolveUnitPriceWithAllocations` /
`resolveUnitPricesForOrderWithAllocations`):
1. OrderItemAllocation weighted average (if any allocation rows exist and sum qty > 0)
2. `OrderItem.unitPrice` (Djawahir stock price)
3. Weighted average of `PurchaseRequestItemSupplier.confirmedPrice × confirmedQuantity` across all PRs for the order, grouped by productCode
4. `null`

**Selling-price chain** (`resolveSellingPricesForOrder`, used for document
pre-fill) — different priority order, confirmed in code:
1. `OrderItem.sellingPrice` (Sales-decided client price — the actual "what we charge")
2. `OrderItem.unitPrice` (Djawahir cost, used as a cost-proxy stand-in only when no selling price is set yet)
3. Allocation weighted average (cost proxy)
4. PR supplier weighted average (cost proxy)
5. `null`

`resolveOrderTotals` (order-level cost/selling/margin aggregate): only items
with `sellingPrice > 0` AND a resolvable allocation weighted-average
contribute; margin = `(totalSelling - totalCost) / totalSelling × 100`,
rounded to 1 decimal. Returns "no contributors" shape (all nulls,
itemsContributing=0) if nothing qualifies — this is a normal, expected state
for orders that haven't reached the allocation/pricing stage, not an error.

### Notifications (`NotificationService`)
Simple Façade: `notifyUser` (existence-checks the recipient first, throws a
domain error rather than surfacing a raw FK violation), `notifyRole` (queries
`isActive: true` users of that role; empty result set is valid, returns `[]`,
never throws). Both are Promise.all-based inserts — no batching, acceptable
at current user-count scale per an inline comment.

### Document numbering (`DocumentNumberService`)
Format `HYD-{BA|FP}-{seq6}/{MM}/{YYYY}`. Proposal sequence resets **monthly**
(counts existing rows since start of current month). Proforma sequence is
scoped by scanning existing `invoiceNumber` suffixes for the current
month/year and taking `max+1` (not a simple count — tolerant of gaps from
deleted rows, though nothing in the codebase deletes ProformaInvoice rows).
**Confirmed racy under concurrency** (count+1 pattern) — explicitly flagged
in the file's own comment as acceptable only because Sales generates one
document at a time in practice; a real sequence/`nextval()` would be needed
for concurrent-safe numbering.

---

## 3. Roles and permissions (verified from rbac.ts/middleware.ts + every route/page)

Two-layer defense-in-depth, confirmed in code:
- **`src/middleware.ts`** — perimeter guard, matches `/dashboard/:path*` only.
  Delegates to `next-auth/middleware`'s default export. Authentication only
  (logged in / not). Does not touch `/api/*` at all — API routes rely
  entirely on layer 2.
- **`src/lib/rbac.ts`** — `getCurrentUser()`, `requireAuth()` (redirects to
  `/login` if not authenticated), `requireRole(allowedRoles)` (redirects to
  `/dashboard` if authenticated but wrong role; used in both pages and API
  routes — in API routes this redirect behavior still applies since it's the
  same function, not a distinct 403 helper).

Exact per-page role gates (grepped from every `page.tsx` under `src/app/dashboard`):

| Role(s) required | Pages |
|---|---|
| `requireAuth()` only (any authenticated user, role-conditional content inside) | `/dashboard` (home), `/dashboard/orders`, `/dashboard/orders/[id]`, `/dashboard/orders/history`, `/dashboard/notifications` |
| `["SALES","ADMIN"]` | `/dashboard/orders/new` |
| `["PURCHASING_TEAM","ADMIN"]` | `/dashboard/market-investigation`, `/dashboard/market-investigation/[prId]`, `/dashboard/market-investigation/history`, `/dashboard/purchase-requests`, `/dashboard/purchase-requests/[poId]`, `/dashboard/purchase-requests/history`, `/dashboard/suppliers`, `/dashboard/suppliers/new`, `/dashboard/suppliers/[supplierId]/edit`, `/dashboard/suppliers/products` |
| `["ADMIN"]` | `/dashboard/admin/users`, `/dashboard/admin/users/new`, `/dashboard/admin/users/[userId]/edit` |

Within the `requireAuth()`-only pages, role-conditional logic confirmed in code:
- `/dashboard/orders`: `where` clause adds `createdById: user.id` **iff**
  `user.role === "SALES"` — PURCHASING_TEAM/ADMIN see all orders unfiltered.
  `canCreate = role === SALES || role === ADMIN`.
- `/dashboard/orders/[id]`: `if (user.role === "SALES" && order.createdById !== user.id) notFound()` — SALES gets a 404 (not 403) on someone else's order, confirmed literally in code.
- `/dashboard/notifications`: ADMIN sees all notifications (optional `recipientId` query-param filter from a dropdown); SALES/PURCHASING_TEAM see only `recipientId: user.id`, hardcoded, no filter override possible.

Every mutating API route re-checks role/ownership independently of the page
layer (confirmed by reading all 29 route files) — e.g. `confirm`/`dismiss`/
`push-to-purchasing`/`recheck-stock`/`items` PATCH all independently verify
`user.role === "SALES" && order.createdById !== user.id → 403`, even though
the page already gates access. This ownership check is NOT centralized in
`rbac.ts` — it's duplicated per-route as inline `if` statements.

Special-case permission rules confirmed in code:
- **Self-deactivation lockout**: `POST /api/admin/users/[userId]/toggle-active`
  rejects (400) an admin deactivating their own account; reactivating self is
  allowed. No check prevents an admin from being the *only* active admin
  otherwise (i.e. admin A can deactivate admin B even if B is the last other
  admin).
- **Notification mark-as-read ownership**: `POST /api/notifications/[id]/read`
  returns 403 if `recipientId !== session.user.id` — enforced even for ADMIN,
  confirmed in code (matches the UI hiding the button for admin's god-mode view).
- **Role is immutable after user creation**: `PATCH /api/admin/users/[userId]`
  schema requires `role` in every payload (`z.enum(ROLES)`, not `.optional()`)
  — but nothing prevents the CALLER from sending a different role than the
  user currently has; the UI simply never offers a role-change control. This
  is a UI-level constraint, not a server-enforced one — worth flagging for
  Odoo since "role set at creation, not editable" is described as a hard rule
  in CLAUDE.md's prose but the API technically accepts a role change if called
  directly.
- **ADMIN bypasses SALES ownership restrictions everywhere** (`user.role === "SALES" && ...` guards never fire for ADMIN — ADMIN can act on any order).
- **ADMIN-only reopen escape hatch** — see §2 and §4.

---

## 4. Drift log

One line each: what CLAUDE.md/docs say → what the code actually does → which wins.

1. **PurchaseRequestItemSupplier per-supplier field name/meaning.** CLAUDE.md's
   Purchasing Investigation Flow section says the per-supplier fields are
   `confirmedPrice / confirmedQuantity / confirmedDeliveryDays / supplierNote`.
   Code has `confirmedPriceValidUntil DateTime?` instead of
   `confirmedDeliveryDays` (renamed by migration
   `20260518120000_rename_delivery_days_to_price_valid_until` — not just a
   rename, the semantic changed from "how many days to deliver" to "how long
   this price quote stays valid"). **Code wins** — this is current schema and
   confirmed used as a date by the submit route (`confirmedPriceValidUntil:
   s.confirmedPriceValidUntil ?? null`, a `z.coerce.date()`).

2. **`OrderItem.sellingPrice` (F5.5) is entirely absent from CLAUDE.md.**
   Client-facing price, distinct from cost (`unitPrice`), with its own PATCH
   endpoint, its own resolution-priority chain in `OrderPricingService`, and
   its own order-level margin aggregate (`resolveOrderTotals`). **Code wins**
   — this is a real, actively-used axis with no doc coverage at all.

3. **`SupplierProduct.priceDate` is absent from CLAUDE.md's Supplier Directory
   V2 field list.** Added later (migration
   `20260522155542_add_supplier_product_price_date`), surfaced in the
   ranking-enrichment route, the Catalog page, and the PR investigation
   supplier picker. **Code wins.**

4. **`NotificationType` has 5 values, CLAUDE.md's "Notification types (4)"
   section lists only 4** (missing `NEW_ASSIGNMENT`). **Code wins on the enum
   shape**, but note `NEW_ASSIGNMENT` has zero server call sites — it's
   effectively vestigial/reserved, same status as `GENERIC`. Worth treating as
   "not yet a real workflow" rather than a feature to port as-is.

5. **`OrderStatus.CLOSED` is declared and defensively checked everywhere but
   never assigned anywhere in the codebase.** CLAUDE.md lists it as a normal
   part of the 7-value lifecycle without flagging this. Not a contradiction
   per se, but worth noting for Odoo: if CLOSED is meant to be a real terminal
   state, the transition that sets it doesn't exist yet in this codebase —
   don't assume its trigger condition from the enum name alone.

6. **`/api/admin/orders/[orderId]/reopen` is completely undocumented in
   current CLAUDE.md**, which repeatedly and explicitly states "Once
   confirmationStatus is CONFIRMED_BY_CLIENT or DISMISSED, the order is
   IMMUTABLE" with no exception carve-out for this endpoint (only commercial
   document generation is called out as an exception). The endpoint is real,
   ADMIN-only, and does exactly what its name says (see §2). **Code wins** —
   this is a genuine, working admin escape hatch that the documentation's
   "immutable" framing doesn't acknowledge. This is the single most important
   correction for anyone reading only CLAUDE.md's prose.

7. **i18n (next-intl, EN/FR cookie-based locale switching) is entirely
   undocumented.** Confirmed via `package.json` (`next-intl` dependency) and
   9+ commits (`776db38` "next-intl cookie-based setup", 2026-07-09, through
   `9911117`, all dated around 2026-07-09) that translate the sidebar,
   order-detail, order-modals, market-investigation, and New Order form
   surfaces into EN+FR. **Code wins** — this is a real, shipped
   cross-cutting UI feature CLAUDE.md never mentions once.

8. **Dark mode / theming is entirely undocumented.** `next-themes` dependency,
   4-stage commit sequence (`7378c97`, `2bc345f`, both 2026-07-09) remapping
   hardcoded neutrals to semantic tokens and adding HYDEL brand colors for
   dark theme. **Code wins.**

9. **CLAUDE.md's "UI components in use" section states "`cmdk` and `xlsx` are
   the only npm deps added beyond standard shadcn."** Actual `package.json`
   dependencies also include `next-intl`, `next-themes`, and `sonner` (toast
   library) — none of which are `cmdk`/`xlsx`. **Code wins** — this claim is
   stale regardless of which of those three came bundled with a shadcn
   component add vs. were deliberately chosen.

10. **Commit-message / narrative chronology does not match actual commit
    dates.** The single commit `7c90ae5` (dated **2026-05-22**, message "feat:
    add priceDate to SupplierProduct + UI surfaces") is, by diff inspection,
    the commit that actually introduced the entire ProcurementOrder /
    OrderItemAllocation / Market-Investigation-rename feature set (the
    migration, `ProcurementOrderService.ts`, both `/purchase-requests` and
    `/market-investigation` route trees, the undocumented `reopen` endpoint,
    the `allocations`/`selling-price`/`selling-prices` endpoints, and a
    134-line CLAUDE.md rewrite) — none of which its commit message mentions.
    This commit **chronologically precedes** the two commits literally titled
    "Day 5: Supplier Directory V2 + commercial documents" (`c6d45d9`
    2026-07-12, `5c3c706` 2026-07-15) by nearly two months, and precedes the
    i18n/dark-mode work (2026-07-09) too. **Practical implication for the
    Odoo project:** don't infer feature landing order from CLAUDE.md's "Day
    N" / "Session N" narrative labels — they don't correspond to strict
    chronological session order in this repo's actual git history. Trust
    commit dates and diff contents over commit-message framing.

11. **`docs/*.md` files are not functional specs.** No `Specifications.txt` or
    "Cahier des Charges" file exists anywhere in this repo (grepped the whole
    root). The `docs/` folder instead holds 8 files that are the student's own
    prior **architecture self-audits** (`class-diagram-audit.md`,
    `controller-boundary-audit.md`, `visibility-audit.md`, etc.) — read-only
    verification exercises checking code against a UML class diagram /
    controller-layer model, not a source of new functional requirements. One
    concrete fact worth carrying forward from `visibility-audit.md`: **zero
    hand-written OOP classes exist anywhere in `src/`** — every entity is a
    Prisma-generated type manipulated by plain exported functions; all
    "visibility" (`private`/`public`) on the class diagrams in those docs is
    asserted by UML convention only, not sourced from any real access
    modifier in code. Relevant to Odoo only in that there is no OOP
    class-per-entity structure to mirror — the domain logic lives entirely in
    the `src/domain/services/*` function modules described in §2.

No other functional-requirement-vs-implementation deviations were found in
the `docs/` files — they audit structural/architectural claims (boundary
placement, controller-method signatures), not business rules, and their
scope doesn't overlap with what CLAUDE.md documents as workflow.

---

## 5. Tech-stack-specific vs domain-portable

### Domain-portable (carry the RULE, not the code, into Odoo)
- The three independent order axes: workflow position (`OrderStatus`), deal
  lifecycle (`OrderConfirmationStatus`), and per-item push/investigation
  state — modeled as three separate fields/state machines, not one
  overloaded status. Odoo equivalent: likely three separate state fields or
  a state field + two boolean/date flags, not a single `state` selection.
- UNKNOWN vs MISSING as genuinely distinct classification outcomes (product
  doesn't exist in the stock system at all, vs. exists with zero quantity) —
  a real domain distinction, not a UI nuance.
  See §2 for the exact classification decision tree.
- The one-shot-per-order note freezing rule (per-order Sales→Purchasing note
  frozen on FIRST push only; per-item notes frozen per push batch).
- The cascade rule: order terminal event closes any open PR, with THREE
  distinct terminal reasons preserved (naturally resolved vs.
  cascaded-from-confirm vs. cascaded-from-dismiss) rather than one generic
  "closed" state — this is an audit-trail design decision, portable as a
  requirement regardless of what Odoo model represents a PR.
- `foundStatus` being server-derived from supplier quantity sums rather than
  user-entered — a validation invariant, not an implementation detail.
- The weighted multi-criteria supplier ranking formula (weights 0.40 / 0.30 /
  0.20 / 0.10, price min-max normalized per-productCode not globally, tie
  handling via competition ranking) — this is pure business logic, fully
  reimplementable in any stack. `workedWithBefore` NOT feeding into the score
  is a deliberate v1 scope decision, also portable as "don't do this yet."
  Weights are a Strategy-pattern implementation detail (hardcoded constant vs.
  admin-editable) — the ratios themselves are the portable part.
  See §2 for the exact formula and edge cases.
- The Memento-style snapshot semantics of ProcurementOrder: it freezes
  allocation data (including a denormalized supplier-name snapshot) at
  confirm time so the execution checklist survives later changes to the
  source data (e.g. supplier soft-delete). The "why" (Purchasing needs a
  stable checklist, not a live view) is portable; Prisma's specific
  `supplierNameSnapshot` column is not.
  See §1/§2 for full field shape and generation rule.
- The two-layer authorization model as a REQUIREMENT (perimeter
  authentication check + per-action authorization check, both independently
  enforced) is portable even though `middleware.ts` + `rbac.ts` as files are
  not. Same for the pattern of routes re-checking ownership independently of
  page-level gating — a defense-in-depth requirement, not a Next.js quirk.
- The reopen endpoint's asymmetric PR-revert rule (only cascade-closed PRs
  revert; naturally-RESOLVED PRs stay RESOLVED) is a real business rule about
  what "undo" means here, not implementation detail. See §2/§4 item 6 — and
  note this entire admin capability needs a conscious decision either way
  for Odoo, since it's undocumented but real and currently in production use.
- The document-numbering format and its monthly-reset behavior for Bon
  d'Achat vs. gap-tolerant max-scan for Proforma are business rules (what the
  number means to HYDEL and their client-facing paperwork), independent of
  the specific racy `count+1` implementation flagged as a known limitation.
- HT-only commercial documents (no IVA breakdown, `totalTTC = totalHT`) is a
  confirmed business requirement (matched against HYDEL's actual reference
  document per the code comment), not a shortcut — port the rule, not just
  the zero-tax-rate workaround.

### Tech-stack-specific (Next.js/Prisma/React implementation detail — do not try to mirror structurally in Odoo)
- Every file path under `src/app/**` (Next.js App Router convention),
  `route.ts` naming, and the specific REST-ish endpoint shapes
  (`PATCH .../sales-note`, `PUT .../allocations`, etc.) — these exist because
  of Next.js routing conventions, not because the domain requires exactly
  these HTTP verbs/paths. Odoo's controller/RPC conventions differ entirely.
- `prisma/migrations/*` folder mechanics, migration naming timestamps, the
  "hand-edit ALTER TYPE RENAME VALUE instead of DROP+RECREATE" policy — pure
  Prisma/Postgres tooling concerns.
- The `requireRole()` / `requireAuth()` function *names and call signatures* —
  the two-layer AUTHORIZATION MODEL is portable (see above) but this exact
  API is NextAuth-session-shaped.
- Zod schema definitions in every route (`SupplierCreateSchema`, etc.) — these
  encode the same validation rules Odoo would need, but as TypeScript/Zod
  syntax specifically; the individual field constraints (max lengths, enum
  membership, positive-number checks) are worth carrying as validation RULES,
  not as Zod code.
- `@react-pdf/renderer`-based PDF generation, the specific
  `CommercialDocumentPDF` component, and the HT-only DOM/layout structure of
  the two document types — Odoo has its own report-engine (QWeb) for this;
  only the content/number-format/gating rules from §2 are portable, not the
  rendering pipeline.
- Decimal-vs-Number arithmetic boundary (`Prisma.Decimal.mul()` on server,
  plain `Number()` at UI render) — a Prisma/JS precision workaround; Odoo's
  ORM has its own decimal-field precision handling, this specific boundary
  doesn't need to exist there.
- next-intl cookie-based locale switching and next-themes dark-mode
  implementation (§4 items 7-8) — real shipped features worth knowing exist,
  but Odoo has its own i18n (`.po` files, user `lang` field) and theming
  systems; nothing about *how* HYDEL did it in Next.js transfers.
- The mtime-based sync-skip cache in `StockSyncService` (in-memory,
  process-lifetime) is a Node-process-specific optimization; the DOMAIN rule
  worth keeping is "don't re-sync if the source file hasn't changed," not
  this specific caching mechanism.
- Soft-delete via `deletedAt: DateTime?` scattered per-model (Supplier,
  ClientOrder) rather than a shared mechanism — Prisma has no native
  soft-delete, so every model reimplements the `where: { deletedAt: null }`
  filter by hand at every query site. Odoo's `active` field + `active_test`
  ORM behavior does this natively — don't port the manual-filter pattern,
  just the underlying "never hard-delete something with historical
  references" requirement.
- The `unaccent` Postgres extension + `$queryRaw` ILIKE search pattern used
  for every autocomplete (products, suppliers, supplier-products) — Postgres-
  specific; Odoo's ORM/search layer has its own accent-insensitive search
  facilities.
