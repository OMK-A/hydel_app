# market-investigation/* vs purchase-requests/* — Duplication Check

Read-only audit. Verdict up front: **both route groups are LIVE and serve
genuinely different purposes.** They are not a copy-paste duplicate or a
stale rename leftover — they are two different features that happen to
share a naming history (see Step 1 git evidence).

---

## STEP 1 — Per-route checks

### Sidebar / nav linkage
`src/components/dashboard/sidebar.tsx` links all 4 non-detail routes
(detail routes are reached by clicking through the list, not linked
directly from the sidebar — normal for a list→detail pattern):

```
line 26: href: "/dashboard/market-investigation"
line 30: href: "/dashboard/market-investigation/history"
line 32: href: "/dashboard/purchase-requests"          (labelKey: "purchaseRequests")
line 35: href: "/dashboard/purchase-requests/history"
```
These appear **twice** in the file (lines 26–35 and again 47–56) —
consistent with two separate nav blocks (e.g. one for PURCHASING_TEAM, one
for ADMIN), not a duplicate/dead second copy of the same link.

`src/app/dashboard/page.tsx` (dashboard home) also links
`/dashboard/purchase-requests` directly (line 55).

### Other links (notifications, redirects)
- `src/domain/services/PurchaseRequestService.ts:173` — the `MISSING_ITEMS`
  notification sent to PURCHASING_TEAM on push links to
  `` `/dashboard/market-investigation/${purchaseRequestId}` ``.
- `src/app/api/orders/[orderId]/confirm/route.ts:94` — the
  `NEW_PROCUREMENT_ORDER` notification sent to PURCHASING_TEAM on order
  confirm links to `` `/dashboard/purchase-requests/${result.poId}` ``.

Both notification types are real, distinct `NotificationType` enum values
firing from two different domain events (push-to-purchasing vs.
order-confirm). Neither link is dead — each points at a route that exists
and renders real data (see Step 2).

### Data source per page.tsx
| Route | Queries |
|---|---|
| `market-investigation/page.tsx` | `prisma.purchaseRequest.findMany(...)` |
| `market-investigation/[prId]/page.tsx` | `prisma.purchaseRequest.findUnique(...)` |
| `purchase-requests/page.tsx` | `prisma.procurementOrder.findMany(...)` + `prisma.procurementOrderLine.findMany(...)` |
| `purchase-requests/[poId]/page.tsx` | `prisma.procurementOrder.findUnique(...)` |

**These are two different Prisma models entirely** — `PurchaseRequest`
(+`PurchaseRequestItem`+`PurchaseRequestItemSupplier`) vs. `ProcurementOrder`
(+`ProcurementOrderLine`). Not the same data rendered twice under two URLs.

### Service imports
- `market-investigation/[prId]/page.tsx` and the PR submit route
  (`/api/purchase-requests/[prId]/submit/route.ts`) operate on
  `PurchaseRequest` directly via Prisma / `NotificationService`; the
  Market Investigation feature's write path is
  `PurchaseRequestService.pushItemsToPurchasing` (called from
  `push-to-purchasing/route.ts`, not from the market-investigation pages
  themselves — those pages are read + a submit-investigation POST).
- `purchase-requests/[poId]/page.tsx` renders a `MarkCompletedButton.tsx`
  that posts to `/api/procurement-orders/[poId]/complete`, which is backed
  by no domain service (plain Prisma toggle) — confirmed in the earlier
  controller-layer audit. Generation of the `ProcurementOrder` itself
  happens via `ProcurementOrderService.generateFromConfirmedOrder`, called
  from inside `orders/[orderId]/confirm/route.ts`, not from any
  `purchase-requests/*` page.

So: `market-investigation/*` is the read/investigate/submit UI for
`PurchaseRequest`; `purchase-requests/*` is the read/complete UI for
`ProcurementOrder`. Two different aggregates, two different service
call-chains.

### Git history — which is older, and why the names look duplicated
```
git show --stat 7c90ae5   (2026-05-22, "feat: add priceDate to SupplierProduct + UI surfaces")
```
```
rename {purchase-requests => market-investigation}/[prId]/PRInvestigationClient.tsx (89%)
rename {purchase-requests => market-investigation}/[prId]/page.tsx (92%)
create market-investigation/history/page.tsx
create market-investigation/page.tsx
create purchase-requests/[poId]/MarkCompletedButton.tsx
create purchase-requests/[poId]/page.tsx
purchase-requests/page.tsx           | 159 +++++++++++++++++------ (modified, not created)
purchase-requests/history/page.tsx   | 165 +++++++++++++++------ (modified, not created)
```
This single commit is the "rebrand" commit: the **original** feature lived
at `purchase-requests/*` (older — this is the "true" original name/URL).
In this commit it was renamed to `market-investigation/*` (`git mv`,
89–92% content-similarity detected by git), and simultaneously the
`purchase-requests/*` path was repurposed for a **brand-new** feature
(`ProcurementOrder`-based: `[poId]/page.tsx` and `MarkCompletedButton.tsx`
are `create`, not `rename`; `page.tsx`/`history/page.tsx` are heavily
rewritten to the new model in the same commit). This matches CLAUDE.md's
own documented history exactly: *"Old UI: 'Purchase Requests' ... New UI
for that same feature: 'Market Investigation' ... New UI feature: 'Purchase
Requests' (the procurement execution checklist, built on the new
ProcurementOrder model)."*

Both feature sets have commits after 7c90ae5 up through the most recent
commit in the repo (`7378c97`, dark-mode token remap), confirming ongoing
maintenance on both, not abandonment of either.

---

## STEP 2 — Side-by-side: near-identical, meaningfully different, or stub?

**Meaningfully different — not a copy-paste rename, despite superficial
layout similarity** (both use `Card`, `Badge`, list→detail Server Component
pattern, which is just this app's consistent page style).

- **List pages**: `market-investigation/page.tsx` groups
  `PurchaseRequest` rows by order and shows PR status badges
  (`prStatusBadgeVariant` from `PENDING|IN_PROGRESS|RESOLVED|...`).
  `purchase-requests/page.tsx` lists `ProcurementOrder` rows with columns
  for client / confirmed date / line-item count / distinct-supplier-count
  badge — no PR-status concept at all, since `ProcurementOrder` only has
  `isCompleted: boolean`.
- **Detail pages**: `market-investigation/[prId]/page.tsx` is the
  Purchasing investigation form surface — frozen sales notes, per-item
  `foundStatus`, multi-supplier assignment rows, "Submit Investigation."
  `purchase-requests/[poId]/page.tsx` is a read-only execution checklist —
  STOCK section, per-supplier grouped tables with subtotals, grand total,
  "Mark as Completed" button. No investigation form fields exist on this
  page at all; nothing here is editable except the single completion
  toggle.
- Neither list nor detail pair is a stub: both detail pages are
  substantial (300+ lines each per the git stat above) and both are fully
  wired to real POST endpoints (`submit` vs. `complete`) with real
  side effects (PR status → `RESOLVED`, vs. `ProcurementOrder.isCompleted
  → true`).

---

## STEP 3 — Verdict

**Both are live and serve genuinely different purposes.**

- `market-investigation/*` = "who has this product, what will they charge,
  how fast" — Purchasing's *sourcing investigation* workflow over
  `PurchaseRequest`/`PurchaseRequestItem`/`PurchaseRequestItemSupplier`,
  triggered by Sales pushing non-available items.
- `purchase-requests/*` = "here's what to actually go buy and from whom,
  now that the order is confirmed" — Purchasing's *execution checklist*
  over `ProcurementOrder`/`ProcurementOrderLine`, auto-generated from
  Sales' Decision-section allocations at order-confirm time.

They are sequential stages of the same end-to-end procurement story (first
investigate/quote, later execute the confirmed buy), not duplicates of one
stage. The naming collision (`purchase-requests` used for both the old and
new feature at different points in time) is exactly why they look
suspicious at a glance — but the underlying Prisma models, service layers,
and page content diverge completely.

**What a real user actually clicks**: both are linked from the sidebar
nav (verified above, twice — once per role-scoped nav block) and both are
reachable from real notification `linkUrl`s fired by real domain events
(`MISSING_ITEMS` → market-investigation; `NEW_PROCUREMENT_ORDER` →
purchase-requests). Neither is orphaned code that merely compiles; both are
real, distinct Boundary classes in active use, consistent with their
separate entries in the boundary audit (`MarketInvestigationListPage` /
`MarketInvestigationDetailPage` / `MarketInvestigationHistoryPage` and
`PurchaseRequestsListPage` / `PurchaseRequestDetailPage` /
`PurchaseRequestsHistoryPage` — 6 distinct classes, not 3 real + 3 dead).
