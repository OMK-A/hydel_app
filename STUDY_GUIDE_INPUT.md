# HYDEL Codebase — Study Tour Report

This document is **input** for the mentor's defense-grade study guide.
It states what's actually in the repository on Day-5 — patterns,
public surfaces, and the load-bearing decisions a juror is likely
to ask about.

A small in-file annotation pass was completed in the same session:
`// DEFENSE:` markers flag defense-critical decisions, `// STUDY-LATER:`
markers flag known limitations deferred post-defense. Sections 8 and 9
collect them into checklists.

---

## 1. Repository overview

```
hydel-app/
├── prisma/
│   ├── schema.prisma          ← 13 models, 7 enums, 9 migrations
│   ├── migrations/            ← timestamped SQL migrations
│   └── seed.ts                ← 3 users + 5 D1 suppliers + 13 products
├── src/
│   ├── app/
│   │   ├── (auth)/login/      ← public
│   │   ├── api/               ← Route Handlers (POST/PATCH/DELETE/GET)
│   │   └── dashboard/         ← every protected page
│   ├── components/
│   │   ├── dashboard/         ← Sidebar, Header
│   │   ├── orders/            ← ProductCombobox (Sales-side)
│   │   ├── pdf/               ← @react-pdf/renderer template
│   │   ├── ui/                ← shadcn-generated; do not modify
│   │   └── SupplierProductCombobox.tsx
│   ├── domain/services/       ← 7 services (the business core)
│   ├── lib/                   ← auth, prisma, rbac, format, constants
│   ├── middleware.ts          ← RBAC layer 1
│   └── types/next-auth.d.ts   ← module augmentation
├── scripts/
│   └── import-supplier-directory.ts
├── data/seed/                 ← Annuaire Fournisseurs xlsx
├── djawahir-sync/             ← CSV import drop folder (sample tracked)
└── CLAUDE.md                  ← operational source of truth
```

### Runtime npm dependencies
`@base-ui/react`, `@prisma/client`, `@react-pdf/renderer`, `bcryptjs`,
`class-variance-authority`, `clsx`, `cmdk`, `lucide-react`, `next`
(15.5), `next-auth` (v4), `next-themes`, `papaparse`, `prisma` (6.19),
`react`/`react-dom` (19), `shadcn`, `sonner`, `tailwind-merge`,
`tw-animate-css`, `xlsx`, `zod`.

### Dev dependencies
`@tailwindcss/postcss`, `@types/{bcryptjs,node,papaparse,react,react-dom}`,
`dotenv`, `eslint`, `eslint-config-next`, `tailwindcss`, `tsx`,
`typescript`.

### npm scripts (`package.json`)
| Script | Command |
|---|---|
| `dev`   | `next dev` |
| `build` | `next build` |
| `start` | `next start` |
| `lint`  | `eslint` |
| `prisma.seed` | `tsx prisma/seed.ts` (configured under the `prisma` key) |

### Environment variables actually consumed
- `DATABASE_URL` (Postgres connection — read by Prisma's datasource)
- `DJAWAHIR_CSV_PATH` (StockSyncService + audit log)
- `NEXTAUTH_URL`, `NEXTAUTH_SECRET` (consumed by NextAuth implicitly)
- `NODE_ENV` (Prisma client logging level + dev-mode singleton cache)

---

## 2. Database schema overview

`prisma/schema.prisma`. **13 models, 7 enums, 9 migrations.**

### Enums
| Enum | Values |
|---|---|
| `Role` | `SALES`, `PURCHASING_TEAM`, `ADMIN` |
| `OrderStatus` | `DRAFT`, `STOCK_CHECKED`, `AWAITING_PURCHASING`, `PURCHASING_CONFIRMED`, `PROPOSAL_SENT`, `PROFORMA_ISSUED`, `CLOSED` |
| `ItemStatus` | `AVAILABLE`, `MISSING`, `PARTIAL`, `UNKNOWN` |
| `PurchaseRequestStatus` | `PENDING`, `IN_PROGRESS`, `RESOLVED`, `CONFIRMED_BY_SALES`, `DISMISSED_BY_SALES` |
| `NotificationType` | `MISSING_ITEMS`, `STOCK_CONFIRMED`, `NEW_ASSIGNMENT`, `GENERIC` |
| `OrderConfirmationStatus` | `WORKING`, `CONFIRMED_BY_CLIENT`, `DISMISSED` |
| `ItemFoundStatus` | `FOUND`, `NOT_FOUND`, `PARTIAL` |
| `SupplierTypeKind` | `IMPORTATEUR`, `FABRICANT`, `DISTRIBUTEUR`, `REVENDEUR` (V2) |
| `SupplierStatut` | `INTERESSANT`, `A_RAPPELER`, `A_VISITER`, `DEJA_AVANCE` (V2) |

### Models (summary)
| Model | Fields | Notable |
|---|---:|---|
| `User` | 8 | `email @unique`; `isActive` is auth gate; no self-registration |
| `ClientOrder` | 14 | dual status (`status` workflow + `confirmationStatus` lifecycle); soft-deleted via `deletedAt` |
| `OrderItem` | 11 | `pushedToPurchasingAt` freezes individual rows; `previousStatus` drives the "Changed" banner on re-check |
| `StockCheckSession` | 5 | audit log of every stock check |
| `StockSnapshot` | 4 | `productCode` is PK; one writer (StockSyncService) |
| `Supplier` | 22 | scores (3) + V2 fields (12) + 5 child relations; soft-deleted |
| `SupplierProduct` | 6 | `@@index([productCode])` for the rank query |
| `PurchaseRequest` | 9 | one-per-order (lazy); cascade-closed by order confirm/dismiss |
| `PurchaseRequestItem` | 6 | per-item `foundStatus` + free `purchasingNote` |
| `PurchaseRequestItemSupplier` | 8 | replaced single-supplier columns Day-4 |
| `Notification` | 7 | `@@index([recipientId, isRead])` for unread-count query |
| `CommercialProposal` | 7 | Bon d'Achat (HT-only); `orderId @unique` |
| `ProformaInvoice` | 8 | `invoiceNumber @unique`; `taxRate=0` per HT-only policy |
| `SupplierPhone` | 4 | label/number; `@@index([supplierId])` |
| `SupplierTypeAssignment` | 3 | `@@unique([supplierId, type])` |
| `SupplierStatutAssignment` | 3 | `@@unique([supplierId, statut])` |
| `SupplierBrandCoverage` | 5 | family + free-text brand list |
| `SupplierCategoryCoverage` | 5 | `@@unique([supplierId, category, subCategory])` + compound index on `(category, subCategory)` |

### Migration history
`9` migrations total, named with timestamp + intent:
1. `init` — first cut
2. `align_with_spec_3roles_floatscores` — narrow role enum, scores → Float
3. `add_notes_confirmation_lifecycle_pricing` — note fields, confirmationStatus, freeze flags
4. `add_unknown_item_status` — UNKNOWN added to `ItemStatus`
5. `rename_pr_status_values_add_confirmed_by_sales` — terminal-state rename
6. `enable_unaccent` — Postgres extension for accent-insensitive search
7. `add_supplier_soft_delete` — `Supplier.deletedAt`
8. `multi_supplier_per_pr_item` — multi-supplier per PR item; drops deprecated columns
9. `supplier_directory_v2` — V2 fields + 5 child models (Day-5)

### Postgres extensions
- `unaccent` — used by `/api/products/search` and `/api/supplier-products/search` via `prisma.$queryRaw`. Required because Prisma's `mode: "insensitive"` does not handle diacritics.

---

## 3. Domain services (`src/domain/services/`)

### `StockSyncService.ts` (~150 lines)

- **Public surface:** `StockSyncService.syncFromDjawahir(): Promise<SyncResult>`.
- **Responsibility:** read the Djawahir CSV at `DJAWAHIR_CSV_PATH`,
  parse with papaparse, upsert every row into `StockSnapshot`.
- **Patterns:** Anti-Corruption Layer (DDD) — only this file knows the
  CSV row shape. Façade over the import. mtime-cached to skip the
  parse + upsert when the file is unchanged.
- **Cross-references:** called by `POST /api/orders` and `POST /api/orders/[id]/recheck-stock`. Bulkheaded — failure is logged and swallowed.
- **Notable:** no decrement of `quantityInStock` ever — the app is a read-only consumer. Per-row upserts via `Promise.all` (small row counts; `createMany`/`updateMany` rewrite is a v2 study item).

### `StockCheckService.ts` (~180 lines, protected file)

- **Public surface:** `StockCheckService.checkOrder(orderId, triggeredByUserId): Promise<CheckResult>`. Plus internal pure `classifyItem`.
- **Responsibility:** classify each `OrderItem` against the current `StockSnapshot` and persist results in one transaction.
- **Patterns:** GRASP Controller for the CheckProductAvailability system operation. High Cohesion, Information Expert, Low Coupling.
- **Cross-references:** called by `POST /api/orders` and `POST /api/orders/[id]/recheck-stock`. Does NOT create PRs (that's a manual Sales action — see `PurchaseRequestService`). Skips already-pushed items by contract.
- **Defense-critical:** `classifyItem` distinguishes UNKNOWN (no snapshot row) from MISSING (snapshot exists with qty=0). The original buggy version collapsed both into MISSING; Day-5 fix split them. UNKNOWN clears `unitPrice` to `null`.

### `SupplierRankingService.ts` (~225 lines, protected file)

- **Public surface:** `SupplierRankingService.rankSuppliersFor(productCode, criteria?): Promise<RankedSupplier[]>`. Pure helper `computePriceScore(price, allPrices)` exported for unit tests. `DEFAULT_CRITERIA` weight bundle.
- **Responsibility:** weighted multi-criteria scoring of every supplier offering a productCode; assigns competition-style rank with shared ties.
- **Patterns:** GRASP Controller; Strategy via the `criteria` parameter (weights live behind a swappable bundle); Information Expert; Low Coupling.
- **The four criteria:** Payment flexibility (w₁=0.40), Availability (w₂=0.30), Price (w₃=0.20, min-max-normalized to 0-5), Customer service (w₄=0.10). Strict `w₁ > w₂ > w₃ > w₄` per the cahier.
- **Edge case:** `min === max` → `priceScore = 1.0` (neutral, not 5).
- **Cross-references:** called by `GET /api/suppliers/rank` and the Supplier Research / Catalog pages. Soft-deleted suppliers (`deletedAt !== null`) are filtered at the query level.
- **Defense-critical:** the `productName` fallback (`OR: [{ productCode }, { productName: { equals, mode: "insensitive" }}]`). Without it, free-text-named OrderItems push their name as productCode and ranking can never match the real catalog. See FIX-PR-SUPPLIER-RECOMMENDATION work item.

### `PurchaseRequestService.ts` (~180 lines)

- **Public surface:** `PurchaseRequestService.pushItemsToPurchasing(payload): Promise<PushResult>`.
- **Responsibility:** persist Sales' explicit "push items to Purchasing" action. Freezes the relevant notes/timestamps, creates-or-appends the PR, fires one `MISSING_ITEMS` notification per push event.
- **Patterns:** Information Expert (owns the freeze logic + PR upsert). Atomic via `prisma.$transaction`.
- **Cross-references:** called from `POST /api/orders/[id]/push-to-purchasing`. Calls `NotificationService.notifyRole("PURCHASING_TEAM", …)`.
- **Defense-critical:** the per-order `salesToPurchasingNote` is one-shot (set only on the FIRST push; subsequent pushes don't rewrite it because Purchasing has already read it).

### `NotificationService.ts` (~80 lines)

- **Public surface:** `notifyUser(userId, payload)`, `notifyRole(role, payload)`.
- **Responsibility:** Façade over notification persistence so callers don't sprawl `prisma.notification.create` everywhere.
- **Patterns:** GoF Façade; Protected Variations — adding email or websocket fan-out becomes a one-file change.
- **Cross-references:** called from `PurchaseRequestService.pushItemsToPurchasing` and the PR submit endpoint.

### `OrderPricingService.ts` (~140 lines, protected file)

- **Public surface:** `resolveUnitPriceForOrderItem(itemId)`, `resolveUnitPricesForOrder(orderId): Promise<Map>`.
- **Responsibility:** three-layer fallback that resolves the "best available" unit price for commercial-document pre-fill.
  1. `OrderItem.unitPrice` (Djawahir) if non-null
  2. quantity-weighted average of supplier `confirmedPrice` × `confirmedQuantity` if any PR-supplier rows exist
  3. `null` (the PDF renders "—" + footnote)
- **Patterns:** Information Expert; Pure (Prisma-only).
- **Cross-references:** called by the order detail Server Component to seed `CommercialDocumentDialog`. The PDF is rendered from these resolved prices.

### `DocumentNumberService.ts` (~50 lines)

- **Public surface:** `generateProposalNumber()`, `generateProformaNumber()`.
- **Responsibility:** generate `HYD-{prefix}-{seq6}/{MM}/{YYYY}` document numbers.
- **STUDY-LATER:** `count + 1` is racy under concurrent generation. Acceptable for thesis-scale single-user generation; future hardening would use Postgres `nextval()`.
- **Cross-references:** called from the commercial-document POST route.

---

## 4. Technical services (`src/lib/`)

### `lib/prisma.ts`
Façade-singleton over Prisma. `globalThis` cache survives Next.js dev-mode HMR reloads (otherwise the Postgres connection pool exhausts within minutes of code edits).

### `lib/auth.ts`
NextAuth options. JWT strategy (no DB lookup per request), credentials provider, generic-null on every failure mode (DEFENSE: no info leak between "no such email" and "wrong password"). `isActive` rejection happens here. Adds `id` and `role` to the JWT and session.

### `lib/rbac.ts` (protected file)
`getCurrentUser()`, `requireAuth()`, `requireRole(roles)`. Layer 2 of the defense-in-depth pair. Indirection: pages don't import NextAuth directly.

### `lib/order-status.ts`
Pure status-to-Badge-style mapping. Five exported functions matching the five status enums. Reused across list, detail, and history pages.

### `lib/format.ts`
DZD currency helpers. Two exports: `formatDZD(value | null)` (with " DZD" suffix) and `formatDZDNumber` (no suffix, for PDF cells whose column header already says "HT").

### `lib/hydel-company.ts`
HYDEL identity defaults for the document header. Pure data; loaded as the initial value for the company section in the commercial-document dialog so the user can override per-document.

### `lib/supplier-constants.ts`
V2 taxonomy constants:
- 58 `WILAYAS`
- 12 `SUPPLIER_BRAND_FAMILIES`
- 33 `PRODUCT_CATEGORIES`
- ~150 sub-categories under `PRODUCT_SUBCATEGORIES_BY_CATEGORY`
- `subCategoriesFor(category)` helper
- `SUPPLIER_TYPE_OPTIONS` / `SUPPLIER_STATUT_OPTIONS` label maps
Imported by SupplierForm, suppliers list, the Catalog page, and the importer.

### `lib/utils.ts`
Tailwind class-merging helper (`cn`) — shadcn convention. clsx + twMerge.

### `middleware.ts` (protected file)
Re-export of `next-auth/middleware` with a `matcher: ["/dashboard/:path*"]`. Authentication only; no role-checking here (that's `requireRole` in pages).

### `types/next-auth.d.ts`
Module augmentation that adds `id` and `role` to the `Session.user` shape so TypeScript sees them on `session.user.role`.

---

## 5. API routes (`src/app/api/**/route.ts`)

### Auth
- **GET/POST `/api/auth/[...nextauth]`** — NextAuth catch-all (signin, signout, csrf, session).

### Orders
- **POST `/api/orders`** — Sales creates an order. zod-validates, runs `StockSyncService` then `StockCheckService.checkOrder` (both bulkheaded — never fail the create). Returns `{ id }`.
- **PATCH `/api/orders/[id]/items`** — full-state edit of un-pushed items. **Inlines its own classification** rather than calling `StockCheckService` (STUDY-LATER: refactor into the service with a where filter).
- **PATCH `/api/orders/[id]/sales-note`** — Sales internal note (TYPE-1).
- **PATCH `/api/orders/[id]/items/[itemId]/sales-note`** — per-item internal note (TYPE-1, editable on pushed items).
- **POST `/api/orders/[id]/push-to-purchasing`** — delegate to `PurchaseRequestService.pushItemsToPurchasing`.
- **POST `/api/orders/[id]/recheck-stock`** — re-runs sync + check on un-pushed items.
- **POST `/api/orders/[id]/confirm`** — flips `confirmationStatus` to `CONFIRMED_BY_CLIENT` + cascades any open PR to `CONFIRMED_BY_SALES` in one transaction.
- **POST `/api/orders/[id]/dismiss`** — same shape as confirm, cascades to `DISMISSED_BY_SALES`.
- **POST `/api/orders/[id]/commercial-document`** — generates Bon d'Achat or Pro-forma. Renders PDF via `@react-pdf/renderer` `renderToBuffer`, persists `CommercialProposal` or `ProformaInvoice`, returns the PDF as a download.

### Purchase Requests
- **POST `/api/purchase-requests/[prId]/submit`** — Purchasing finalizes investigation. Freezes per-item, per-supplier, per-PR notes, transitions PR to RESOLVED, advances order to PURCHASING_CONFIRMED, fires STOCK_CONFIRMED notification.

### Suppliers
- **GET/POST `/api/suppliers`** — list active / create new (with V2 children, transactionally).
- **GET/PATCH/DELETE `/api/suppliers/[id]`** — full V2 detail / partial update with array-replace strategy / soft-delete.
- **POST/PATCH/DELETE `/api/suppliers/[id]/products[/{id}]`** — per-supplier product CRUD.
- **GET `/api/suppliers/rank?productCode=X`** — thin Controller over `SupplierRankingService.rankSuppliersFor`.

### Searches
- **GET `/api/products/search?q=…`** — Sales' StockSnapshot autocomplete; `requireAuth`. Triggers a sync first (bulkheaded).
- **GET `/api/supplier-products/search?q=…`** — Catalog's SupplierProduct autocomplete; `requireRole(["PURCHASING_TEAM","ADMIN"])`. DISTINCT by productCode via Postgres `DISTINCT ON`.

### Notifications
- **POST `/api/notifications/[id]/read`** — mark single read; 403 unless current user is the recipient.
- **POST `/api/notifications/read-all`** — bulk mark current user's unread.

### Admin
- **POST `/api/admin/users`** — create user (bcrypt hash, email-uniqueness friendly 400).
- **PATCH `/api/admin/users/[id]`** — update name + email only. Role + password not editable through this endpoint.
- **POST `/api/admin/users/[id]/toggle-active`** — flip `isActive`; rejects self-deactivation server-side.

---

## 6. UI pages (`src/app/dashboard/`)

| URL | Component split | Role(s) |
|---|---|---|
| `/dashboard` | Server | All |
| `/dashboard/orders` | Server | SALES, ADMIN |
| `/dashboard/orders/new` | Server hosting `NewOrderForm` (Client) | SALES, ADMIN |
| `/dashboard/orders/[id]` | Server (`page.tsx`) → `OrderDetailClient` (Client, ~900 lines, 7 sections) plus modals: `PushModal`, `ConfirmDismissModal`, `EditOrderModal`, `CommercialDocumentDialog` | SALES (own), ADMIN |
| `/dashboard/orders/history` | Server | SALES (own), ADMIN |
| `/dashboard/purchase-requests` | Server | PURCHASING_TEAM, ADMIN |
| `/dashboard/purchase-requests/[prId]` | Server → `PRInvestigationClient` (Client, ~1100 lines) | PURCHASING_TEAM, ADMIN |
| `/dashboard/purchase-requests/history` | Server | PURCHASING_TEAM, ADMIN |
| `/dashboard/suppliers` | Server (with GET-form filters) | PURCHASING_TEAM, ADMIN |
| `/dashboard/suppliers/new` | Server hosting `SupplierForm` | PURCHASING_TEAM, ADMIN |
| `/dashboard/suppliers/[id]/edit` | Server → `SupplierForm` + `SupplierProductsManager` | PURCHASING_TEAM, ADMIN |
| `/dashboard/suppliers/products` | Server hosting `CatalogProductPicker` (Client) | PURCHASING_TEAM, ADMIN |
| `/dashboard/admin/users` | Server hosting per-row `ToggleActiveButton` (Client) | ADMIN |
| `/dashboard/admin/users/new` | Server hosting `UserForm` | ADMIN |
| `/dashboard/admin/users/[id]/edit` | Server hosting `UserForm` | ADMIN |
| `/dashboard/notifications` | Server hosting `NotificationsClient` (Client) | All |

The dashboard layout (`src/app/dashboard/layout.tsx`) is a Server Component that runs `requireAuth()` and `prisma.notification.count` for the unread badge, then renders `Sidebar` + `Header` + `<main>{children}</main>`.

Two flows worth tracing in detail:

### Order detail (Sales-side)
1. `page.tsx` fetches the order + items + PRs + supplier rows. Calls `resolveUnitPricesForOrder` to seed the commercial-document dialog.
2. Decimal → number conversion at the boundary (Prisma Decimals aren't JSON-serializable).
3. Renders `OrderDetailClient` with the JSON-safe view model + `documentLines` for the dialog.

### PR investigation (Purchasing-side)
1. `page.tsx` fetches the PR + parent order + items + suppliers.
2. `readOnly` is `true` if PR status is terminal OR parent order is non-WORKING.
3. `PRInvestigationClient` renders the per-item supplier picker (calls `/api/suppliers/rank`), draft state for each item's suppliers, and a Submit button that POSTs the full investigation.

---

## 7. Shared components (`src/components/`, excluding `ui/`)

### `dashboard/sidebar.tsx`
Role-conditional nav. Three NAV_BY_ROLE arrays (SALES / PURCHASING_TEAM / ADMIN). Renders a small red badge when `unreadNotificationCount > 0` (capped "99+").

### `dashboard/header.tsx`
Top bar with user info + sign-out button. Client Component because `next-auth/react`'s `signOut` runs in the browser.

### `orders/ProductCombobox.tsx`
Sales-side autocomplete searching Djawahir's StockSnapshot. Free-text fallback for products not in StockSnapshot — stores the typed string as both productCode and productName. Pairs with `SupplierRankingService`'s productName fallback.

### `SupplierProductCombobox.tsx`
Catalog/Research autocomplete searching `SupplierProduct`. Distinct by productCode. Wider popover (`min-w-[500px]`) so long French product names don't clip. Hits `/api/supplier-products/search`.

### `pdf/CommercialDocumentPDF.tsx` (protected file)
Single-template `@react-pdf/renderer` document for Bon d'Achat AND Pro-forma. Discriminated by `type: "proposal" | "proforma"`. HT-only by design (no IVA, no TTC). Differences:
- Title text
- Bon d'Achat hides the "Expire le" line and renders a full-width client signature block ("Bon pour accord" + "Date : _____________") at the bottom
- Pro-forma keeps the validity date line and renders no signature block

Server-only — never add `"use client"`.

---

## 8. Defense-critical code locations (`DEFENSE:` markers)

| File:line | Topic |
|---|---|
| `prisma/schema.prisma:43` | UNKNOWN ≠ MISSING — distinct enum semantics |
| `src/middleware.ts:10` | Defense-in-depth, layer 1 (auth) |
| `src/lib/rbac.ts:2` | Defense-in-depth, layer 2 (authorization) |
| `src/lib/auth.ts:17` | Generic-null at every credential failure — no info leak |
| `src/domain/services/StockSyncService.ts:4` | Anti-Corruption Layer over Djawahir CSV |
| `src/domain/services/StockCheckService.ts:52` | UNKNOWN/MISSING split (Day-5 bug fix) |
| `src/domain/services/StockCheckService.ts:105` | Skip pushed items — frozen by contract |
| `src/domain/services/SupplierRankingService.ts:163` | productName fallback for free-text items |
| `src/domain/services/PurchaseRequestService.ts:4` | Push is Sales-driven, not a side-effect of stock check |
| `src/domain/services/OrderPricingService.ts:5` | Three-layer fallback mirrors three universes of product data |
| `src/components/pdf/CommercialDocumentPDF.tsx:9` | HT-only is a deliberate spec choice |
| `src/app/api/orders/route.ts:5` | Bulkhead pattern in order creation |
| `src/app/api/orders/[orderId]/confirm/route.ts:4` | Cascade rule on order confirmation |
| `src/app/api/orders/[orderId]/commercial-document/route.ts:4` | HT-only PDF + WORKING/CONFIRMED gate |
| `src/app/api/purchase-requests/[prId]/submit/route.ts:7` | Irreversibility on investigation submit |
| `src/app/api/admin/users/route.ts:2` | bcrypt cost 10, no plain-password roundtripping |
| `src/app/api/admin/users/[userId]/toggle-active/route.ts:2` | No self-deactivation |
| `src/app/api/notifications/[notificationId]/read/route.ts:3` | Recipient-only ownership check |

---

## 9. Known limitations and study-later items (`STUDY-LATER:` markers)

| File:line | Item |
|---|---|
| `prisma/schema.prisma:160` | `OrderItem.quantityAvailable Int @default(0)` is non-nullable; UNKNOWN rows stay 0 — schema cleanup deferred |
| `prisma/schema.prisma:271` | `PurchaseRequest.confirmedAt` unused; redundant with `investigationDoneAt` |
| `src/app/api/orders/[orderId]/items/route.ts:5` | Inline classification duplicates `StockCheckService.classifyItem`; refactor into a `where`-filtered service call |
| `src/app/dashboard/orders/[id]/OrderDetailClient.tsx:15` | 900+ lines — split into smaller components |
| `src/app/dashboard/purchase-requests/[prId]/PRInvestigationClient.tsx:12` | 1100+ lines — split into smaller components |
| `src/domain/services/DocumentNumberService.ts:13` | `count + 1` racy under concurrent generation; switch to Postgres `nextval()` |
| `src/domain/services/NotificationService.ts:12` | `notifyRole` uses N inserts; switch to `createManyAndReturn` if user counts grow |

---

## 10. Per-feature trace

The seven spec features mapped to their implementing files:

### Feature 1 — User authentication and RBAC
- Auth config: `src/lib/auth.ts`
- Type augmentation: `src/types/next-auth.d.ts`
- Login page: `src/app/(auth)/login/page.tsx`
- Middleware (layer 1): `src/middleware.ts`
- Page-level guard (layer 2): `src/lib/rbac.ts`
- User CRUD UI: `src/app/dashboard/admin/users/**`
- User CRUD API: `src/app/api/admin/users/**`
- Sidebar role-gating: `src/components/dashboard/sidebar.tsx`
- **Data flow:** login → NextAuth credentials → `authorize()` → JWT bearing `{id, role}` → middleware redirects unauth requests → `requireRole` redirects unauthorized roles → page renders.

### Feature 2 — Order creation + push-to-Purchasing
- Order model: `prisma/schema.prisma` (ClientOrder, OrderItem)
- Create UI: `src/app/dashboard/orders/new/{page,NewOrderForm}.tsx`
- Create API: `src/app/api/orders/route.ts`
- Stock sync: `src/domain/services/StockSyncService.ts`
- Stock check: `src/domain/services/StockCheckService.ts`
- Push UI (modal): `src/app/dashboard/orders/[id]/PushModal.tsx`
- Push API: `src/app/api/orders/[orderId]/push-to-purchasing/route.ts`
- Push service: `src/domain/services/PurchaseRequestService.ts`
- Notifications: `src/domain/services/NotificationService.ts`
- **Data flow:** form submit → POST /api/orders → sync + classify → return id → detail page → checkbox + push → POST push-to-purchasing → service freezes notes + creates PR + notifies role.

### Feature 3 — Procurement investigation
- PR list: `src/app/dashboard/purchase-requests/page.tsx`
- PR detail Server Component: `src/app/dashboard/purchase-requests/[prId]/page.tsx`
- PR investigation Client: `src/app/dashboard/purchase-requests/[prId]/PRInvestigationClient.tsx`
- Submit API: `src/app/api/purchase-requests/[prId]/submit/route.ts`
- Multi-supplier model: `PurchaseRequestItemSupplier` in schema
- **Data flow:** Purchasing opens PR → picks suppliers via SupplierPicker → fills per-item + per-supplier fields → Submit → endpoint freezes everything in one transaction + advances order → STOCK_CONFIRMED notification.

### Feature 4 — Supplier ranking algorithm
- Algorithm: `src/domain/services/SupplierRankingService.ts`
- API: `src/app/api/suppliers/rank/route.ts`
- UI consumers:
  - `src/app/dashboard/suppliers/products/page.tsx` (Catalog — inline duplicate of formula across many products)
  - `src/app/dashboard/purchase-requests/[prId]/PRInvestigationClient.tsx` (PR investigation supplier picker — calls the rank API)
- **Data flow:** UI → /api/suppliers/rank?productCode=X → service queries SupplierProduct (with `productCode || productName` match) + joined Supplier → score, sort, assign rank → JSON response → UI renders.

### Feature 5 — Supplier directory CRUD
- Schema: `Supplier` + 5 V2 child models in `prisma/schema.prisma`
- Constants: `src/lib/supplier-constants.ts`
- List UI: `src/app/dashboard/suppliers/page.tsx`
- Form UI: `src/app/dashboard/suppliers/SupplierForm.tsx`
- Edit page: `src/app/dashboard/suppliers/[supplierId]/edit/page.tsx`
- Products manager: `src/app/dashboard/suppliers/[supplierId]/edit/SupplierProductsManager.tsx`
- API: `src/app/api/suppliers/**`
- Importer: `scripts/import-supplier-directory.ts`
- Catalog: `src/app/dashboard/suppliers/products/{page,CatalogProductPicker}.tsx`
- Catalog API: `src/app/api/supplier-products/search/route.ts`
- Catalog combobox: `src/components/SupplierProductCombobox.tsx`

### Feature 6 — Commercial document generation
- HYDEL constants: `src/lib/hydel-company.ts`
- Pricing service: `src/domain/services/OrderPricingService.ts`
- Number service: `src/domain/services/DocumentNumberService.ts`
- PDF template: `src/components/pdf/CommercialDocumentPDF.tsx`
- Dialog UI: `src/app/dashboard/orders/[id]/CommercialDocumentDialog.tsx`
- API: `src/app/api/orders/[orderId]/commercial-document/route.ts`
- DB rows: `CommercialProposal`, `ProformaInvoice`
- **Data flow:** order detail page resolves prices → opens dialog → submit → POST → server generates number + PDF (renderToBuffer) + persists row → returns PDF blob → browser downloads.

### Feature 7 — Workflow centralization (notifications + status tracking)
- Notification model: `Notification` in schema
- Notification service: `src/domain/services/NotificationService.ts`
- Notifications page: `src/app/dashboard/notifications/{page,NotificationsClient}.tsx`
- Mark-read API: `src/app/api/notifications/[notificationId]/read/route.ts`
- Mark-all API: `src/app/api/notifications/read-all/route.ts`
- Sidebar badge: `src/components/dashboard/sidebar.tsx` + `src/app/dashboard/layout.tsx` (count fetch)
- Status tracking: dual-status pattern on `ClientOrder` + cascade on confirm/dismiss endpoints

---

## 11. Suggested reading order for the next month

### Week 1 — Foundation
- `prisma/schema.prisma` end-to-end (it's the contract)
- `src/lib/{auth,rbac,prisma,format,order-status,supplier-constants}.ts`
- `src/middleware.ts`
- `src/types/next-auth.d.ts`
- All seven domain services (start with `StockSyncService`, end with `SupplierRankingService` — they read from simplest to most algorithm-heavy)

### Week 2 — Controllers
- All API routes under `src/app/api/`. Group by resource and read each group together (orders, purchase-requests, suppliers, notifications, admin, auth, search).
- For each route, trace it back to the service it calls and forward to the UI consumer that calls it.

### Week 3 — UI per role
- Sales day: `/dashboard/orders/**` + `NewOrderForm` + `OrderDetailClient` + the four order modals.
- Purchasing day: `/dashboard/purchase-requests/**` + `PRInvestigationClient` + `/dashboard/suppliers/**` + Catalog + the two comboboxes.
- Admin day: `/dashboard/admin/users/**` + the broader admin notification view.
- Cross-cutting: `Sidebar`, `Header`, layouts, the `(auth)/login` page.

### Week 4 — Defense rehearsal
- Walk every `DEFENSE:` marker (Section 8) and produce a one-paragraph explanation per item.
- Walk every `STUDY-LATER:` marker (Section 9) and prepare an "if asked, here's why we deferred" answer.
- Trace each of the seven features end-to-end (Section 10) without looking at the code.
- Run the importer + the seed and cold-walk the app: create order → push → investigate → confirm → generate Pro-forma. Narrate what happens in each service as you click.

---

## 12. Surprises and gotchas

These are the moments where reading the code goes against expectation:

- **`PATCH /api/orders/[id]/items` inlines its own classification** instead of calling `StockCheckService.checkOrder`. The reason is documented inline: `checkOrder` iterates ALL items and would overwrite frozen pushed-item classifications. Marked STUDY-LATER.
- **`OrderDetailClient.tsx` is ~900 lines and `PRInvestigationClient.tsx` is ~1100 lines.** Both deliberately big to keep the data-flow obvious during defense; both flagged for splitting post-defense.
- **`SupplierRankingService` matches by `productCode OR productName`** (case-insensitive on the name). The `OR` exists because Sales' free-text fallback in `ProductCombobox` stores the typed product NAME as both `productCode` AND `productName` for products not in StockSnapshot — without the name fallback, those PR items can never surface their real suppliers.
- **`DEFAULT_CRITERIA` is hardcoded** even though `rankSuppliersFor` accepts a `RankingCriteria` parameter. The Strategy pattern is in place; the swap mechanism (admin-configurable weights) is not wired up. Defense framing: the hook exists, productizing the swap is v2.
- **`OrderItem.quantityAvailable Int @default(0)`** is non-nullable, so UNKNOWN rows show qty=0 even though semantically `null` would be more honest. The status enum is the discriminator (and `unitPrice = null` further distinguishes). Schema-cleanup migration deferred.
- **PR detail page's `+ Add supplier` popover and the Catalog page's inline score column duplicate the ranking formula.** The Catalog duplication is on purpose (it computes scores across MANY products in one round-trip; calling the service per row would N+1). The PR popover calls the API. Both produce the same numbers.
- **Two parallel comboboxes** — `ProductCombobox` (StockSnapshot) and `SupplierProductCombobox` (SupplierProduct). Different data sources, different roles allowed to hit the search endpoint, deliberately not unified.
- **Five terminal-ish `PurchaseRequestStatus` values where most apps would have one or two** (`RESOLVED` / `CONFIRMED_BY_SALES` / `DISMISSED_BY_SALES`). Naming the closing reason in the enum keeps the audit trail self-explanatory; collapsing them would lose information.
- **`DELETE /api/suppliers/[id]` is a soft delete** (sets `deletedAt`) but `DELETE /api/suppliers/[id]/products/[id]` is a hard delete. The reason: SupplierProduct rows aren't referenced from anywhere else, so they're safe to remove; Supplier rows are referenced from PRs and historical SupplierProduct rows.
- **The Bon d'Achat / Pro-forma PDF has zero IVA breakdown.** This is the single most likely "wait, that doesn't look right" reaction from a juror. The defense answer is in CLAUDE.md: HYDEL's actual reference proforma is HT-only; the tax-bearing invoice ("facture définitive") is issued separately.
- **Catalog autocomplete searches `SupplierProduct`, not `StockSnapshot`** — opposite of Sales. Reason: most V2 imported supplier products live ONLY in SupplierProduct (no Djawahir entry). Without this split, Purchasing couldn't find them.
- **The CSV path `data/seed/annuaire_fournisseurs_v2.xlsx` is deliberately git-tracked** so a fresh clone has working seed data. The `.gitignore`'s seemingly-contradictory `*.csv` rule is overridden where needed.
