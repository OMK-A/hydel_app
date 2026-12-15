# CLAUDE.md — HYDEL Hydraulique Thesis Project

This file is the operational source of truth for Claude Code working on this codebase. It encodes the user roles, workflows, architectural decisions, and "do not modify" rules that govern the build.

## Project at a Glance
HYDEL Hydraulique currently coordinates Sales and Purchasing via phone calls and an unstructured Google Sheet of supplier prices. The existing Djawahir stock management system is the only source of stock data, and there is no centralized order tracking. This thesis project replaces the coordination gap with an automated, centralized web platform that integrates with Djawahir (read-only) and routes the workflow between Sales and Purchasing.

## Roles (3, exact enum names)
- **SALES:** create / soft-delete their own client orders (only while WORKING). Edit / add / remove line items — only un-pushed items; pushed items are individually frozen but the rest of the order stays editable. Run stock check (auto on create; manual re-check). Write internal notes. Manually push selected non-AVAILABLE items to Purchasing with optional public notes. Fill commercial documents (Bon d'Achat + Proforma Invoice) after Purchasing returns results, generate PDFs. Mark orders as CONFIRMED_BY_CLIENT or DISMISSED.
- **PURCHASING_TEAM:** view PRs (one per order), browse the Product Catalog (autocomplete by productCode → table filters to that product, suppliers naturally ranked by inline score), CRUD on suppliers and supplier products with full V2 fields (Wilaya, types, statuts, multi-phone, brand coverage, category coverage, CRM workflow), set supplier scoring inputs, run ranking, fill per-item investigation results — for **one or more suppliers per item** (foundStatus on the item, plus per-supplier confirmedPrice / confirmedQuantity / confirmedPriceValidUntil / supplierNote). Submit investigation back to Sales.
- **ADMIN:** everything + user management (create, edit, deactivate users — role set at creation only, not editable after). Sees system-wide notification view (god-mode) at `/dashboard/notifications` with per-user filter dropdown; cannot mark others' notifications as read.

**No self-registration exists.** Admin creates all user accounts.

## Workflow Lifecycles (three independent dimensions per order)

An order has THREE independent statuses tracked simultaneously:

1. **`OrderStatus`** (workflow position): `DRAFT | STOCK_CHECKED | AWAITING_PURCHASING | PURCHASING_CONFIRMED | PROPOSAL_SENT | PROFORMA_ISSUED | CLOSED` — **`CLOSED` is reserved/not-yet-implemented.** It's declared in the enum and checked defensively throughout the codebase (e.g. terminal-state array membership checks like `PROFORMA_TERMINAL = [..., "CLOSED"]`), but no code path anywhere currently assigns `status: "CLOSED"`. Don't treat it as a normal reachable state or infer its trigger condition from the enum name alone.
2. **`OrderConfirmationStatus`** (deal lifecycle): `WORKING | CONFIRMED_BY_CLIENT | DISMISSED`
3. **Per-item lifecycle**: classification (`AVAILABLE | PARTIAL | MISSING | UNKNOWN`) → optional push to Purchasing (frozen) → investigation by Purchasing (one or more suppliers per item; frozen on submit)

`UNKNOWN` is distinct from `MISSING`. `MISSING` means "the product exists in Djawahir's catalog but there's currently zero stock." `UNKNOWN` means "the product code is not in Djawahir's catalog at all" — a signal to Purchasing that this might be a genuinely new product needing a new supplier relationship. Both flow through the same procurement workflow (pushable, notifiable), but they carry different domain meaning. Same process, different label.

**Defense-critical bug fix (Day 5):** the original `classifyItem` collapsed "no snapshot row" (null) and "snapshot exists with qty=0" into the same MISSING branch via `=== null || === 0`. Items not in CSV were silently mis-classified as MISSING. Fixed by splitting the null/undefined branch (UNKNOWN) from the `=== 0` branch (MISSING). Call sites no longer default missing snapshot to qty=0; UNKNOWN clears `unitPrice` to null. Five broken rows backfilled. The `OrderItem.quantityAvailable` column stays `Int @default(0)` non-nullable, so UNKNOWN rows show qty=0 — the status enum is the discriminator and `unitPrice=null` distinguishes them in data. Schema cleanup to make the column nullable for cleaner semantics is in study-later.

Once `confirmationStatus` is `CONFIRMED_BY_CLIENT` or `DISMISSED`, the order is IMMUTABLE — no edits, no deletes, no notes, no pushing items, no re-check, no further status transitions. Closed orders are filtered from the main orders list and shown only in `/dashboard/orders/history`. **Commercial document generation IS still allowed when CONFIRMED_BY_CLIENT** so Sales can issue a Proforma after the deal closes; blocked when DISMISSED.

**Exception to IMMUTABLE:** ADMIN can reverse a `CONFIRMED_BY_CLIENT` or `DISMISSED` order back to `WORKING` via the Reopen endpoint — see **Reopen Order** under Confirm / Dismiss Order below. This is a real, working escape hatch, not a theoretical one.

## Three universes of product data

The system has three universes of product data that intentionally overlap:

- **Djawahir CSV → `StockSnapshot`** — what HYDEL currently has on its shelves. Read-only consumer; CSV is upstream truth.
- **Supplier catalog → `Supplier` + `SupplierProduct`** — what suppliers are willing to sell us. Manually managed by Purchasing AND populated via the Annuaire Fournisseurs spreadsheet importer (Day 5). 23 suppliers (5 D1-seeded + 18 imported), 162 SupplierProduct rows. A supplier may offer products HYDEL has never carried, and HYDEL may stock products with no current supplier.
- **Client orders → `OrderItem`** — what a client requested.

The same `productCode` can legitimately appear in `StockSnapshot` AND in multiple `SupplierProduct` rows (one per supplier offering that product). The supplier ranking algorithm relies on this many-to-one relationship: rank all suppliers for a given productCode by score.

A `productCode` typed by a user that exists in NEITHER `StockSnapshot` nor `SupplierProduct` is a genuinely new product — UNKNOWN classification, manual sourcing on Purchasing's side.

## Order Creation Flow
POST /api/orders coordinates insert + stock check (CLASSIFICATION ONLY — no auto-PR, no auto-notification):
1. Validate input
2. Create ClientOrder + OrderItems in a Prisma transaction. Capture optional `salesInternalNote` per order and per item.
3. `StockSyncService.syncFromDjawahir()` — try/catch; log failure, continue (bulkhead pattern)
4. `StockCheckService.checkOrder(orderId)` — classifies each item as `AVAILABLE | PARTIAL | MISSING | UNKNOWN`, populates `quantityAvailable` and `unitPrice` from StockSnapshot (UNKNOWN clears `unitPrice` to null), captures `previousStatus` for change detection. **DOES NOT create a PurchaseRequest. DOES NOT send any notification. SKIPS items already pushed to Purchasing** (frozen by contract). `OrderItem.sellingPrice` is a separate field, untouched by stock check — it's what HYDEL charges the client (distinct from `unitPrice`, the cost), set later by Sales via `PATCH /api/orders/[orderId]/items/[itemId]/selling-price`.
5. Return `{ id }`

Sync failure must NEVER fail order creation (graceful degradation).
Check failure must NEVER fail order creation either (logged, order returned anyway).

## Push-to-Purchasing Flow (manual, Sales-driven)
Sales reviews the order detail page and selects which non-AVAILABLE items to push to Purchasing via checkboxes. Sales optionally writes:
- A per-item `salesToPurchasingNote` for each checked item (frozen at push time, public)
- A per-order `salesToPurchasingNote` (one-shot — only set on the FIRST push for the order, frozen forever after)

On submit:
1. `PurchaseRequestService.pushItemsToPurchasing(orderId, itemIds, perItemNotes, perOrderNote?)` is called
2. If no PR exists for the order: create one with `status: PENDING`. Set `pushFrozenAt` and `salesToPurchasingNote` on the order.
3. If a PR exists: append items to it. The order's `salesToPurchasingNote` and `pushFrozenAt` are NOT touched (already frozen).
4. For each pushed `OrderItem`: set `pushedToPurchasingAt` and `salesToPurchasingNote`. Both freeze.
5. Create one `PurchaseRequestItem` per pushed `OrderItem` with `quantityNeeded = quantityRequested - quantityAvailable`. The PRItem starts with no associated suppliers; Purchasing adds them during investigation.
6. Order's `OrderStatus` transitions to `AWAITING_PURCHASING` (if not already).
7. Send ONE `MISSING_ITEMS` notification to all PURCHASING_TEAM users per push event. The `linkUrl` points at `/dashboard/market-investigation/[prId]` (updated Session 3 from the old `/dashboard/purchase-requests/[prId]` path).

Sales can do additional batched pushes later (e.g., after re-check exposes new MISSING/UNKNOWN items). Each batch sends one notification.

## Purchase Request Statuses (5 values, each with domain meaning)

`PurchaseRequestStatus` carries the closing reason in its name. Each terminal value answers "how was this PR closed?" without UI inference at render time.

- `PENDING` — PR created via push; Purchasing has not started yet
- `IN_PROGRESS` — Purchasing has claimed the PR (writer reserved for a future "Purchasing claimed" transition)
- `RESOLVED` — terminal. Purchasing finished investigating naturally and submitted results
- `CONFIRMED_BY_SALES` — terminal. PR was auto-closed because Sales confirmed the order (cascade)
- `DISMISSED_BY_SALES` — terminal. PR was auto-closed because Sales dismissed the order (cascade)

The three terminal states differ enough operationally (Purchasing-completed vs cascaded-from-confirm vs cascaded-from-dismiss) that collapsing them would lose information. Different histories, similar operational result, distinct labels.

## Cascade Rule (order terminal events close their PR)

When Sales confirms or dismisses an order, any open `PurchaseRequest` for that order is auto-closed in the same transaction:

| Order action | Order new status | Open PR (PENDING or IN_PROGRESS) cascades to |
|---|---|---|
| Confirm | `CONFIRMED_BY_CLIENT` | `CONFIRMED_BY_SALES` |
| Dismiss | `DISMISSED` | `DISMISSED_BY_SALES` |

Both cascades wrap the order update + PR update in a single `prisma.$transaction`. Both set `investigationDoneAt` on the PR for consistent terminal-status timestamps. PRs already in a terminal state (RESOLVED, CONFIRMED_BY_SALES, DISMISSED_BY_SALES) are not touched.

This keeps Purchasing's queue free of zombie PRs from cancelled deals and signals "stop sourcing this" when an order is dismissed.

## Purchasing Investigation Flow (multi-supplier per item)

A PR item can have ZERO, ONE, or MANY supplier assignments — one row per supplier in `PurchaseRequestItemSupplier`. Multi-supplier per item supports comparison shopping, split orders, fallback options, and historical record-keeping. Purchasing's per-item `purchasingNote` carries the prose explanation back to Sales.

Purchasing's PR list is grouped by order. PR detail page shows:
- Originating order client info (read-only context)
- Frozen `salesToPurchasingNote` (per-order)
- Per pushed item: frozen `salesToPurchasingNote` (per-item) + editable form fields:
  - `foundStatus`: FOUND | NOT_FOUND | PARTIAL (per-item summary)
  - `purchasingNote` (per-item, frozen on submit)
  - **List of selected suppliers** (zero or more), each with editable per-supplier fields:
    - `supplierId` (chosen via search-by-product against `SupplierProduct`)
    - `confirmedPrice`
    - `confirmedQuantity`
    - `confirmedPriceValidUntil` (DateTime — how long this price quote stays valid, NOT a delivery-time field. Renamed from `confirmedDeliveryDays` (Int, "delivery days") by migration `20260518120000_rename_delivery_days_to_price_valid_until` — the meaning changed, not just the name)
    - `supplierNote` (per-supplier, frozen on submit)
  - Add/remove supplier rows freely while investigating
- Editable `purchasingOrderNote` (per PR, frozen on submit)
- "Submit Investigation" button (with confirmation modal)

On submit:
1. All filled fields freeze (per-item, per-supplier, per-PR notes; statuses; prices; quantities)
2. PR `status` transitions to `RESOLVED`. `investigationDoneAt` set.
3. Order's `OrderStatus` transitions to `PURCHASING_CONFIRMED`.
4. Send `STOCK_CONFIRMED` notification to the SALES user who created the original order.

Once submitted, Purchasing can view the PR but not edit it.

The original `PurchaseRequestItem` fields `confirmedPrice`, `confirmedQuantity`, `confirmedDeliveryDays`, `selectedSupplierId` were removed in the Day 4 multi-supplier migration. `purchasingNote` and `foundStatus` stay on `PurchaseRequestItem` as per-item summaries.

## Re-check Stock Behavior
"Re-check stock" button on order detail page (Sales, while order is `WORKING`):
- Re-runs `StockSyncService` + `StockCheckService` for the order
- `StockCheckService.checkOrder` filters to items where `pushedToPurchasingAt IS NULL` — pushed items stay frozen at their push-time classification by contract.
- For each re-classified item, captures `previousStatus`. The UI shows a banner "Stock has changed since the last check: N items have new availability" and a per-row "Changed" badge for items whose status differs.
- Does NOT decrement `StockSnapshot`. Stock state is read-only from our system. An order is not a stock reservation. Stock changes only when Djawahir's CSV changes.

## Note Types — distinct kinds, each with its own visibility and freezing rules

| Type | Field name(s) | Who writes | When | Visible to | Editable after creation? |
|------|---------------|------------|------|-----------|--------------------------|
| Sales internal | `ClientOrder.salesInternalNote` + `OrderItem.salesInternalNote` | Sales | While creating/editing the order | Sales + Admin only (not Purchasing) | Yes, until the order is CONFIRMED_BY_CLIENT or DISMISSED |
| Sales-to-Purchasing | `ClientOrder.salesToPurchasingNote` + `OrderItem.salesToPurchasingNote` | Sales | At the moment of pushing items | Everyone | NO — frozen at push time. Per-order note is one-shot (first push only). |
| Purchasing-to-Sales (per-item) | `PurchaseRequestItem.purchasingNote` | Purchasing | While investigating | Everyone | NO — frozen on Submit Investigation |
| Purchasing-to-Sales (per-supplier) | `PurchaseRequestItemSupplier.supplierNote` | Purchasing | While investigating, per supplier per item | Everyone | NO — frozen on Submit Investigation |
| Purchasing-to-Sales (per-PR) | `PurchaseRequest.purchasingOrderNote` | Purchasing | While investigating | Everyone | NO — frozen on Submit Investigation |

## Editing an Order
While `confirmationStatus = WORKING`:
- Client info (name, email, phone) — always editable
- `salesInternalNote` (per order) — always editable
- Per-item `salesInternalNote` — always editable, even on pushed items (Sales-only privacy; Purchasing never sees TYPE 1 notes)
- Line items (add / modify / remove) — only items with `pushedToPurchasingAt IS NULL`. Pushed items are frozen individually at the order level (their data is part of an active investigation), but their presence does NOT lock the rest of the order.
- Editing or adding a line item triggers re-classification of UNPUSHED items only.

When `confirmationStatus != WORKING`: NO edits at all. The detail page is read-only. Commercial document generation IS still available when CONFIRMED_BY_CLIENT (issue Proforma after deal closure); blocked when DISMISSED. (Exception: ADMIN can revert the order to WORKING via Reopen — see below — after which normal edit rules apply again.)

## Confirm / Dismiss Order
Sales clicks "Confirm Order" or "Dismiss Order" button on the detail page. A confirmation modal appears:
> "Are you sure you want to mark this order as CONFIRMED / DISMISSED? This action cannot be undone."
> [Cancel] [OK]

On OK:
- `confirmationStatus` flips to `CONFIRMED_BY_CLIENT` or `DISMISSED`
- `confirmedAt = now`, `confirmedById = user.id`
- Any open PR for the order auto-closes (see Cascade Rule)
- The order disappears from `/dashboard/orders` and appears in `/dashboard/orders/history`
- All write paths block immediately (commercial documents still allowed when CONFIRMED_BY_CLIENT)

Confirm happens AFTER the proforma is signed and returned by the client. Dismiss happens when the client backs out.

On Confirm specifically, an additional side effect runs inside the same transaction: see **Procurement Orders** below.

### Reopen Order (ADMIN-only escape hatch)
`POST /api/admin/orders/[orderId]/reopen` — ADMIN only. Reverts a `CONFIRMED_BY_CLIENT` or `DISMISSED` order back to `WORKING`, clearing `confirmedAt` and `confirmedById`. 400 if the order is already `WORKING`.

Cascade is **asymmetric**, not a full undo:
- Any PR that was cascade-closed to `CONFIRMED_BY_SALES` or `DISMISSED_BY_SALES` reverts to `IN_PROGRESS` (`investigationDoneAt` cleared to null).
- A PR that reached `RESOLVED` on its own — i.e. Purchasing genuinely finished the investigation before the confirm/dismiss happened — **stays `RESOLVED`**. Only cascade-closed PRs are reverted; naturally-completed investigations are not reopened.

No notification fires. This is a real, working exception to the "immutable once closed" rule stated elsewhere in this document — it exists so Admin can undo an accidental confirm/dismiss, not as a routine workflow step.

## Procurement Orders (Session 3 — post-confirm execution phase)

Advisor-approved scope expansion. The Decision Section (`OrderItemAllocation`, written via `PUT /api/orders/[orderId]/items/[itemId]/allocations`) is Sales' working space for sourcing decisions. When Sales confirms an order, those decisions get **snapshotted** into a Procurement Order — Purchasing's read-only execution checklist of "where to source each item from and at what price."

### Naming (UI rename, internal names unchanged)
- **Old UI:** "Purchase Requests" (the market investigation workflow built around `PurchaseRequest` + `PurchaseRequestItem` + `PurchaseRequestItemSupplier`)
- **New UI for that same feature:** "Market Investigation" — routes moved via `git mv` to `src/app/dashboard/market-investigation/`
- **New UI feature:** "Purchase Requests" (the procurement execution checklist, built on the new `ProcurementOrder` model) — routes under `src/app/dashboard/purchase-requests/`

Internal model names stay `PurchaseRequest*` — renaming would force a destructive migration and 50+ TS file edits for zero user-visible benefit. Mirrors the existing `CommercialProposal` ↔ "Bon d'Achat" precedent: UI label and internal name can legitimately diverge after rebrand. Encapsulation in practice — presentation layer rebrand without disturbing domain/data layers.

### Schema (migration `20260521220345_add_procurement_orders`, additive only)
```
ProcurementOrder {
  id                String   @id @default(cuid())
  orderId           String   @unique → ClientOrder
  isCompleted       Boolean  @default(false)
  completedAt       DateTime?
  completedById     String?  → User
  createdAt         DateTime @default(now())
  lines             ProcurementOrderLine[]
  @@index([isCompleted])
}

ProcurementOrderLine {
  id                    String   @id @default(cuid())
  procurementOrderId    String   → ProcurementOrder (CASCADE)
  productCode           String
  productName           String
  sourceKind            AllocationSourceKind  // STOCK | SUPPLIER (reuses existing enum)
  supplierId            String?  → Supplier   // NULL when sourceKind = STOCK
  supplierNameSnapshot  String?              // denormalized; survives supplier soft-delete
  quantity              Int
  unitPrice             Decimal  @db.Decimal(12, 2)
  totalPrice            Decimal  @db.Decimal(12, 2)  // pre-computed: quantity * unitPrice
  createdAt             DateTime @default(now())
  @@index([procurementOrderId])
}
```

**No lifecycle enum** — just `isCompleted` boolean. Deliberate simplification: Purchasing either has procured everything or hasn't. Multi-value enum would be premature complexity for the actual workflow.

`NotificationType` enum extended with `NEW_PROCUREMENT_ORDER` (clean `ALTER TYPE ADD VALUE`, no DROP+RECREATE needed).

Back-relations added: `ClientOrder.procurementOrder` (optional), `User.procurementOrdersCompleted`, `Supplier.procurementOrderLines`.

### Auto-generation trigger (Confirm only — NEVER Dismiss)

Extended `POST /api/orders/[orderId]/confirm`:
1. Existing logic (order status flip + PR cascade) — unchanged
2. **Inside same transaction:** `ProcurementOrderService.generateFromConfirmedOrder(orderId, tx)` snapshots ALL `OrderItemAllocation` rows for the order (both STOCK and SUPPLIER kinds) into PO lines. Returns null if no allocations exist (edge case — confirmed order with no Decision section work).
3. **Outside transaction (Bulkhead try/catch):** if PO was created, broadcast `NEW_PROCUREMENT_ORDER` notification to all `PURCHASING_TEAM` users with `linkUrl: /dashboard/purchase-requests/${poId}`. Failed notification must never roll back a confirmed order — same pattern as StockSyncService failure isolation in order creation.

Dismiss does NOT trigger PO generation — dismissed orders need no procurement.

### Domain service (`src/domain/services/ProcurementOrderService.ts`)
Single method: `generateFromConfirmedOrder(orderId, tx)`.
- Accepts a Prisma transaction client (composes into existing confirm tx)
- Guards against duplicate POs (defensive — `orderId` is `@unique` so duplicate create would throw, explicit check clearer)
- Snapshots both STOCK and SUPPLIER kinds — Purchasing sees the **full sourcing picture**, not just the supplier portion
- `unitPrice.mul(quantity)` for exact Decimal arithmetic on `totalPrice` (no float drift)
- Captures `supplierNameSnapshot` for SUPPLIER lines so the name survives if the supplier is later soft-deleted

### Mark as Completed (silent — no notification)
**`POST /api/procurement-orders/[poId]/complete`** (PURCHASING_TEAM + ADMIN):
- Auth + role guard via `requireRole`
- 404 if PO not found
- **409 Conflict** if already completed (idempotency guard against double-submit races)
- Else: `isCompleted = true`, `completedAt = now`, `completedById = session.user.id`
- **NO notification fires** — silent completion per spec

**`MarkCompletedButton.tsx`** (client component):
- AlertDialog confirmation: "This will move the request to the history. You will not be able to re-open it."
- Uses `@base-ui` `render={}` pattern (NOT `asChild`/Slot — same constraint as everywhere else)
- Mirrors `DeleteSupplierButton`'s open-state idiom with guard against mid-request dismissal
- On success: `router.refresh()` re-renders the server component (button disappears, "Completed by" badge replaces it)

**Defense in depth idempotency:** UI removes button after completion + API returns 409 on already-completed. Two layers at the layer boundary — UI prevents normal path, API prevents race-condition path.

### UI (PURCHASING_TEAM + ADMIN only; Sales has no entry point)
- **`/dashboard/purchase-requests`** — active POs list. Cols: Client | Order confirmed date | Line items count | Distinct supplier count badge | View. "View History" button top-right.
- **`/dashboard/purchase-requests/[poId]`** — detail page. Layout:
  - Context-aware back link (`?from=history` returns to History, otherwise to active list)
  - Order Context card (client name, email, phone, confirmed date)
  - **STOCK section** (if any STOCK lines): "From Stock (Djawahir)" card with Informational badge. Table cols: Code|Name|Qty|Unit price|Total. Subtotal row.
  - **"Suppliers to contact" header** (if any SUPPLIER lines)
  - **One card per supplier:** name + Wilaya badge + contact info (phone, email). Soft-deleted suppliers show "Supplier deleted" badge but lines stay visible via `supplierNameSnapshot`. Table cols: Code|Name|Qty|Unit price|Total. Subtotal row.
  - **Grand total card** at bottom
  - **"Mark as Completed" button** (or "Completed on [date] by [name]" badge if already completed)
- **`/dashboard/purchase-requests/history`** — completed POs list. Cols: Client | Completed date | Completed by | Lines count | View (with `?from=history`).

Pure Server Components except for `MarkCompletedButton.tsx` (small Client Component island for AlertDialog + fetch + router.refresh).

Grouping logic on the detail page: STOCK lines collected first into a single informational section, then SUPPLIER lines grouped by `supplierId` (falling back to `supplierNameSnapshot` as the grouping key when the supplier was soft-deleted post-confirm — Memento pattern's deferred consequence).

### Sidebar (Purchasing+Admin nav)
Workflow ordering: "Market Investigation" → "Purchase Requests" → "Suppliers" → "Catalog". Investigation happens first (find suppliers and prices), then procurement (execute the buying). Both have a history sub-link.

### Architectural decisions (defense framing)
- **Memento (GoF):** PO is an immutable snapshot of `OrderItemAllocation` rows. Justifies the denormalized `supplierNameSnapshot` field (survives supplier soft-delete) and the pre-computed `totalPrice` (avoids re-multiplication at every render).
- **Information Expert (GRASP):** `ProcurementOrderService` owns allocation-to-PO mapping because it has the data. Route handler stays a thin Controller.
- **Bulkhead:** Notification dispatch outside the tx in try/catch — failed notification cannot roll back a confirmed order.
- **Discriminator reuse:** `AllocationSourceKind` enum is shared between `OrderItemAllocation` (Sales' decision layer) and `ProcurementOrderLine` (Purchasing's execution layer). Reuse signals semantic continuity across universes.
- **Cost-vs-display arithmetic boundary:** Prisma Decimal `.mul()` on server during PO generation (exact, no drift); JS `Number()` summation at UI render time (cheap, defensible because per-line totals are pre-computed server-side and within double mantissa precision at realistic order magnitudes).
- **No-lifecycle simplification:** Only `isCompleted` boolean, not a multi-value enum. Deliberate match between schema vocabulary and actual workflow.
- **UI-only rename precedent:** Internal `PurchaseRequest*` names preserved while UI rebrands to "Market Investigation". Same pattern as `CommercialProposal` → "Bon d'Achat".

### Where it lives
- `src/domain/services/ProcurementOrderService.ts` — generation logic (composed into confirm tx)
- `src/app/api/orders/[orderId]/confirm/route.ts` — extended with PO generation + notification dispatch
- `src/app/api/procurement-orders/[poId]/complete/route.ts` — Mark Completed endpoint with 409 idempotency
- `src/app/dashboard/purchase-requests/page.tsx` — active list
- `src/app/dashboard/purchase-requests/[poId]/page.tsx` — detail (Server Component)
- `src/app/dashboard/purchase-requests/[poId]/MarkCompletedButton.tsx` — client component
- `src/app/dashboard/purchase-requests/history/page.tsx` — history
- `src/app/dashboard/market-investigation/**` — old "Purchase Requests" pages, renamed in place via `git mv` (history preserved)
- `src/components/dashboard/sidebar.tsx` — Market Investigation + Purchase Requests entries with history sub-links
- `prisma/schema.prisma` — `ProcurementOrder` + `ProcurementOrderLine` models, `NotificationType.NEW_PROCUREMENT_ORDER`

## Commercial Documents (Day 5 — F1, F1.1, F1.2)

Sales generates two distinct PDFs from the order detail page:

### Bon d'Achat (internal model name: `CommercialProposal`)
- Title: **"BON D'ACHAT"**
- Number prefix: `HYD-BA-NNNNNN/MM/YYYY`
- This is the document the client signs to commit to the order
- Single full-width client-only signature box at the bottom (HYDEL does not sign their own purchase voucher)
- NO "Expire le" expiration date — a Bon d'Achat is a commitment, not a time-limited offer

### Proforma Invoice
- Title: **"FACTURE PROFORMA"**
- Number prefix: `HYD-FP-NNNNNN/MM/YYYY`
- HT-only line totals (no IVA breakdown — confirmed against HYDEL's actual reference Okadoo facture pro-forma)
- Validity date

### Shared rules
- Currency display: **DZD** via `formatDZD` (not "DA")
- Generation gating: **BOTH buttons available when `confirmationStatus IN (WORKING, CONFIRMED_BY_CLIENT)`**. DISMISSED blocks both.
- `OrderStatus` transitions to `PROPOSAL_SENT` / `PROFORMA_ISSUED` on generation, kept silently for audit (one-way only, never backwards)
- Idempotent: regenerating a document for the same order updates the existing `CommercialProposal` / `ProformaInvoice` row
- Unit-price (cost) resolution by `OrderPricingService` — 3-layer fallback per line:
  1. `OrderItem.unitPrice` (set during stock check from StockSnapshot)
  2. Weighted average of `PurchaseRequestItemSupplier.confirmedPrice × confirmedQuantity` from completed PR investigation
  3. `null` (Sales must enter manually before generation)
- Selling-price resolution — a separate axis from cost: `OrderItem.sellingPrice` is what HYDEL charges the client, not what HYDEL pays to source. `OrderPricingService.resolveSellingPricesForOrder` (used to pre-fill document generation) falls back in a different order than the cost chain above:
  1. `OrderItem.sellingPrice` (Sales-decided client price — the real "what we charge")
  2. `OrderItem.unitPrice` (Djawahir cost, used as a cost-proxy stand-in only if no selling price is set yet)
  3. `OrderItemAllocation` weighted average (sourcing-cost proxy)
  4. `PurchaseRequestItemSupplier` weighted average (Purchasing-confirmed cost proxy)
  5. `null`
  `OrderPricingService.resolveOrderTotals` computes the order-level cost/selling/margin aggregate: only items with `sellingPrice > 0` AND a resolvable allocation weighted-average contribute; `marginPercent = (totalSelling - totalCost) / totalSelling × 100`, rounded to 1 decimal. Returns an all-null "no contributors" shape (not an error) for orders that haven't reached the allocation/pricing stage yet.
- HYDEL company info centralized in `src/lib/hydel-company.ts`: name "HYDEL", address "SNTP Est Groupe B N°: 2 El-Hamiz Dar El-Beida, 16033, Alger - Algérie", phone +213 (0) 23 86 98 05, fax +213 (0) 23 85 96 61, mobile +213 550 99 11 27, email commercial@hydel.dz. Stylized "HYDEL" text logo (no image).

## Supplier Ranking — 4 weighted criteria (locked — overrides the French cahier)
Weighted sum of FOUR criteria, all on a 0-5 scale, in strict priority order w₁ > w₂ > w₃ > w₄:
1. Payment flexibility (`Supplier.paymentFlexibilityScore`, Float 0-5, default 2.5, Purchasing-edited) — weight w₁ = 0.40
2. Product availability (`Supplier.availabilityScore`, Float 0-5, default 2.5, Purchasing-edited) — weight w₂ = 0.30
3. Price (`SupplierProduct.unitPrice`, Decimal DZD, min-max normalized across competing offers and scaled to 0-5 at ranking time) — weight w₃ = 0.20
4. Customer service (`Supplier.customerServiceScore`, Float 0-5, default 2.5, Purchasing-edited) — weight w₄ = 0.10

Weights sum to 1.0 and respect strict priority ordering. Weights are hardcoded in `SupplierRankingService` via `DEFAULT_CRITERIA` — Strategy pattern allows admin-configurable weights to be swapped in later without touching call sites.

Edge case: if only one supplier offers a product (min == max for that product's competing prices), `priceScore = 1.0` (cannot meaningfully normalize a single value).

The ranking algorithm queries `prisma.supplierProduct.findMany({ where: { productCode } })` — it expects multiple rows (one per supplier offering the same productCode) and treats that as the normal case. Same productCode appearing in StockSnapshot or in zero supplier products is also valid; the ranking just returns no candidates in the latter case.

**Score baseline for new suppliers:** when Purchasing has not worked with a supplier before (`workedWithBefore=false`), the three subjective scores default to 2.5 — the neutral midpoint. When Purchasing has worked with a supplier, scores reflect actual experience. Documented inline in the supplier edit form's helper text.

`workedWithBefore` is NOT folded into the score in v1 — it's shown as a UI metadata badge only. v2 may fold this into scoring; the Strategy pattern in `SupplierRankingService` makes that swap easy.

## Supplier Directory V2 (Day 5 — full implementation)

Originally deferred post-defense; pushed through on Day 5 in three sequential steps, all shipped:

### Schema (migration `20260429020705_supplier_directory_v2`, additive only)
Two new enums:
- `SupplierTypeKind`: IMPORTATEUR | FABRICANT | DISTRIBUTEUR | REVENDEUR
- `SupplierStatut`: INTERESSANT | A_RAPPELER | A_VISITER | DEJA_AVANCE

12 new `Supplier` columns (all nullable except `workedWithBefore` which defaults to false): `wilaya`, `address`, `responsable`, `website`, `facebook`, `ouedkniss`, `fax`, `dateAppel`, `dateMission`, `lastComment`, `commentHistory`, `workedWithBefore`.

5 new models (all cascade-delete on `supplierId`):
- `SupplierPhone` (label, number)
- `SupplierTypeAssignment` (`@@unique([supplierId, type])`)
- `SupplierStatutAssignment` (`@@unique([supplierId, statut])`)
- `SupplierBrandCoverage` (family, brandNames; `@@unique([supplierId, family])`)
- `SupplierCategoryCoverage` (category, subCategory; `@@unique([supplierId, category, subCategory])`)

Also added by a later migration (`20260522155542_add_supplier_product_price_date`), not part of the original V2 batch above but belongs in this field list: `SupplierProduct.priceDate` (DateTime?) — "when this price was quoted/confirmed by the supplier." Surfaces in the ranking-enrichment route, the Product Catalog page, and the PR investigation supplier picker.

### Constants (`src/lib/supplier-constants.ts`)
- `WILAYAS` (58 entries — Algeria's full administrative wilaya list)
- `SUPPLIER_BRAND_FAMILIES` (12 — Pompes, Chaudières, Cumulus, etc.)
- `PRODUCT_CATEGORIES` (33 uppercase French codes)
- `PRODUCT_SUBCATEGORIES_BY_CATEGORY` (~140 sub-categories)
- `SUPPLIER_TYPE_OPTIONS`, `SUPPLIER_STATUT_OPTIONS` (label maps)
- `subCategoriesFor(category)` helper

### UI
- `/dashboard/suppliers` list: 4 filters via plain-HTML GET form (wilaya, type, worked, statut). Columns: Name | Wilaya | Types | Statuts | Worked? | P/A/C scores | Actions
- `SupplierForm.tsx` (820 lines): 5 new sections wrapped in shadcn Card components — Location, Supplier types, Extended contact info (multi-phone editor with auto-suggest "Mob-N" labels), Commercial tracking (CRM workflow + workedWithBefore checkbox), Brand coverage (12 inputs), Category coverage (cascading picker + chip list)
- All UI strings in English; domain values stay French (Wilaya names, brand families, category codes, type/statut labels) — same pattern as the notifications fix

### Importer (`scripts/import-supplier-directory.ts`)
- npx tsx script. Source: `data/seed/annuaire_fournisseurs_v2.xlsx`
- Reads 3 sheets (Fournisseurs, Coordonnées, Couverture détaillée)
- Imports 18 suppliers + 148 SupplierProduct rows + 89 categoryCoverage rows + ~47 phones + ~28 type assignments + ~19 statut assignments + ~22 brand coverage rows
- Idempotent: skips suppliers whose name already exists
- Run: `npx tsx scripts/import-supplier-directory.ts`

### Post-import verified counts
- totalSuppliers: 23 (5 D1 + 18 imported)
- v2Suppliers_withWilaya: 18
- supplierProducts: ~162 (148 imported + 13 D1-seeded + ~1 hand-added)
- categoryCoverage: 89
- phones: ~47
- workedWithBefore_yes: 10 (from spreadsheet)

## Product Catalog Browse Page (Day 5)

`/dashboard/suppliers/products` — Purchasing + Admin only. Read-only browse of all `SupplierProduct` rows across all suppliers.

- **Autocomplete combobox at top** (`SupplierProductCombobox` calling `/api/supplier-products/search`). Searches the supplier catalog (NOT StockSnapshot). DISTINCT by productCode — picking a code in the dropdown surfaces all suppliers offering it in the table below.
- Three additional filters: Category, Sub-category (flat alphabetized list — cascading by selected category would require client JS in the GET form, deferred), Supplier
- Table columns: Product code | Product name | Supplier (link, opens in new tab) | Wilaya | Worked? | Unit price (DZD) | Score (inline-computed using same weights as `SupplierRankingService`) | Actions
- Sort: productCode asc, then unitPrice asc (cheapest first when same code is offered by multiple suppliers)
- 500-row hard cap with notice when hit
- The page absorbed what was originally a separate "Supplier Research" route (deleted Day 5); the unified flow is "pick a product → table filters to it → suppliers naturally rank by inline score"

## Notifications (Day 5 — F3, extended Session 3)

`/dashboard/notifications` is role-aware:

### Notification types (5)
- `MISSING_ITEMS` — sent to all PURCHASING_TEAM when Sales pushes items (links to the Market Investigation detail page)
- `STOCK_CONFIRMED` — sent to the originating SALES user when Purchasing submits an investigation (links to the order detail page)
- `NEW_PROCUREMENT_ORDER` — sent to all PURCHASING_TEAM when Sales confirms an order with allocations (links to the new Purchase Request detail page at `/dashboard/purchase-requests/[poId]`)
- `NEW_ASSIGNMENT` — **reserved/dead in the current build.** Exists in the enum and is referenced in the client-side notification-icon switch statement, but has zero server-side call sites — no service or route ever creates one. Same status as `GENERIC` below; don't assume it's a live workflow.
- `GENERIC` — reserved for future use; no current call sites

### SALES / PURCHASING_TEAM
- Sees own notifications only (`recipientId = session.user.id`)
- Two sections: Unread / Read
- Per-card "Mark as read" + page-level "Mark all as read" buttons
- "View" link on each card uses context-aware back-link via `?from=notifications` (destination order/PR detail page reads it and shows "← Back to Notifications")

### ADMIN (god-mode)
- Sees ALL notifications system-wide
- Per-user filter dropdown at the top ("All users" + each user)
- "To: <name> (<email>) — ROLE" line on each card
- Mark-as-read buttons hidden (admin doesn't own these notifications; endpoint guard `403 if recipientId !== session.user.id` enforces server-side too)
- Sidebar badge: admin's own unread count is always 0 (no actions notify admin), so the badge naturally never shows for admin

### Sidebar badge (all roles)
- Red pill with unread count next to the Notifications link
- Hidden when count = 0
- Capped at "99+" for high counts
- Refreshes on page navigation (no real-time updates — out of scope for v1)

### UI strings
All English. Notification message content (DB) stays French — those describe French-named domain events.

## Admin User Management (Day 5 — F4)

`/dashboard/admin/users` — ADMIN only.

- List: Name | Email | Role (colored badge) | Active (green/red badge) | Created At | Actions (Edit + Deactivate/Reactivate)
- "+ New User" → create form (4 fields: name, email, role select, password). Email uniqueness checked. Password hashed with bcryptjs.
- Edit form: name + email editable; role displayed read-only (per spec — no role-change UI). No password reset in this iteration.
- Toggle active: server-side guard prevents self-deactivation (400 + UI hides button on own row)
- Deactivated user blocked at login: `authorize()` in `src/lib/auth.ts` returns null when `!user.isActive`
- **Known limitation:** JWT staleness — a deactivated user keeps their session valid until JWT expiry. Real-time invalidation would need a token blacklist or shorter JWT lifetime + DB check on each request. Documented inline in `src/lib/auth.ts`.

## Djawahir CSV Integration
- Djawahir auto-exports a CSV file to `process.env.DJAWAHIR_CSV_PATH` every ~5 minutes.
- Local dev path: `E:/CS/PFE/hydel-app/djawahir-sync/djawahir-export.csv`
- Required CSV columns (the contract): `productCode`, `productName`, `quantityInStock`, `unitPrice`.
- `StockSyncService` reads the file, parses with papaparse, upserts every row into `StockSnapshot`.
- mtime-cached: skip the parse + upsert if the file's modification timestamp hasn't changed since the last sync.
- Sync is triggered on demand: order creation, manual "Re-check stock" button, the Djawahir product-search combobox (Sales-side `ProductCombobox`), and the supplier-product search combobox (Purchasing-side `SupplierProductCombobox` against `SupplierProduct`, NOT `StockSnapshot` — different universes). No background polling.
- Sync NEVER decrements `quantityInStock`. Our system is a read-only consumer of Djawahir's stock state.
- The sample CSV is git-tracked so a fresh clone has working test data immediately. The contradictory `djawahir-sync/*.csv` line in `.gitignore` is removed (the file is intentionally tracked).

## Postgres extensions

`unaccent` is enabled (Day 4 migration) so the product-search comboboxes can match `manometre` against `Manomètre`. The search routes use `prisma.$queryRaw` with `unaccent("col") ILIKE unaccent($q)` — Prisma's `mode: 'insensitive'` does not handle diacritics, so the raw query is intentional.

## Internationalization (i18n) and Theming

**i18n (`next-intl`, EN/FR, cookie-based — no `[locale]` URL segment):**
- `src/i18n/locales.ts` — `SUPPORTED_LOCALES = ["en", "fr"]`, `DEFAULT_LOCALE = "en"`, cookie name `NEXT_LOCALE`. Kept separate from `request.ts` so client components (e.g. the language toggle) don't accidentally pull in `next/headers`.
- `src/i18n/request.ts` — resolves the active locale from the cookie via `getRequestConfig`, loads `messages/en.json` or `messages/fr.json`. Deliberately does NOT use next-intl's routing/middleware (no `[locale]` URL segment) — `src/middleware.ts` stays auth-only, untouched.
- Translated surfaces: sidebar, order-detail page, order modals, Market Investigation, New Order form (both EN and FR maintained).
- UI chrome is translated; domain values (Wilaya names, French statut/type labels, "Bon d'Achat" / "Facture Proforma") stay French per the Style section's rule below.

**Dark mode (`next-themes`):**
- `src/components/theme-provider.tsx` wraps the app (mounted in `src/app/layout.tsx`) with `next-themes`' `ThemeProvider`, `attribute="class"`, `defaultTheme="light"`, `enableSystem={false}` — an explicit toggle only, deliberately not following the OS theme (more predictable for defense demos).
- Toggle (`ThemeToggle`, sun/moon icon via `lucide-react`) lives in `src/components/dashboard/header.tsx`.
- Hardcoded neutral colors were remapped to semantic Tailwind tokens, with HYDEL brand colors given dark-theme variants (this is what fixed the dark-theme `<Select>` rendering issue referenced in recent commit history).

## Files Claude Code MUST NOT MODIFY (the student writes these by hand)
- `src/domain/services/StockCheckService.ts`
- `src/domain/services/SupplierRankingService.ts`
- `src/middleware.ts`
- `src/lib/rbac.ts`
- The Proforma Invoice tax/total math (in `CommercialDocumentPDF.tsx` + `OrderPricingService.ts`)

If a task requires touching one of these, STOP and tell the student to write it manually.

**Mode 3 override pattern:** if the student explicitly says "skip the walkthrough, just fix it" (Day 5 precedent for the UNKNOWN classification fix and the PR supplier recommendation fix), Claude Code can apply the diff directly with a clear note in the report that Mode 3 protection is being waived for this fix. The diff lives in git history for post-defense study.

Note on history: small Mode-3 mini-walkthroughs already happened for `StockCheckService.ts` — Fix1 in Day 3 (UNKNOWN branch + parameter type change), R6.5 in Day 4 (skip-pushed-items filter), and Fix-Missing-vs-Unknown in Day 5 (the CSV-absent → UNKNOWN fix). On the Day 5 fix the student explicitly OVERRODE Mode 3 protection.

## Migration Command Policy
The interactive `prisma migrate dev` command does NOT work cleanly in non-interactive AI-agent sessions when migrations require user prompts (e.g., enum value rename, which Prisma interprets as data-loss-risk).

When a migration is needed:
1. **Try `prisma migrate dev --create-only --name <name>`** to scaffold the migration folder + SQL without applying it.
2. **If `--create-only` itself refuses** (data-loss-risk warnings can block even create-only in non-interactive shells), hand-create the migration folder under `prisma/migrations/<timestamp>_<name>/` and write `migration.sql` directly. End state matches the policy intent.
3. Inspect the generated `migration.sql`. If Prisma generated DROP+RECREATE for an enum value rename, hand-edit it to use `ALTER TYPE "EnumName" RENAME VALUE 'OLD' TO 'NEW';` for clarity (it reads as the actual operation we performed).
4. Apply with `prisma migrate deploy`.
5. Run `prisma generate` to refresh the Prisma Client. **On Windows this often fails with EPERM** because `next dev` and `prisma studio` hold the engine DLL open. The `.d.ts` types are regenerated correctly even when the DLL fails to rewrite, so `tsc --noEmit` passes — but the **runtime engine** is stale until restart.
6. Restart any running `next dev` and `prisma studio` processes. **Always do this after schema migrations** before clicking around in the UI. The compile-time types diverging from the runtime client is a real failure mode encountered Day 3 (PR-status rename), Day 4 (Supplier.deletedAt addition), and Day 5 (Supplier V2 columns).
7. Verify with `prisma migrate status`.

Migration `.sql` files are part of the source code. They get reviewed. Their job is to communicate intent to a future reader.

## Seed File Discipline
`prisma/seed.ts` seeds:
- 3 users (admin, sales, purchasing — all `password123`)
- 5 D1 suppliers + 13 supplier products with varied scores and competing prices for the same productCodes — enough to demonstrate the ranking algorithm during testing
- The 18 V2 suppliers are NOT in `seed.ts` — they're seeded via the separate `scripts/import-supplier-directory.ts` script (one-shot, idempotent). Run it manually after `prisma migrate reset --force` if you want the V2 directory back.

It does NOT seed:
- `StockSnapshot` (owned by `StockSyncService` — one writer per table)
- `ClientOrder` or any downstream entity (those are user-created)
- `Notification` (those are service-created)
- `PurchaseRequest` / `PurchaseRequestItem` / `PurchaseRequestItemSupplier` (also user-created via push + investigation)

## UI components in use
shadcn/ui components installed:
- `Button`, `Input`, `Label`, `Textarea`, `Card`, `Table`, `Badge`, `Tooltip`, `Dialog`, `Checkbox`, `AlertDialog`, `Popover`, `Command` (cmdk-based), `Input-group` (cmdk dependency), `Select`
- Non-shadcn npm deps added on top of the Next.js/React/Prisma/NextAuth/Tailwind baseline: `cmdk` (Command component dependency), `xlsx` (Annuaire Fournisseurs importer), `next-intl` (i18n — see Internationalization section), `next-themes` (dark mode — see Internationalization section), `sonner` (toast notifications), `@react-pdf/renderer` (commercial document PDFs), `papaparse` (Djawahir CSV parsing), `bcryptjs` (password hashing)

Shared components built on top:
- `ProductCombobox` (Sales-side; searches `StockSnapshot` via `/api/products/search`)
- `SupplierProductCombobox` (Purchasing-side; searches `SupplierProduct` via `/api/supplier-products/search` — Day 5; DISTINCT by productCode)
- `DeleteSupplierButton` (uses AlertDialog for confirmation)
- `CommercialDocumentPDF` (`@react-pdf/renderer`; renders Bon d'Achat or Proforma based on `type` prop; HYDEL header, signature block, validity)

## Style
- TypeScript strict mode, no `any`
- All identifiers in English
- **UI text in English throughout the app.** Domain values that originate in French (Wilaya names, French-named statuses, French business document titles like "Bon d'Achat", category codes from the Annuaire) STAY French — they are content, not UI chrome. PDFs render in French (commercial documents to French-speaking clients).
- Concise inline comments on non-obvious decisions (not line-by-line)
- Files should be short and focused; prefer splitting over mega-files
- shadcn pattern in this project: `<Link className={buttonVariants(...)}>` instead of `<Button asChild>` — the new shadcn ships `@base-ui/react` which removed Slot composition
- Empty `catch {}` blocks are allowed only with the established pattern of "fall back to a generic error message after attempting to extract a server-supplied one"

## After every change
Run `npm run build` (or at minimum `tsc --noEmit`) and fix type errors before declaring done. Commit with a clear message describing the user-visible change AND the architectural concern, e.g. "Add per-item push UI; PurchaseRequestService freezes notes on push".

## Known schema cleanup deferred (post-defense)
- `OrderItem.quantityAvailable` should be `Int?` (nullable) so UNKNOWN rows hold null instead of 0; the status enum already discriminates correctly but a nullable field is semantically cleaner. One-line schema change + migration.
- `PurchaseRequest.confirmedAt` is unused and redundant with `investigationDoneAt`. Slated for removal in a future migration; not blocking.

## Known refactors deferred (post-defense)
- `OrderDetailClient.tsx` grew to ~900+ lines; should be split.
- `PATCH /api/orders/[id]/items` inlines its own classification rather than calling `StockCheckService.checkOrder`. The Day-5 UNKNOWN bug fix touched both copies; future change should consolidate.
- The Catalog combobox does NOT cascade sub-category options based on selected category (would require client JS in the filter form); sub-categories shown as a flat alphabetized list. Documented inline.
- The Catalog page duplicates the `SupplierRankingService` formula locally for inline score display. Acceptable for now; v2 could extract a shared helper.
- Session 3 PO feature: use case diagram in the defense binder does not yet include `ExecuteProcurement` as a Purchasing actor use case. Advisor approved the scope expansion; the diagram should reflect it before the defense binder is finalized.
- "PR Status" column header on the Market Investigation history page still says "PR Status" referring to the internal `PurchaseRequestStatus` enum values (RESOLVED, CONFIRMED_BY_SALES, etc.). Consider renaming to just "Status" for full UI consistency with the rebrand. Cosmetic only.

## Known auth limitations deferred (post-defense)
- JWT staleness: a deactivated user keeps their session valid until JWT expiry. Real-time session invalidation would require a token blacklist or shorter JWT lifetime + DB check on each request. Documented inline in `src/lib/auth.ts`.

## Ranking enhancements deferred (post-defense)
- `workedWithBefore` could fold into the rank score (currently shown as UI metadata only). The Strategy pattern in `SupplierRankingService` makes this swap easy.aaaaaa
- Admin-configurable weights via a `Criteria` object owned by Admin.