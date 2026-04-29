# CLAUDE.md — HYDEL Hydraulique Thesis Project

This file is the operational source of truth for Claude Code working on this codebase. It encodes the user roles, workflows, architectural decisions, and "do not modify" rules that govern the build.

## Project at a Glance
HYDEL Hydraulique currently coordinates Sales and Purchasing via phone calls and an unstructured Google Sheet of supplier prices. The existing Djawahir stock management system is the only source of stock data, and there is no centralized order tracking. This thesis project replaces the coordination gap with an automated, centralized web platform that integrates with Djawahir (read-only) and routes the workflow between Sales and Purchasing.

## Roles (3, exact enum names)
- **SALES:** create / soft-delete their own client orders (only while WORKING). Edit / add / remove line items — only un-pushed items; pushed items are individually frozen but the rest of the order stays editable. Run stock check (auto on create; manual re-check). Write internal notes. Manually push selected non-AVAILABLE items to Purchasing with optional public notes. Fill commercial documents (Bon d'Achat + Proforma Invoice) after Purchasing returns results, generate PDFs. Mark orders as CONFIRMED_BY_CLIENT or DISMISSED.
- **PURCHASING_TEAM:** view PRs (one per order), browse the Product Catalog (autocomplete by productCode → table filters to that product, suppliers naturally ranked by inline score), CRUD on suppliers and supplier products with full V2 fields (Wilaya, types, statuts, multi-phone, brand coverage, category coverage, CRM workflow), set supplier scoring inputs, run ranking, fill per-item investigation results — for **one or more suppliers per item** (foundStatus on the item, plus per-supplier confirmedPrice / confirmedQuantity / confirmedDeliveryDays / supplierNote). Submit investigation back to Sales.
- **ADMIN:** everything + user management (create, edit, deactivate users — role set at creation only, not editable after). Sees system-wide notification view (god-mode) at `/dashboard/notifications` with per-user filter dropdown; cannot mark others' notifications as read.

**No self-registration exists.** Admin creates all user accounts.

## Workflow Lifecycles (three independent dimensions per order)

An order has THREE independent statuses tracked simultaneously:

1. **`OrderStatus`** (workflow position): `DRAFT | STOCK_CHECKED | AWAITING_PURCHASING | PURCHASING_CONFIRMED | PROPOSAL_SENT | PROFORMA_ISSUED | CLOSED`
2. **`OrderConfirmationStatus`** (deal lifecycle): `WORKING | CONFIRMED_BY_CLIENT | DISMISSED`
3. **Per-item lifecycle**: classification (`AVAILABLE | PARTIAL | MISSING | UNKNOWN`) → optional push to Purchasing (frozen) → investigation by Purchasing (one or more suppliers per item; frozen on submit)

`UNKNOWN` is distinct from `MISSING`. `MISSING` means "the product exists in Djawahir's catalog but there's currently zero stock." `UNKNOWN` means "the product code is not in Djawahir's catalog at all" — a signal to Purchasing that this might be a genuinely new product needing a new supplier relationship. Both flow through the same procurement workflow (pushable, notifiable), but they carry different domain meaning. Same process, different label.

**Defense-critical bug fix (Day 5):** the original `classifyItem` collapsed "no snapshot row" (null) and "snapshot exists with qty=0" into the same MISSING branch via `=== null || === 0`. Items not in CSV were silently mis-classified as MISSING. Fixed by splitting the null/undefined branch (UNKNOWN) from the `=== 0` branch (MISSING). Call sites no longer default missing snapshot to qty=0; UNKNOWN clears `unitPrice` to null. Five broken rows backfilled. The `OrderItem.quantityAvailable` column stays `Int @default(0)` non-nullable, so UNKNOWN rows show qty=0 — the status enum is the discriminator and `unitPrice=null` distinguishes them in data. Schema cleanup to make the column nullable for cleaner semantics is in study-later.

Once `confirmationStatus` is `CONFIRMED_BY_CLIENT` or `DISMISSED`, the order is IMMUTABLE — no edits, no deletes, no notes, no pushing items, no re-check, no further status transitions. Closed orders are filtered from the main orders list and shown only in `/dashboard/orders/history`. **Commercial document generation IS still allowed when CONFIRMED_BY_CLIENT** so Sales can issue a Proforma after the deal closes; blocked when DISMISSED.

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
4. `StockCheckService.checkOrder(orderId)` — classifies each item as `AVAILABLE | PARTIAL | MISSING | UNKNOWN`, populates `quantityAvailable` and `unitPrice` from StockSnapshot (UNKNOWN clears `unitPrice` to null), captures `previousStatus` for change detection. **DOES NOT create a PurchaseRequest. DOES NOT send any notification. SKIPS items already pushed to Purchasing** (frozen by contract).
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

When `confirmationStatus != WORKING`: NO edits at all. The detail page is read-only. Commercial document generation IS still available when CONFIRMED_BY_CLIENT (issue Proforma after deal closure); blocked when DISMISSED.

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
- Unit-price resolution by `OrderPricingService` — 3-layer fallback per line:
  1. `OrderItem.unitPrice` (set during stock check from StockSnapshot)
  2. Weighted average of `PurchaseRequestItemSupplier.confirmedPrice × confirmedQuantity` from completed PR investigation
  3. `null` (Sales must enter manually before generation)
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

## Notifications (Day 5 — F3)

`/dashboard/notifications` is role-aware:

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
- `cmdk` and `xlsx` are the only npm deps added beyond standard shadcn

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
- Supplier popover in `PRInvestigationClient.tsx` could show Wilaya + first Type from V2 fields, but requires touching `/api/suppliers/rank` and the PR detail page Server Component to plumb the metadata through. Skipped during Day 5 V2 Step 2 due to file-allowlist discipline.

## Known auth limitations deferred (post-defense)
- JWT staleness: a deactivated user keeps their session valid until JWT expiry. Real-time session invalidation would require a token blacklist or shorter JWT lifetime + DB check on each request. Documented inline in `src/lib/auth.ts`.

## Ranking enhancements deferred (post-defense)
- `workedWithBefore` could fold into the rank score (currently shown as UI metadata only). The Strategy pattern in `SupplierRankingService` makes this swap easy.
- Admin-configurable weights via a `Criteria` object owned by Admin.