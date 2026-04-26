- **SALES:** create / edit / soft-delete their own client orders (only while WORKING and not pushed), fill internal notes, run stock check, push selected items to Purchasing, fill commercial proposals and proforma invoices after Purchasing returns results, generate PDFs, mark orders as CONFIRMED_BY_CLIENT or DISMISSED.
- **PURCHASING_TEAM:** view PRs (one per order), CRUD on suppliers and supplier products, set supplier scoring inputs, run ranking (Day 4+), fill per-item investigation results (foundStatus, confirmedPrice, confirmedQuantity, notes), submit investigation back to Sales.
- **ADMIN:** everything + user management (create, edit, deactivate users).

**No self-registration exists.** Admin creates all user accounts.

## Workflow Lifecycles (three independent dimensions per order)

An order has THREE independent statuses tracked simultaneously:

1. **`OrderStatus`** (workflow position): `DRAFT | STOCK_CHECKED | AWAITING_PURCHASING | PURCHASING_CONFIRMED | PROPOSAL_SENT | PROFORMA_ISSUED | CLOSED`
2. **`OrderConfirmationStatus`** (deal lifecycle): `WORKING | CONFIRMED_BY_CLIENT | DISMISSED`
3. **Per-item lifecycle**: classification (`AVAILABLE | PARTIAL | MISSING`) → optional push to Purchasing (frozen) → optional response from Purchasing (frozen)

Once `confirmationStatus` is `CONFIRMED_BY_CLIENT` or `DISMISSED`, the order is IMMUTABLE — no edits, no deletes, no notes, no pushing items, no re-check, no further status transitions. Closed orders are filtered from the main orders list and shown only in `/dashboard/orders/history`.

## Order Creation Flow
POST /api/orders coordinates insert + stock check (CLASSIFICATION ONLY — no auto-PR, no auto-notification):
1. Validate input
2. Create ClientOrder + OrderItems in a Prisma transaction. Capture optional `salesInternalNote` per order and per item.
3. `StockSyncService.syncFromDjawahir()` — try/catch; log failure, continue (bulkhead pattern)
4. `StockCheckService.checkOrder(orderId)` — classifies each item as AVAILABLE / PARTIAL / MISSING, populates `quantityAvailable` and `unitPrice` from StockSnapshot, captures `previousStatus` for change detection. **DOES NOT create a PurchaseRequest. DOES NOT send any notification.**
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
5. Create one `PurchaseRequestItem` per pushed `OrderItem` with `quantityNeeded = quantityRequested - quantityAvailable`.
6. Order's `OrderStatus` transitions to `AWAITING_PURCHASING` (if not already).
7. Send ONE `MISSING_ITEMS` notification to all PURCHASING_TEAM users per push event.

Sales can do additional batched pushes later (e.g., after re-check exposes new MISSING items). Each batch sends one notification.

## Purchasing Investigation Flow
Purchasing's PR list is grouped by order. PR detail page shows:
- Originating order client info (read-only context)
- Frozen `salesToPurchasingNote` (per-order)
- Per pushed item: frozen `salesToPurchasingNote` (per-item) + editable form fields:
  - `foundStatus`: FOUND | NOT_FOUND | PARTIAL
  - `confirmedPrice`
  - `confirmedQuantity`
  - `purchasingNote` (per item, frozen on submit)
- Editable `purchasingOrderNote` (per PR, frozen on submit)
- "Submit Investigation" button (with confirmation modal)

On submit:
1. All filled fields freeze (per-item and per-PR notes, statuses, prices, quantities)
2. PR `status` transitions to `INVESTIGATION_DONE`. `investigationDoneAt` set.
3. Order's `OrderStatus` transitions to `PURCHASING_CONFIRMED`.
4. Send `STOCK_CONFIRMED` notification to the SALES user who created the original order.

Once submitted, Purchasing can view the PR but not edit it.

## Re-check Stock Behavior
"Re-check stock" button on order detail page (Sales, while order is `WORKING`):
- Re-runs `StockSyncService` + `StockCheckService` for the order
- Re-classifies ONLY items that have NOT been pushed to Purchasing (`pushedToPurchasingAt IS NULL`). Pushed items stay frozen at their push-time classification.
- For each re-classified item, captures `previousStatus`. The UI shows a banner "Stock has changed since the last check: N items have new availability" and a per-row "Changed" badge for items whose status differs.
- Does NOT decrement `StockSnapshot`. Stock state is read-only from our system. An order is not a stock reservation. Stock changes only when Djawahir's CSV changes.

## Note Types — three distinct kinds, each with its own visibility and freezing rules

| Type | Field name(s) | Who writes | When | Visible to | Editable after creation? |
|------|---------------|------------|------|-----------|--------------------------|
| Sales internal | `ClientOrder.salesInternalNote` + `OrderItem.salesInternalNote` | Sales | While creating/editing the order | Sales only (and Admin) | Yes, until the order is CONFIRMED_BY_CLIENT or DISMISSED |
| Sales-to-Purchasing | `ClientOrder.salesToPurchasingNote` + `OrderItem.salesToPurchasingNote` | Sales | At the moment of pushing items | Everyone | NO — frozen at push time. Per-order note is one-shot (first push only). |
| Purchasing-to-Sales | `PurchaseRequest.purchasingOrderNote` + `PurchaseRequestItem.purchasingNote` | Purchasing | While investigating | Everyone | NO — frozen when "Submit Investigation" is clicked |

## Editing an Order
While `confirmationStatus = WORKING`:
- Client info (name, email, phone) — always editable
- `salesInternalNote` (per order) — always editable
- Per-item `salesInternalNote` — always editable
- Line items (add / modify / remove) — only items with `pushedToPurchasingAt IS NULL`. Pushed items are frozen at the order level too (their data is now part of an active investigation).
- Editing or adding a line item triggers a re-check of the order's UNPUSHED items only (per Re-check Stock Behavior above).

When `confirmationStatus != WORKING`: NO edits at all. The detail page is read-only.

## Confirm / Dismiss Order
Sales clicks "Confirm Order" or "Dismiss Order" button on the detail page. A confirmation modal appears:
> "Are you sure you want to mark this order as CONFIRMED / DISMISSED? This action cannot be undone."
> [Cancel] [OK]

On OK:
- `confirmationStatus` flips to `CONFIRMED_BY_CLIENT` or `DISMISSED`
- `confirmedAt = now`, `confirmedById = user.id`
- The order disappears from `/dashboard/orders` and appears in `/dashboard/orders/history`
- All write paths block immediately

Confirm happens AFTER the proforma is signed and returned by the client. Dismiss happens when the client backs out.

## 4 Supplier Ranking Criteria (locked — overrides the French cahier)
Weighted sum of FOUR criteria, all on a 0-5 scale, in strict priority order w₁ > w₂ > w₃ > w₄:
1. Payment flexibility (`Supplier.paymentFlexibilityScore`, Float 0-5, default 2.5, Purchasing-edited) — weight w₁ = 0.40
2. Product availability (`Supplier.availabilityScore`, Float 0-5, default 2.5, Purchasing-edited) — weight w₂ = 0.30
3. Price (`SupplierProduct.unitPrice`, Decimal DA, min-max normalized across competing offers and scaled to 0-5 at ranking time) — weight w₃ = 0.20
4. Customer service (`Supplier.customerServiceScore`, Float 0-5, default 2.5, Purchasing-edited) — weight w₄ = 0.10

Weights sum to 1.0 and respect strict priority ordering. Configurable later, hardcoded in the service for now.

Edge case: if only one supplier offers a product (min == max for that product's competing prices), priceScore = 1.0 (cannot meaningfully normalize a single value).

## Djawahir CSV Integration
- Djawahir auto-exports a CSV file to `process.env.DJAWAHIR_CSV_PATH` every ~5 minutes.
- Local dev path: `E:/CS/PFE/hydel-app/djawahir-sync/djawahir-export.csv`
- Required CSV columns (the contract): `productCode`, `productName`, `quantityInStock`, `unitPrice` (the price column was added Day 3).
- `StockSyncService` reads the file, parses with papaparse, upserts every row into `StockSnapshot`.
- mtime-cached: skip the parse + upsert if the file's modification timestamp hasn't changed since the last sync.
- Sync is triggered on demand: order creation, manual "Re-check stock" button, and the product-search typeahead. No background polling.
- Sync NEVER decrements `quantityInStock`. Our system is a read-only consumer of Djawahir's stock state.

## Files Claude Code MUST NOT MODIFY (the student writes these by hand)
- `src/domain/services/StockCheckService.ts`
- `src/domain/services/SupplierRankingService.ts` (when created — Day 4)
- `src/middleware.ts`
- `src/lib/rbac.ts`
- The proforma PDF tax/total calculation logic (when created — Day 5; specific file TBD)

If a task requires touching these, STOP and tell the student to write it manually.

## Migration Command Policy
The interactive `prisma migrate dev` command does NOT work cleanly in non-interactive AI-agent sessions when migrations require user prompts (e.g., enum value rename, which Prisma interprets as data-loss-risk).

When a migration is needed:
1. Run `prisma migrate dev --create-only --name <name>` to scaffold the migration folder + SQL without applying it.
2. Inspect the generated `migration.sql`. If Prisma generated DROP+RECREATE for an enum value rename, hand-edit it to use `ALTER TYPE "EnumName" RENAME VALUE 'OLD' TO 'NEW';` for clarity (it reads as the actual operation we performed).
3. Apply with `prisma migrate deploy`.
4. Run `prisma generate` to refresh the Prisma Client.
5. Verify with `prisma migrate status`.

Migration `.sql` files are part of the source code. They get reviewed. Their job is to communicate intent to a future reader.

## Seed File Discipline
`prisma/seed.ts` seeds:
- 3 users (admin, sales, purchasing — all `password123`)
- 3 suppliers with neutral 2.5 scores (will be removable once supplier UI ships)
- 6 SupplierProduct rows (will be removable once supplier UI ships)

It does NOT seed:
- `StockSnapshot` (owned by `StockSyncService` — one writer per table)
- `ClientOrder` or any downstream entity (those are user-created)
- `Notification` (those are service-created)

## Style
- TypeScript strict mode, no `any`
- All identifiers in English (UI text may be French where appropriate for HYDEL users)
- Concise inline comments on non-obvious decisions (not line-by-line)
- Files should be short and focused; prefer splitting over mega-files
- shadcn pattern in this project: `<Link className={buttonVariants(...)}>` instead of `<Button asChild>` — the new shadcn ships `@base-ui/react` which removed Slot composition

## After every change
Run `npm run build` (or at minimum `tsc --noEmit`) and fix type errors before declaring done. Commit with a clear message describing the user-visible change AND the architectural concern, e.g. "Add per-item push UI; PurchaseRequestService freezes notes on push".