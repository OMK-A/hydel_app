# CLAUDE.md — HYDEL Hydraulique Thesis Project

This file is the operational source of truth for Claude Code working on this codebase. It encodes the user roles, workflows, architectural decisions, and "do not modify" rules that govern the build.

## Project at a Glance
HYDEL Hydraulique currently coordinates Sales and Purchasing via phone calls and an unstructured Google Sheet of supplier prices. The existing Djawahir stock management system is the only source of stock data, and there is no centralized order tracking. This thesis project replaces the coordination gap with an automated, centralized web platform that integrates with Djawahir (read-only) and routes the workflow between Sales and Purchasing.

## Roles (3, exact enum names)
- **SALES:** create / soft-delete their own client orders (only while WORKING). Edit / add / remove line items — only un-pushed items; pushed items are individually frozen but the rest of the order stays editable. Run stock check (auto on create; manual re-check). Write internal notes. Manually push selected non-AVAILABLE items to Purchasing with optional public notes. Fill commercial proposals and proforma invoices after Purchasing returns results, generate PDFs. Mark orders as CONFIRMED_BY_CLIENT or DISMISSED.
- **PURCHASING_TEAM:** view PRs (one per order), CRUD on suppliers and supplier products, set supplier scoring inputs, run ranking, fill per-item investigation results — for **one or more suppliers per item** (foundStatus on the item, plus per-supplier confirmedPrice / confirmedQuantity / confirmedDeliveryDays / supplierNote). Submit investigation back to Sales.
- **ADMIN:** everything + user management (create, edit, deactivate users).

**No self-registration exists.** Admin creates all user accounts.

## Workflow Lifecycles (three independent dimensions per order)

An order has THREE independent statuses tracked simultaneously:

1. **`OrderStatus`** (workflow position): `DRAFT | STOCK_CHECKED | AWAITING_PURCHASING | PURCHASING_CONFIRMED | PROPOSAL_SENT | PROFORMA_ISSUED | CLOSED`
2. **`OrderConfirmationStatus`** (deal lifecycle): `WORKING | CONFIRMED_BY_CLIENT | DISMISSED`
3. **Per-item lifecycle**: classification (`AVAILABLE | PARTIAL | MISSING | UNKNOWN`) → optional push to Purchasing (frozen) → investigation by Purchasing (one or more suppliers per item; frozen on submit)

`UNKNOWN` is distinct from `MISSING`. `MISSING` means "the product exists in Djawahir's catalog but there's currently zero stock." `UNKNOWN` means "the product code is not in Djawahir's catalog at all" — a signal to Purchasing that this might be a genuinely new product needing a new supplier relationship. Both flow through the same procurement workflow (pushable, notifiable), but they carry different domain meaning. Same process, different label.

Once `confirmationStatus` is `CONFIRMED_BY_CLIENT` or `DISMISSED`, the order is IMMUTABLE — no edits, no deletes, no notes, no pushing items, no re-check, no further status transitions. Closed orders are filtered from the main orders list and shown only in `/dashboard/orders/history`.

## Three universes of product data

The system has three universes of product data that intentionally overlap:

- **Djawahir CSV → `StockSnapshot`** — what HYDEL currently has on its shelves. Read-only consumer; CSV is upstream truth.
- **Supplier catalog → `Supplier` + `SupplierProduct`** — what suppliers are willing to sell us. Manually managed by Purchasing (and a future bulk import). A supplier may offer products HYDEL has never carried, and HYDEL may stock products with no current supplier.
- **Client orders → `OrderItem`** — what a client requested.

The same `productCode` can legitimately appear in `StockSnapshot` AND in multiple `SupplierProduct` rows (one per supplier offering that product). The supplier ranking algorithm relies on this many-to-one relationship: rank all suppliers for a given productCode by score.

A `productCode` typed by a user that exists in NEITHER `StockSnapshot` nor `SupplierProduct` is a genuinely new product — UNKNOWN classification, manual sourcing on Purchasing's side.

## Order Creation Flow
POST /api/orders coordinates insert + stock check (CLASSIFICATION ONLY — no auto-PR, no auto-notification):
1. Validate input
2. Create ClientOrder + OrderItems in a Prisma transaction. Capture optional `salesInternalNote` per order and per item.
3. `StockSyncService.syncFromDjawahir()` — try/catch; log failure, continue (bulkhead pattern)
4. `StockCheckService.checkOrder(orderId)` — classifies each item as `AVAILABLE | PARTIAL | MISSING | UNKNOWN`, populates `quantityAvailable` and `unitPrice` from StockSnapshot, captures `previousStatus` for change detection. **DOES NOT create a PurchaseRequest. DOES NOT send any notification. SKIPS items already pushed to Purchasing** (frozen by contract).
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
7. Send ONE `MISSING_ITEMS` notification to all PURCHASING_TEAM users per push event.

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

A PR item can have ZERO, ONE, or MANY supplier assignments — one row per supplier in the new `PurchaseRequestItemSupplier` table. Multi-supplier per item supports comparison shopping, split orders, fallback options, and historical record-keeping. Purchasing's per-item `purchasingNote` carries the prose explanation back to Sales.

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
    - `confirmedDeliveryDays`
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

The original `PurchaseRequestItem` fields `confirmedPrice`, `confirmedQuantity`, `confirmedDeliveryDays`, `selectedSupplierId` are deprecated by the multi-supplier model. They are removed in the same migration that introduces `PurchaseRequestItemSupplier`. `purchasingNote` and `foundStatus` stay on `PurchaseRequestItem` as per-item summaries.

## Re-check Stock Behavior
"Re-check stock" button on order detail page (Sales, while order is `WORKING`):
- Re-runs `StockSyncService` + `StockCheckService` for the order
- `StockCheckService.checkOrder` filters to items where `pushedToPurchasingAt IS NULL` — pushed items stay frozen at their push-time classification by contract.
- For each re-classified item, captures `previousStatus`. The UI shows a banner "Stock has changed since the last check: N items have new availability" and a per-row "Changed" badge for items whose status differs.
- Does NOT decrement `StockSnapshot`. Stock state is read-only from our system. An order is not a stock reservation. Stock changes only when Djawahir's CSV changes.

## Note Types — three distinct kinds, each with its own visibility and freezing rules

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

When `confirmationStatus != WORKING`: NO edits at all. The detail page is read-only.

## Confirm / Dismiss Order
Sales clicks "Confirm Order" or "Dismiss Order" button on the detail page. A confirmation modal appears:
> "Are you sure you want to mark this order as CONFIRMED / DISMISSED? This action cannot be undone."
> [Cancel] [OK]

On OK:
- `confirmationStatus` flips to `CONFIRMED_BY_CLIENT` or `DISMISSED`
- `confirmedAt = now`, `confirmedById = user.id`
- Any open PR for the order auto-closes (see Cascade Rule)
- The order disappears from `/dashboard/orders` and appears in `/dashboard/orders/history`
- All write paths block immediately

Confirm happens AFTER the proforma is signed and returned by the client. Dismiss happens when the client backs out.

## Supplier Ranking — 4 weighted criteria (locked — overrides the French cahier)
Weighted sum of FOUR criteria, all on a 0-5 scale, in strict priority order w₁ > w₂ > w₃ > w₄:
1. Payment flexibility (`Supplier.paymentFlexibilityScore`, Float 0-5, default 2.5, Purchasing-edited) — weight w₁ = 0.40
2. Product availability (`Supplier.availabilityScore`, Float 0-5, default 2.5, Purchasing-edited) — weight w₂ = 0.30
3. Price (`SupplierProduct.unitPrice`, Decimal DA, min-max normalized across competing offers and scaled to 0-5 at ranking time) — weight w₃ = 0.20
4. Customer service (`Supplier.customerServiceScore`, Float 0-5, default 2.5, Purchasing-edited) — weight w₄ = 0.10

Weights sum to 1.0 and respect strict priority ordering. Weights are hardcoded in `SupplierRankingService` (Day 4) for now; configurable later if Day 5 has time.

Edge case: if only one supplier offers a product (min == max for that product's competing prices), priceScore = 1.0 (cannot meaningfully normalize a single value).

The ranking algorithm queries `prisma.supplierProduct.findMany({ where: { productCode } })` — it expects multiple rows (one per supplier offering the same productCode) and treats that as the normal case. Same productCode appearing in StockSnapshot or in zero supplier products is also valid; the ranking just returns no candidates in the latter case.

"New supplier vs established" is NOT a ranking criterion in v1 — it's shown as a UI metadata badge only (when Purchasing has never previously selected this supplier on any RESOLVED PR). v2 may fold this into scoring; Strategy pattern in `SupplierRankingService` makes this swap easy.

## Djawahir CSV Integration
- Djawahir auto-exports a CSV file to `process.env.DJAWAHIR_CSV_PATH` every ~5 minutes.
- Local dev path: `E:/CS/PFE/hydel-app/djawahir-sync/djawahir-export.csv`
- Required CSV columns (the contract): `productCode`, `productName`, `quantityInStock`, `unitPrice`.
- `StockSyncService` reads the file, parses with papaparse, upserts every row into `StockSnapshot`.
- mtime-cached: skip the parse + upsert if the file's modification timestamp hasn't changed since the last sync.
- Sync is triggered on demand: order creation, manual "Re-check stock" button, the Djawahir product-search combobox (Sales-side `ProductCombobox`), and the supplier-product search combobox (Purchasing-side, in PR investigation). No background polling.
- Sync NEVER decrements `quantityInStock`. Our system is a read-only consumer of Djawahir's stock state.
- The sample CSV is git-tracked so a fresh clone has working test data immediately. The contradictory `djawahir-sync/*.csv` line in `.gitignore` is removed (the file is intentionally tracked).

## Postgres extensions

`unaccent` is enabled (Day 4 migration) so the product-search comboboxes can match `manometre` against `Manomètre`. The search routes use `prisma.$queryRaw` with `unaccent("col") ILIKE unaccent($q)` — Prisma's `mode: 'insensitive'` does not handle diacritics, so the raw query is intentional.

## Files Claude Code MUST NOT MODIFY (the student writes these by hand)
- `src/domain/services/StockCheckService.ts`
- `src/domain/services/SupplierRankingService.ts` (when created — Day 4)
- `src/middleware.ts`
- `src/lib/rbac.ts`
- The proforma PDF tax/total calculation logic (when created — Day 5; specific file TBD)

If a task requires touching one of these, STOP and tell the student to write it manually.

Note on history: a small Mode-3 mini-walkthrough already happened in Day 3 for `StockCheckService.ts` (Fix1 — adding the UNKNOWN branch + changing `quantityInStock` parameter type to `number | null | undefined`). The student wrote it themselves; Claude Code provided the diff verbatim. A second Day 4 mini-walkthrough applied the "skip pushed items" filter to `checkOrder` (R6.5).

## Migration Command Policy
The interactive `prisma migrate dev` command does NOT work cleanly in non-interactive AI-agent sessions when migrations require user prompts (e.g., enum value rename, which Prisma interprets as data-loss-risk).

When a migration is needed:
1. **Try `prisma migrate dev --create-only --name <name>`** to scaffold the migration folder + SQL without applying it.
2. **If `--create-only` itself refuses** (data-loss-risk warnings can block even create-only in non-interactive shells), hand-create the migration folder under `prisma/migrations/<timestamp>_<name>/` and write `migration.sql` directly. End state matches the policy intent.
3. Inspect the generated `migration.sql`. If Prisma generated DROP+RECREATE for an enum value rename, hand-edit it to use `ALTER TYPE "EnumName" RENAME VALUE 'OLD' TO 'NEW';` for clarity (it reads as the actual operation we performed).
4. Apply with `prisma migrate deploy`.
5. Run `prisma generate` to refresh the Prisma Client. **On Windows this often fails with EPERM** because `next dev` and `prisma studio` hold the engine DLL open. The `.d.ts` types are regenerated correctly even when the DLL fails to rewrite, so `tsc --noEmit` passes — but the **runtime engine** is stale until restart.
6. Restart any running `next dev` and `prisma studio` processes. **Always do this after schema migrations** before clicking around in the UI. The compile-time types diverging from the runtime client is a real failure mode encountered Day 3 (PR-status rename) and Day 4 (Supplier.deletedAt addition).
7. Verify with `prisma migrate status`.

Migration `.sql` files are part of the source code. They get reviewed. Their job is to communicate intent to a future reader.

## Seed File Discipline
`prisma/seed.ts` seeds:
- 3 users (admin, sales, purchasing — all `password123`)
- A small set of suppliers + supplier products with varied scores and competing prices for the same productCodes — enough to demonstrate the ranking algorithm during testing. The future bulk-import will replace this seed in real-world deployments.

It does NOT seed:
- `StockSnapshot` (owned by `StockSyncService` — one writer per table)
- `ClientOrder` or any downstream entity (those are user-created)
- `Notification` (those are service-created)
- `PurchaseRequest` / `PurchaseRequestItem` / `PurchaseRequestItemSupplier` (also user-created via push + investigation)

## UI components in use
shadcn/ui components installed:
- `Button`, `Input`, `Label`, `Textarea`, `Card`, `Table`, `Badge`, `Tooltip`, `Dialog`, `Checkbox`, `AlertDialog`, `Popover`, `Command` (cmdk-based), `Input-group` (cmdk dependency)
- `cmdk` is the only npm dep added beyond standard shadcn

Shared components built on top:
- `ProductCombobox` (Sales-side; searches `StockSnapshot` via `/api/products/search`)
- `SupplierProductCombobox` (Purchasing-side; searches `SupplierProduct` via `/api/supplier-products/search` — Day 4)
- `DeleteSupplierButton` (uses AlertDialog for confirmation)

## Style
- TypeScript strict mode, no `any`
- All identifiers in English (UI text may be French where appropriate for HYDEL users)
- Concise inline comments on non-obvious decisions (not line-by-line)
- Files should be short and focused; prefer splitting over mega-files
- shadcn pattern in this project: `<Link className={buttonVariants(...)}>` instead of `<Button asChild>` — the new shadcn ships `@base-ui/react` which removed Slot composition
- Empty `catch {}` blocks are allowed only with the established pattern of "fall back to a generic error message after attempting to extract a server-supplied one"

## After every change
Run `npm run build` (or at minimum `tsc --noEmit`) and fix type errors before declaring done. Commit with a clear message describing the user-visible change AND the architectural concern, e.g. "Add per-item push UI; PurchaseRequestService freezes notes on push".

## Known schema cleanup deferred
- `PurchaseRequest.confirmedAt` is unused and redundant with `investigationDoneAt`. Slated for removal in a future migration; not blocking.
- Day-4 PR investigation migration removes deprecated single-supplier fields from `PurchaseRequestItem` (`confirmedPrice`, `confirmedQuantity`, `confirmedDeliveryDays`, `selectedSupplierId`) once the multi-supplier UI is in place.