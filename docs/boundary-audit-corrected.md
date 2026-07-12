# Boundary (View/Screen) Class Audit — Corrected

Read-only audit. Re-examines the Boundary layer from
`controller-boundary-audit.md` against the rule: **one Boundary class per
screen as the user perceives it**, merging Server Component (`page.tsx`) +
paired Client Component + any route-exclusive child component into a single
class, never counting them separately.

---

## STEP 1 — Every navigable route (`page.tsx` file)

20 `page.tsx` files under `src/app/dashboard/` + `src/app/(auth)/login/`
(confirmed via `find ... -name "page.tsx" | wc -l` → 20):

```
src/app/(auth)/login/page.tsx
src/app/dashboard/page.tsx
src/app/dashboard/orders/page.tsx
src/app/dashboard/orders/new/page.tsx
src/app/dashboard/orders/[id]/page.tsx
src/app/dashboard/orders/history/page.tsx
src/app/dashboard/market-investigation/page.tsx
src/app/dashboard/market-investigation/[prId]/page.tsx
src/app/dashboard/market-investigation/history/page.tsx
src/app/dashboard/purchase-requests/page.tsx
src/app/dashboard/purchase-requests/[poId]/page.tsx
src/app/dashboard/purchase-requests/history/page.tsx
src/app/dashboard/suppliers/page.tsx
src/app/dashboard/suppliers/new/page.tsx
src/app/dashboard/suppliers/[supplierId]/edit/page.tsx
src/app/dashboard/suppliers/products/page.tsx
src/app/dashboard/notifications/page.tsx
src/app/dashboard/admin/users/page.tsx
src/app/dashboard/admin/users/new/page.tsx
src/app/dashboard/admin/users/[userId]/edit/page.tsx
```
(`src/app/dashboard/layout.tsx` excluded — a shared layout wrapper, not a
navigable route.)

---

## STEP 2 — File-to-screen grouping

For each route, every file that renders *that one screen* (Server + Client
split, or a component imported from nowhere else) was traced via `grep -rl`
across `src/app`. Two components turned out to be genuinely **shared across
two distinct routes** rather than route-exclusive — flagged below rather
than assumed.

| Route | Files merged into one screen | Notes |
|---|---|---|
| `/login` | `page.tsx` | single file |
| `/dashboard` | `page.tsx` | single file |
| `/dashboard/orders` | `page.tsx` | single file |
| `/dashboard/orders/new` | `page.tsx`, `NewOrderForm.tsx` | `NewOrderForm` imported only here |
| `/dashboard/orders/[id]` | `page.tsx`, `OrderDetailClient.tsx`, `CommercialDocumentDialog.tsx`, `ConfirmDismissModal.tsx`, `EditOrderModal.tsx`, `PushModal.tsx` | all four child components imported only from `OrderDetailClient.tsx`; `page.tsx` imports only a *type* from `CommercialDocumentDialog.tsx`, not the component — confirmed no second usage site. 6 files → 1 screen, per the modal/dialog exclusion rule (these are in-screen dialogs, not separate flows) |
| `/dashboard/orders/history` | `page.tsx`, `ReopenOrderButton.tsx` | `ReopenOrderButton` lives under shared `src/components/orders/` but `grep -rl` shows exactly one importer: this page |
| `/dashboard/market-investigation` | `page.tsx` | single file |
| `/dashboard/market-investigation/[prId]` | `page.tsx`, `PRInvestigationClient.tsx` | Server/Client split, one importer |
| `/dashboard/market-investigation/history` | `page.tsx` | single file |
| `/dashboard/purchase-requests` | `page.tsx` | single file |
| `/dashboard/purchase-requests/[poId]` | `page.tsx`, `MarkCompletedButton.tsx` | one importer |
| `/dashboard/purchase-requests/history` | `page.tsx` | single file |
| `/dashboard/suppliers` | `page.tsx`, `DeleteSupplierButton.tsx`, `SuppliersFilterForm.tsx` | both children imported only here |
| `/dashboard/suppliers/new` | `page.tsx`, `SupplierForm.tsx` **(shared — see flag)** | |
| `/dashboard/suppliers/[supplierId]/edit` | `page.tsx`, `SupplierForm.tsx` **(shared — see flag)**, `SupplierProductsManager.tsx` | `SupplierProductsManager` has one true importer (a comment match inside an unrelated API route was a false positive, verified) |
| `/dashboard/suppliers/products` | `page.tsx`, `CatalogFiltersForm.tsx`, `CatalogProductPicker.tsx` | `CatalogProductPicker` is imported both by `page.tsx` and by `CatalogFiltersForm.tsx`, but both are inside this same route — not cross-route reuse |
| `/dashboard/notifications` | `page.tsx`, `NotificationsClient.tsx` | one importer |
| `/dashboard/admin/users` | `page.tsx`, `ToggleActiveButton.tsx`, `role-badge.ts` | `UserForm` grep match here was a false positive (`getTranslations("userForm")` i18n namespace string, not the component) |
| `/dashboard/admin/users/new` | `page.tsx`, `UserForm.tsx` **(shared — see flag)** | |
| `/dashboard/admin/users/[userId]/edit` | `page.tsx`, `UserForm.tsx` **(shared — see flag)** | |

### Flag: components reused across multiple distinct routes

- **`SupplierForm.tsx`** — imported by both `suppliers/new/page.tsx` and
  `suppliers/[supplierId]/edit/page.tsx`.
- **`UserForm.tsx`** — imported by both `admin/users/new/page.tsx` and
  `admin/users/[userId]/edit/page.tsx`.

Verified via `grep -rl` that neither has a route/URL of its own — each is a
reusable form-rendering component embedded inside two *different* full-page
screens (create vs. edit), not an independently navigable view. Per the
task's own criterion ("reused across multiple distinct routes **as its own
independent view**"), these do not qualify for a separate Boundary class:
they have no screen identity a user could land on directly (no route
renders `SupplierForm` or `UserForm` alone). They are shared UI building
blocks — structurally analogous to a shadcn `<Input>` or `<Card>`, just
bigger — so each is counted as a shared implementation file appearing in
**two** Boundary classes' file lists, without becoming a class itself.
Flagging explicitly per instructions rather than silently assuming this,
since it's the one place the "reused across routes" condition is genuinely
triggered — it just doesn't clear the "independent view" bar.

No other component or client file was found with more than one importer
outside its own route.

---

## STEP 3 — Corrected Boundary classes (20)

| # | Boundary class | Route | Files merged | Role(s) allowed |
|---|---|---|---|---|
| 1 | `LoginPage` | `/login` | `page.tsx` | Public (unauthenticated) |
| 2 | `DashboardHomePage` | `/dashboard` | `page.tsx` | SALES, PURCHASING_TEAM, ADMIN |
| 3 | `OrdersListPage` | `/dashboard/orders` | `page.tsx` | SALES (own orders, via inline `session.user.role` filter, not `requireRole`), ADMIN (all) |
| 4 | `NewOrderPage` | `/dashboard/orders/new` | `page.tsx` + `NewOrderForm.tsx` | SALES, ADMIN (`requireRole`) |
| 5 | `OrderDetailPage` | `/dashboard/orders/[id]` | `page.tsx` + `OrderDetailClient.tsx` + `CommercialDocumentDialog.tsx` + `ConfirmDismissModal.tsx` + `EditOrderModal.tsx` + `PushModal.tsx` | SALES (own order only — `notFound()` otherwise), ADMIN |
| 6 | `OrdersHistoryPage` | `/dashboard/orders/history` | `page.tsx` + `ReopenOrderButton.tsx` | SALES (own), ADMIN (sees reopen affordance) |
| 7 | `MarketInvestigationListPage` | `/dashboard/market-investigation` | `page.tsx` | PURCHASING_TEAM, ADMIN (`requireRole`) |
| 8 | `MarketInvestigationDetailPage` | `/dashboard/market-investigation/[prId]` | `page.tsx` + `PRInvestigationClient.tsx` | PURCHASING_TEAM, ADMIN (`requireRole`) |
| 9 | `MarketInvestigationHistoryPage` | `/dashboard/market-investigation/history` | `page.tsx` | PURCHASING_TEAM, ADMIN (`requireRole`) |
| 10 | `PurchaseRequestsListPage` | `/dashboard/purchase-requests` | `page.tsx` | PURCHASING_TEAM, ADMIN (`requireRole`) |
| 11 | `PurchaseRequestDetailPage` | `/dashboard/purchase-requests/[poId]` | `page.tsx` + `MarkCompletedButton.tsx` | PURCHASING_TEAM, ADMIN (`requireRole`) |
| 12 | `PurchaseRequestsHistoryPage` | `/dashboard/purchase-requests/history` | `page.tsx` | PURCHASING_TEAM, ADMIN (`requireRole`) |
| 13 | `SuppliersListPage` | `/dashboard/suppliers` | `page.tsx` + `DeleteSupplierButton.tsx` + `SuppliersFilterForm.tsx` | PURCHASING_TEAM, ADMIN (`requireRole`) |
| 14 | `NewSupplierPage` | `/dashboard/suppliers/new` | `page.tsx` + `SupplierForm.tsx` (shared) | PURCHASING_TEAM, ADMIN (`requireRole`) |
| 15 | `EditSupplierPage` | `/dashboard/suppliers/[supplierId]/edit` | `page.tsx` + `SupplierForm.tsx` (shared) + `SupplierProductsManager.tsx` | PURCHASING_TEAM, ADMIN (`requireRole`) |
| 16 | `SupplierProductCatalogPage` | `/dashboard/suppliers/products` | `page.tsx` + `CatalogFiltersForm.tsx` + `CatalogProductPicker.tsx` | PURCHASING_TEAM, ADMIN (`requireRole`) |
| 17 | `NotificationsPage` | `/dashboard/notifications` | `page.tsx` + `NotificationsClient.tsx` | SALES, PURCHASING_TEAM, ADMIN (god-mode + per-user filter) |
| 18 | `UsersListPage` | `/dashboard/admin/users` | `page.tsx` + `ToggleActiveButton.tsx` + `role-badge.ts` | ADMIN (`requireRole`) |
| 19 | `NewUserPage` | `/dashboard/admin/users/new` | `page.tsx` + `UserForm.tsx` (shared) | ADMIN (`requireRole`) |
| 20 | `EditUserPage` | `/dashboard/admin/users/[userId]/edit` | `page.tsx` + `UserForm.tsx` (shared) | ADMIN (`requireRole`) |

---

## STEP 4 — Report

### Corrected total: **20 Boundary classes**

### Diff from the previous count of 20

**No change — the total does not drop.** Re-checking the previous audit's
own table: it already listed exactly one row per route (e.g. row 5 was
written as `OrderDetailPage (OrderDetailClient)` — a single row, not two),
meaning the Server/Client split had already been collapsed correctly at the
table level. The earlier audit's *narrative* text ("one boundary class per
`page.tsx`") described the rule accurately and the final table followed it;
there was no route where a `page.tsx` and its paired `*Client.tsx` were
each given their own row. I re-verified this file-by-file for all 20 routes
in Step 2 above and found no double-counted screen.

So: **0 routes were merged from 2 rows into 1** in this pass, because that
merge had already happened. What this audit adds beyond the previous one:
- Makes the full file-merge list explicit per route (Step 2 table), rather
  than leaving it implicit in a "Calls" column.
- Explicitly verifies, rather than assumes, that no child component is
  reused across routes as its own independent view — and surfaces the two
  borderline cases (`SupplierForm.tsx`, `UserForm.tsx`) that are shared
  across two routes each, concluding they still don't warrant a separate
  class since neither has its own route/URL.
- Confirms a prior computed detail: `OrderDetailPage` merges **6 files**
  (the largest merge in the app — `page.tsx` + `OrderDetailClient.tsx` +
  3 modal components + 1 dialog component), all correctly collapsed into
  one class both before and now.

### Grand total

| Layer | Count | Source |
|---|---|---|
| Entity | 21 | prior entity-only audit |
| Controller (service-layer) | 9 | `controller-layer-audit.md` |
| Boundary | 20 | this audit (unchanged from the original boundary count) |
| **Grand total** | **50** | |

Unchanged from the previous grand total of 50 — this audit re-verifies the
Boundary count rather than revising it downward, since the hypothesized
double-count was not present in the original table.
