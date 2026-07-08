# Visibility Audit — Hand-Written OOP Classes vs. Prisma Models

Read-only audit. No files modified.

## Method

Searched `src/` for TypeScript `class` declarations with two passes:

```
Grep: ^(export\s+)?(abstract\s+)?class\s+\w+   → 0 matches
Grep: class\s+\w+  (unanchored, whole tree)     → 1 match, and it's a comment
```

The single hit was `src/lib/utils.ts:1`, a code comment (`// Tailwind class
concat helper...`) — not a `class` keyword usage. **Zero `class` declarations
exist anywhere in `src/`.**

As a second check, all nine files under `src/domain/services/` (the layer
most likely to hold entity-bearing classes — `StockCheckService`,
`SupplierRankingService`, `PurchaseRequestService`,
`ProcurementOrderService`, `DocumentNumberService`, `OrderPricingService`,
`OrderAllocationService`, `NotificationService`, `StockSyncService`) were
confirmed to be **plain function/module exports** (`export function` /
`export async function` / `export const`), not classes. None of them
instantiate entity state as instance fields — they take Prisma-shaped
objects or IDs as parameters and return plain values.

React components (`.tsx` files) were not separately enumerated per the
task's IGNORE instruction — none were observed defining a `class` in the
searches above regardless (this codebase uses function components
throughout).

## Step 2 — Field/visibility table

**Not applicable — there is nothing to list.** No hand-authored class in
this codebase declares entity fields with TypeScript access modifiers
(`private` / `protected` / `public` / no-modifier / `#field` / constructor
parameter properties). The table structure below is included per the task
template, with an explicit empty result:

| Class | Field | Declared modifier | UML visibility | Notes |
|---|---|---|---|---|
| — | — | — | — | No `class` declarations found in `src/`. All entity data flows through Prisma's generated client types (interfaces, not classes — no access modifiers exist on them by construction) and plain TypeScript object/function signatures in domain services. |

## Step 3 — Coverage check

| Entity | Status |
|---|---|
| User | NO OOP class — exists only as a Prisma model (no code-level visibility; UML convention applies) |
| ClientOrder | NO OOP class — Prisma model only |
| OrderItem | NO OOP class — Prisma model only |
| OrderItemAllocation | NO OOP class — Prisma model only |
| Supplier | NO OOP class — Prisma model only |
| SupplierProduct | NO OOP class — Prisma model only |
| PurchaseRequest | NO OOP class — Prisma model only |
| PurchaseRequestItem | NO OOP class — Prisma model only |
| PurchaseRequestItemSupplier | NO OOP class — Prisma model only |
| ProcurementOrder | NO OOP class — Prisma model only |
| ProcurementOrderLine | NO OOP class — Prisma model only |
| StockSnapshot | NO OOP class — Prisma model only |
| StockCheckSession | NO OOP class — Prisma model only |
| Notification | NO OOP class — Prisma model only |
| CommercialProposal | NO OOP class — Prisma model only |
| ProformaInvoice | NO OOP class — Prisma model only |
| SupplierPhone | NO OOP class — Prisma model only |
| SupplierTypeAssignment | NO OOP class — Prisma model only |
| SupplierStatutAssignment | NO OOP class — Prisma model only |
| SupplierBrandCoverage | NO OOP class — Prisma model only |
| SupplierCategoryCoverage | NO OOP class — Prisma model only |

**21 of 21 entities: Prisma-only. 0 of 21 entities have a hand-written OOP
class.**

(Per task instructions, `node_modules/.prisma` and `@prisma/client`
generated output was excluded from the search — those are TypeScript
`interface`/`type` declarations with no access-modifier syntax at all,
consistent with "Prisma model only" above, not a separate OOP source.)

## Step 4 — Report

- **Entities with a real OOP class:** 0
- **Entities that are Prisma-only:** 21 (100%)
- **Prisma-only dominates completely.** There is no code-level visibility
  to extract for any entity in this codebase — no `private`, `protected`,
  `public`, `#field`, or constructor-parameter-property declarations exist
  anywhere in `src/`. Every entity is represented at runtime by a
  Prisma-generated `interface`/type (plain data shape, no access modifiers
  by construction — TypeScript interfaces cannot carry visibility keywords)
  and manipulated through plain functions in `src/domain/services/`.

**Implication for the class diagram:** visibility on the entity classes
cannot be sourced from code — it must be assigned by UML convention, as
was done in `docs/class-diagram-audit.md` (all persistent attributes marked
PRIVATE `-`, per standard entity-class modeling practice). There is no
actual/real modifier to report per-field because none exists in this
codebase; any table claiming otherwise would be inventing information the
source does not contain.
