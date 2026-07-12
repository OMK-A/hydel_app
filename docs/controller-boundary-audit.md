# Controller + Boundary Audit (for 3-layer MVC class diagram)

Read-only audit. Companion to the existing 21-model entity-only diagram.
Scope: `src/app/api/**/route.ts` (Controller candidates) and
`src/app/dashboard/**/page.tsx` + `src/app/(auth)/login/page.tsx` (Boundary candidates).

---

## STEP 1 — Controllers

### Full route inventory (28 route.ts files)

| Path | Methods |
|---|---|
| `/api/auth/[...nextauth]` | (NextAuth handler — infra, not a domain controller) |
| `/api/orders` | POST |
| `/api/orders/[orderId]/items` | PATCH |
| `/api/orders/[orderId]/items/[itemId]/allocations` | PUT |
| `/api/orders/[orderId]/items/[itemId]/sales-note` | PATCH |
| `/api/orders/[orderId]/items/[itemId]/selling-price` | PATCH |
| `/api/orders/[orderId]/sales-note` | PATCH |
| `/api/orders/[orderId]/selling-prices` | GET |
| `/api/orders/[orderId]/recheck-stock` | POST |
| `/api/orders/[orderId]/push-to-purchasing` | POST |
| `/api/orders/[orderId]/confirm` | POST |
| `/api/orders/[orderId]/dismiss` | POST |
| `/api/orders/[orderId]/commercial-document` | POST |
| `/api/admin/orders/[orderId]/reopen` | POST |
| `/api/purchase-requests/[prId]/submit` | POST |
| `/api/procurement-orders/[poId]/complete` | POST |
| `/api/suppliers` | GET, POST |
| `/api/suppliers/search` | GET |
| `/api/suppliers/rank` | GET |
| `/api/suppliers/[supplierId]` | GET, PATCH, DELETE |
| `/api/suppliers/[supplierId]/products` | GET, POST |
| `/api/suppliers/[supplierId]/products/[productId]` | PATCH, DELETE |
| `/api/supplier-products/search` | GET |
| `/api/products/search` | GET |
| `/api/notifications/[notificationId]/read` | POST |
| `/api/notifications/read-all` | POST |
| `/api/admin/users` | POST (GET is server-rendered directly in the page, no route file) |
| `/api/admin/users/[userId]` | PATCH |
| `/api/admin/users/[userId]/toggle-active` | POST |

### Proposed controllers (8, + 1 infra)

#### 1. `OrderController`
Owns the client-order lifecycle and everything that operates *inside* `WORKING` state, plus the terminal transitions.

| Route | Verb |
|---|---|
| `/api/orders` | POST |
| `/api/orders/[orderId]/items` | PATCH |
| `/api/orders/[orderId]/items/[itemId]/allocations` | PUT |
| `/api/orders/[orderId]/items/[itemId]/sales-note` | PATCH |
| `/api/orders/[orderId]/items/[itemId]/selling-price` | PATCH |
| `/api/orders/[orderId]/sales-note` | PATCH |
| `/api/orders/[orderId]/selling-prices` | GET |
| `/api/orders/[orderId]/recheck-stock` | POST |
| `/api/orders/[orderId]/confirm` | POST |
| `/api/orders/[orderId]/dismiss` | POST |
| `/api/admin/orders/[orderId]/reopen` | POST |

Services called: `StockSyncService`, `StockCheckService`, `OrderAllocationService`, `OrderPricingService`, `ProcurementOrderService` (composed inside `confirm`), `NotificationService` (dispatch on confirm).
Guard: `requireRole(["SALES","ADMIN"])` on every route except `reopen` (`ADMIN` only). All non-creator SALES calls additionally 403 via `order.createdById !== user.id`.

#### 2. `CommercialDocumentController`
Split out from OrderController on purpose — distinct responsibility (PDF/document generation + numbering + idempotent upsert of `CommercialProposal`/`ProformaInvoice`), not order-state mutation.

| Route | Verb |
|---|---|
| `/api/orders/[orderId]/commercial-document` | POST |

Services: `DocumentNumberService`, `OrderPricingService` (indirectly, for line pricing).
Guard: `requireRole(["SALES","ADMIN"])` + creator check.

#### 3. `PurchaseRequestController` (Market Investigation)
Separate from OrderController by Single Responsibility: this is Purchasing's write surface over the *investigation* record, a different actor and a different aggregate root (`PurchaseRequest`/`PurchaseRequestItem`/`PurchaseRequestItemSupplier`) than `ClientOrder`.

| Route | Verb |
|---|---|
| `/api/orders/[orderId]/push-to-purchasing` | POST *(see note below)* |
| `/api/purchase-requests/[prId]/submit` | POST |

Services: `PurchaseRequestService` (push + append-items), `NotificationService` (MISSING_ITEMS on push, STOCK_CONFIRMED on submit).
Guard: push is `requireRole(["SALES","ADMIN"])` (it's Sales' action even though it targets the PR aggregate); submit is `requireRole(["PURCHASING_TEAM","ADMIN"])`.

**Ambiguous grouping flag:** `push-to-purchasing` is a Sales-authored write, but it exclusively creates/mutates `PurchaseRequest`/`PurchaseRequestItem` rows via `PurchaseRequestService` — no `ClientOrder` fields change except a status stamp and freeze timestamps. I grouped it under `PurchaseRequestController` by *aggregate owned*, not by *caller role*. If you prefer to group by role/URL-nesting instead, move it into `OrderController` — either is defensible; flagging so you can pick the convention that matches how you're labeling actors on the diagram.

#### 4. `ProcurementOrderController`
Distinct resource introduced in Session 3 (`ProcurementOrder`/`ProcurementOrderLine`), Purchasing's execution checklist. Not merged into PurchaseRequestController because it's a different aggregate with its own lifecycle (`isCompleted` only, no shared statuses with PR).

| Route | Verb |
|---|---|
| `/api/procurement-orders/[poId]/complete` | POST |

Services: none directly (generation happens inside `OrderController`'s confirm via `ProcurementOrderService`, not here — this route is just the completion toggle). Note the *generation* logic technically belongs to `ProcurementOrderService`, invoked from `OrderController.confirm`, not from this controller — the controller here only owns "mark complete."
Guard: `requireRole(["PURCHASING_TEAM","ADMIN"])`. 409 idempotency guard.

#### 5. `SupplierController`
CRUD + soft-delete on the supplier directory (V2 fields included — one resource, not split by schema version).

| Route | Verb |
|---|---|
| `/api/suppliers` | GET, POST |
| `/api/suppliers/[supplierId]` | GET, PATCH, DELETE |
| `/api/suppliers/search` | GET |

Services: none directly (plain Prisma CRUD; no domain service listed under `src/domain/services` owns supplier CRUD).
Guard: `requireRole(["PURCHASING_TEAM","ADMIN"])` throughout.

#### 6. `SupplierProductController`
Split from `SupplierController` — different aggregate (`SupplierProduct`, nested under a supplier) and different consumers (ranking + catalog browse + investigation supplier-picker all read this, not `Supplier` fields directly).

| Route | Verb |
|---|---|
| `/api/suppliers/[supplierId]/products` | GET, POST |
| `/api/suppliers/[supplierId]/products/[productId]` | PATCH, DELETE |
| `/api/supplier-products/search` | GET |
| `/api/suppliers/rank` | GET |

Services: `SupplierRankingService` (rank route only).
Guard: `requireRole(["PURCHASING_TEAM","ADMIN"])` throughout.

**Ambiguous grouping flag:** `suppliers/rank` and `supplier-products/search` are top-level paths (not nested under `/suppliers/[supplierId]/`), grouped here by *aggregate read* (`SupplierProduct` rows), not by URL nesting. If your diagram convention is "one controller per top-level URL segment," `rank` and `search` would instead join `SupplierController` since they share the `/suppliers` prefix. I grouped by data owned/read since that's closer to Information Expert.

#### 7. `ProductSearchController`
Trivial one-route controller, kept separate because it queries a third, unrelated universe (`StockSnapshot`/Djawahir) rather than supplier or order data — merging it into either would blur the "three universes of product data" boundary the domain model already draws.

| Route | Verb |
|---|---|
| `/api/products/search` | GET |

Services: `StockSyncService` (triggers on-demand sync before searching).
Guard: none explicit (no `requireRole` call found — relies on `src/middleware.ts` session gate only). **Flag:** worth double-checking this is intentional; every other search endpoint (`suppliers/search`, `supplier-products/search`) has an explicit `requireRole`, this one doesn't.

#### 8. `NotificationController`
| Route | Verb |
|---|---|
| `/api/notifications/[notificationId]/read` | POST |
| `/api/notifications/read-all` | POST |

Services: none directly (guard `recipientId !== session.user.id → 403` inlined, no `NotificationService` method for marking-read — `NotificationService` is only used for creation elsewhere).
Guard: `requireRole(["SALES","PURCHASING_TEAM","ADMIN"])`, then ownership check.

#### 9. `UserController`
| Route | Verb |
|---|---|
| `/api/admin/users` | POST |
| `/api/admin/users/[userId]` | PATCH |
| `/api/admin/users/[userId]/toggle-active` | POST |

Services: none (bcryptjs hashing inline, plain Prisma).
Guard: `requireRole(["ADMIN"])` throughout; toggle-active additionally blocks self-deactivation.

Note: the users **list GET** has no route file — `/dashboard/admin/users/page.tsx` queries Prisma directly as a Server Component. Not a gap, just means `UserController.list` is realized as a boundary-side query rather than a REST endpoint. Flagging since it's the one place read access doesn't go through a controller at all.

#### Infra (not a domain controller)
- `/api/auth/[...nextauth]` — NextAuth.js credentials handler. Excluded from the controller count; it's framework plumbing, not an application controller with a service dependency.

### Controllers not cleanly fitting a resource grouping
- **`push-to-purchasing`** — see ambiguous flag under #3.
- **`suppliers/rank` and `supplier-products/search`** — see ambiguous flag under #6.
- **`/api/products/search`** — missing explicit `requireRole`, unlike its siblings; flagged for verification, not a grouping issue.
- **Admin users GET** — no controller at all (direct Server Component query). If your diagram wants one controller per CRUD-complete resource, you may want to note `UserController` as read-incomplete, or treat the page's direct Prisma call as an implicit boundary→entity edge bypassing Control layer entirely (worth a note on the diagram either way, since it's a real deviation from the pattern every other list page follows).

**Controller total: 9** (8 domain controllers + `ProcurementOrderController`'s completion-only scope counted within the 9; NextAuth excluded).

---

## STEP 2 — Boundary / View classes

20 `page.tsx` files, one boundary class each (no page had a sub-flow big enough to warrant a second boundary class — confirm/dismiss/reopen are all modals inside the order detail page, not separate screens).

| # | Class name | Route | Role(s) | Calls (controller / route) |
|---|---|---|---|---|
| 1 | `LoginPage` | `/login` | Public (unauthenticated) | NextAuth credentials handler |
| 2 | `DashboardHomePage` | `/dashboard` | SALES, PURCHASING_TEAM, ADMIN | none (landing/summary page, reads directly) |
| 3 | `OrdersListPage` | `/dashboard/orders` | SALES (own orders), ADMIN (all) | none listed (direct Prisma query, no fetch calls found beyond nav) |
| 4 | `NewOrderPage` | `/dashboard/orders/new` | SALES, ADMIN | `OrderController` (`POST /api/orders`), `ProductCombobox` → `/api/products/search` |
| 5 | `OrderDetailPage` (`OrderDetailClient`) | `/dashboard/orders/[id]` | SALES (own order only, `notFound()` otherwise), ADMIN | `OrderController` (items, allocations, sales-note, selling-price, recheck-stock, confirm, dismiss, reopen), `PurchaseRequestController` (push-to-purchasing), `CommercialDocumentController` |
| 6 | `OrdersHistoryPage` | `/dashboard/orders/history` | SALES (own), PURCHASING_TEAM/ADMIN implied by nav, ADMIN sees reopen affordance | none (read-only list) |
| 7 | `MarketInvestigationListPage` | `/dashboard/market-investigation` | PURCHASING_TEAM, ADMIN | none (read-only list) |
| 8 | `MarketInvestigationDetailPage` | `/dashboard/market-investigation/[prId]` | PURCHASING_TEAM, ADMIN | `PurchaseRequestController` (`POST /api/purchase-requests/[prId]/submit`), `SupplierProductController` (supplier search for per-item assignment) |
| 9 | `MarketInvestigationHistoryPage` | `/dashboard/market-investigation/history` | PURCHASING_TEAM, ADMIN | none (read-only list) |
| 10 | `PurchaseRequestsListPage` | `/dashboard/purchase-requests` | PURCHASING_TEAM, ADMIN | none (read-only list) |
| 11 | `PurchaseRequestDetailPage` | `/dashboard/purchase-requests/[poId]` | PURCHASING_TEAM, ADMIN | `ProcurementOrderController` (`POST /api/procurement-orders/[poId]/complete` via `MarkCompletedButton`) |
| 12 | `PurchaseRequestsHistoryPage` | `/dashboard/purchase-requests/history` | PURCHASING_TEAM, ADMIN | none (read-only list) |
| 13 | `SuppliersListPage` | `/dashboard/suppliers` | PURCHASING_TEAM, ADMIN | `SupplierController` (filters via GET form; delete via `DeleteSupplierButton`) |
| 14 | `NewSupplierPage` | `/dashboard/suppliers/new` | PURCHASING_TEAM, ADMIN | `SupplierController` (`POST /api/suppliers`) |
| 15 | `EditSupplierPage` | `/dashboard/suppliers/[supplierId]/edit` | PURCHASING_TEAM, ADMIN | `SupplierController` (`PATCH`/`DELETE`), `SupplierProductController` (nested product CRUD) |
| 16 | `SupplierProductCatalogPage` | `/dashboard/suppliers/products` | PURCHASING_TEAM, ADMIN | `SupplierProductController` (`/api/supplier-products/search`, inline ranking display) |
| 17 | `NotificationsPage` | `/dashboard/notifications` | SALES, PURCHASING_TEAM, ADMIN (god-mode: all + per-user filter) | `NotificationController` (mark-read, mark-all-read) |
| 18 | `UsersListPage` | `/dashboard/admin/users` | ADMIN | `UserController` (toggle-active); list itself bypasses Control layer (direct Prisma read — see Step 1 flag) |
| 19 | `NewUserPage` | `/dashboard/admin/users/new` | ADMIN | `UserController` (`POST /api/admin/users`) |
| 20 | `EditUserPage` | `/dashboard/admin/users/[userId]/edit` | ADMIN | `UserController` (`PATCH /api/admin/users/[userId]`) |

**Boundary total: 20** — 1 login page + 19 dashboard pages, one boundary class per `page.tsx`, confirmed via `find src/app/dashboard "src/app/(auth)" -name "page.tsx" | wc -l`.

Notes on access-control column: several list pages (`OrdersListPage`, `OrdersHistoryPage`, `MarketInvestigationListPage`, etc.) have no `requireRole` call *directly visible in a grep of the page file* because the role/ownership filtering happens inline against `session.user.role` rather than via `requireRole()` (e.g. `orders/page.tsx` builds its `where` clause conditionally on `user.role === "SALES"` rather than calling `requireRole` to block PURCHASING_TEAM from the page). This is a softer form of access control than the `requireRole()` throw-based guard used elsewhere — worth confirming intentional (PURCHASING_TEAM currently is not blocked from viewing `/dashboard/orders` if they navigate there directly, only the sidebar hides the link). Flagging as a candidate finding, not fixing it (read-only audit).

---

## STEP 3 — Totals

| Layer | Count |
|---|---|
| Entity (existing, audited separately) | 21 |
| Controller (proposed) | 9 |
| Boundary (proposed) | 20 |
| **Grand total** | **50** |

### Ambiguous grouping decisions (flagged for override)

1. **`push-to-purchasing` route** grouped under `PurchaseRequestController` (by aggregate owned) rather than `OrderController` (by caller role / URL nesting under `/orders/[orderId]/`). Either is defensible.
2. **`suppliers/rank` and `supplier-products/search`** grouped under `SupplierProductController` (by data read) rather than `SupplierController` (by URL prefix `/suppliers/...`).
3. **`ProcurementOrderController`** only owns the *completion* endpoint; the *generation* logic lives in `ProcurementOrderService`, invoked from within `OrderController.confirm`. If your diagram draws one controller-to-one-service edge per call, `OrderController` needs an edge to `ProcurementOrderService` too, not just `ProcurementOrderService` under `ProcurementOrderController`.
4. **`/api/products/search`** has no visible `requireRole` guard, unlike its sibling search endpoints — confirm this is intentional before treating all controllers as uniformly RBAC-gated on the diagram.
5. **List pages' RBAC** (`orders`, `orders/history`, `market-investigation`, etc.) rely on inline `session.user.role` branching rather than `requireRole()` throws in several cases — access control is enforced by sidebar visibility + query filtering rather than a hard page-level gate for every list page. Worth deciding whether the diagram's "Role(s) allowed" column should reflect *intended* audience (per CLAUDE.md role definitions) or *enforced* audience (what the code actually blocks) — I used intended audience above, matching CLAUDE.md's role descriptions, but the enforcement mechanism is inconsistent (see notes column).
6. **Admin users list GET** has no controller/route file — it's a direct Server Component → Prisma read, the only page in the app that bypasses the Control layer entirely for its primary read. Counted `UsersListPage` boundary as calling `UserController` only for its write action (toggle-active); its read path has no corresponding controller edge on the diagram.
