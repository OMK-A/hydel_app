# View → Controller Audit

Read-only trace of which domain service(s) (Controller classes, `src/domain/services/*`) each page
(View/Boundary class) ultimately triggers — directly via import, or indirectly via an
`/api/**/route.ts` handler the page calls.

Controllers considered: `StockSyncService`, `StockCheckService`, `PurchaseRequestService`,
`SupplierRankingService`, `OrderPricingService`, `OrderAllocationService`,
`DocumentNumberService`, `ProcurementOrderService`, `NotificationService`.

## Step 2 — View → Controller table

| View class | Route | Controller(s) it triggers | Direct or via-API |
|---|---|---|---|
| LoginPage | `/login` | *(none)* | — (NextAuth `signIn`, not a domain service) |
| DashboardHomePage | `/dashboard` | *(none)* | — (inline Prisma) |
| OrdersListPage | `/dashboard/orders` | *(none)* | — (inline Prisma) |
| NewOrderPage | `/dashboard/orders/new` | StockSyncService, StockCheckService | via-API (`POST /api/orders`); also `GET /api/products/search` → StockSyncService |
| OrderDetailPage | `/dashboard/orders/[id]` | OrderPricingService, OrderAllocationService, StockSyncService, StockCheckService, PurchaseRequestService, ProcurementOrderService, NotificationService, DocumentNumberService | Both — direct import of OrderPricingService in `page.tsx`; the rest via-API from `OrderDetailClient.tsx` and its modals |
| OrdersHistoryPage | `/dashboard/orders/history` | *(none)* | — (inline Prisma; reopen action also bypasses services) |
| MarketInvestigationListPage | `/dashboard/market-investigation` | *(none)* | — (inline Prisma) |
| MarketInvestigationDetailPage | `/dashboard/market-investigation/[prId]` | SupplierRankingService, NotificationService | via-API (`GET /api/suppliers/rank`, `POST /api/purchase-requests/[prId]/submit`) |
| MarketInvestigationHistoryPage | `/dashboard/market-investigation/history` | *(none)* | — (inline Prisma) |
| PurchaseRequestsListPage | `/dashboard/purchase-requests` | *(none)* | — (inline Prisma) |
| PurchaseRequestDetailPage | `/dashboard/purchase-requests/[poId]` | *(none)* | — (inline Prisma; "mark completed" also bypasses services) |
| PurchaseRequestsHistoryPage | `/dashboard/purchase-requests/history` | *(none)* | — (inline Prisma) |
| SuppliersListPage | `/dashboard/suppliers` | *(none)* | — (inline Prisma; delete/search also bypass services) |
| NewSupplierPage | `/dashboard/suppliers/new` | *(none)* | — (inline Prisma via `POST /api/suppliers`) |
| EditSupplierPage | `/dashboard/suppliers/[supplierId]/edit` | *(none)* | — (inline Prisma via supplier/product PATCH/POST/DELETE routes) |
| SupplierProductCatalogPage | `/dashboard/suppliers/products` | *(none — see note)* | — (inline Prisma; scoring logic duplicated from SupplierRankingService, not called) |
| NotificationsPage | `/dashboard/notifications` | *(none)* | — (inline Prisma; mark-read/mark-all-read also bypass services) |
| UsersListPage | `/dashboard/admin/users` | *(none)* | — (inline Prisma; toggle-active also bypasses services) |
| NewUserPage | `/dashboard/admin/users/new` | *(none)* | — (inline Prisma via `POST /api/admin/users`) |
| EditUserPage | `/dashboard/admin/users/[userId]/edit` | *(none)* | — (inline Prisma via `PATCH /api/admin/users/[userId]`) |

## Step 3 — Honest flags

### Pages with NO controller triggered at all (read data directly, or bypass services on every write)
17 of 20 pages never call any of the 9 domain services, on reads or writes:

- **LoginPage** — auth flow only (NextAuth), not a domain concern.
- **DashboardHomePage** — 4 inline `COUNT(*)` Prisma queries for stat cards.
- **OrdersListPage** — inline `prisma.clientOrder.findMany`.
- **OrdersHistoryPage** — inline Prisma list; the Admin "reopen" action is also inline Prisma.
- **MarketInvestigationListPage**, **MarketInvestigationHistoryPage** — inline Prisma lists.
- **PurchaseRequestsListPage**, **PurchaseRequestDetailPage**, **PurchaseRequestsHistoryPage** — inline Prisma throughout; "Mark as Completed" is inline Prisma, not `ProcurementOrderService` (that service is only invoked from the *order confirm* flow on OrderDetailPage, not from the Purchase Request pages themselves).
- **SuppliersListPage**, **NewSupplierPage**, **EditSupplierPage** — full CRUD (create/edit/delete supplier, supplier-products) is inline Prisma end to end; no service layer exists for suppliers at all.
- **SupplierProductCatalogPage** — reads are inline Prisma. Architecturally notable: this page **duplicates** `SupplierRankingService`'s scoring formula (weights + `priceScoreFor`) by hand instead of calling it, to compute scores across many products in one query. It is logically coupled to `SupplierRankingService` but has **no actual import/call dependency** — draw this as a dashed "similar logic" note if at all, not a real association line.
- **NotificationsPage** — reads and mark-read/mark-all-read writes are inline Prisma. Note: `NotificationService` *produces* the rows this page displays (fired from OrderDetailPage's confirm action and MarketInvestigationDetailPage's submit action), but this page itself never calls it — it's a pure consumer.
- **UsersListPage**, **NewUserPage**, **EditUserPage** — full user CRUD (including toggle-active, bcrypt hashing) is inline Prisma; no service layer for user management.

### Pages that DO trigger controllers
Only **3 of 20** pages route through the service layer:

- **NewOrderPage** — StockSyncService, StockCheckService (order creation + product search).
- **OrderDetailPage** — the only page touching the majority of the service layer (8 of 9 services: everything except SupplierRankingService), but this is uneven even within the page: notes (sales-internal, sales-to-purchasing), the selling-price PATCH, line-item edits, and the "dismiss" action are all inline Prisma sitting right alongside sibling actions (push-to-purchasing, confirm, recheck-stock, allocations, commercial-document generation) that do go through services.
- **MarketInvestigationDetailPage** — SupplierRankingService (rank modal), NotificationService (submit investigation). The page's primary read (PR + order + items + suppliers) is inline Prisma; only these two write/query actions hit the service layer.

### Architectural takeaway
The service layer under `src/domain/services/` is concentrated almost entirely around the **order lifecycle** (creation → stock check → push → investigation → confirm/dismiss → documents). Supplier management, user management, purchase-request-history/completion, and notification consumption are implemented as ad-hoc Prisma calls directly in route handlers, with no corresponding Controller class — a real gap between the three-layer intent and current implementation, not just a diagram simplification.
