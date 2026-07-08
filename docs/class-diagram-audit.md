# Class Diagram Audit — HYDEL Data Model

Source of truth: `prisma/schema.prisma` (515 lines), cross-checked against
`prisma/migrations/` folder names (14 migrations, latest applied:
`20260522155542_add_supplier_product_price_date`). No drift detected — the
last migration's name matches the `SupplierProduct.priceDate` field present
in the schema, so `schema.prisma` reflects the final applied state.

This audit is **read-only**. No files were modified.

---

## 1. Entity Inventory

UML convention used throughout: every persisted column is **PRIVATE (-)**
(entity classes expose data via getters/setters, not public fields). No
field in this schema qualifies as a public-contract exception — all are
marked PRIVATE. Prisma type → UML type mapping: `String→String`, `Int→int`,
`Float→float`, `Decimal→decimal`, `DateTime→Date`, `Boolean→boolean`,
enums → their own UML enumeration type.

### User

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| email | - | String | No | UNIQUE | |
| name | - | String | No | | |
| passwordHash | - | String | No | | bcryptjs hash |
| role | - | Role | No | | enum, set at creation only (not editable) |
| isActive | - | boolean | No | | `@default(true)`; deactivation gate in `authorize()` |
| createdAt | - | Date | No | | `@default(now())` |

*Relations only, not attributes:* `ordersCreated`, `ordersConfirmed`, `stockChecks`, `suppliersCreated`, `purchaseRequests`, `assignedRequests`, `notifications`, `proformasGenerated`, `proposalsGenerated`, `procurementOrdersCompleted` — all back-relation arrays.

### ClientOrder

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| clientName | - | String | No | | |
| clientEmail | - | String | Yes | | |
| clientPhone | - | String | Yes | | |
| status | - | OrderStatus | No | | `@default(DRAFT)`; workflow-position dimension |
| createdById | - | String | No | FK → User | |
| createdAt | - | Date | No | | `@default(now())` |
| updatedAt | - | Date | No | | `@updatedAt` |
| deletedAt | - | Date | Yes | | soft-delete marker |
| salesInternalNote | - | String | Yes | | Sales+Admin only visibility |
| salesToPurchasingNote | - | String | Yes | | frozen at first push (one-shot) |
| pushFrozenAt | - | Date | Yes | | set on first push |
| confirmationStatus | - | OrderConfirmationStatus | No | | `@default(WORKING)`; deal-lifecycle dimension |
| confirmedAt | - | Date | Yes | | |
| confirmedById | - | String | Yes | FK → User | |

*Relations only, not attributes:* `createdBy`, `confirmedBy` (scalar-backed FK objects — the scalar FKs `createdById`/`confirmedById` are the real columns, listed above), `items`, `stockChecks`, `purchaseRequests`, `proposal`, `proforma`, `procurementOrder`.

### OrderItem

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| orderId | - | String | No | FK → ClientOrder | cascade delete |
| productCode | - | String | No | | |
| productName | - | String | No | | |
| quantityRequested | - | int | No | | |
| quantityAvailable | - | int | No | | `@default(0)` — **STUDY-LATER**: should be nullable; UNKNOWN rows currently show 0 instead of null (see schema comment) |
| unitPrice | - | decimal(12,2) | Yes | | cost price from Djawahir; null for UNKNOWN |
| sellingPrice | - | decimal(12,2) | Yes | | what HYDEL charges the client (F5.5) |
| status | - | ItemStatus | No | | `@default(MISSING)` |
| salesInternalNote | - | String | Yes | | editable even on pushed items |
| salesToPurchasingNote | - | String | Yes | | frozen at push time |
| pushedToPurchasingAt | - | Date | Yes | | freezes the item once set |
| previousStatus | - | ItemStatus | Yes | | captured on re-check for change detection |

*Relations only, not attributes:* `order`, `allocations`.

### OrderItemAllocation

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| orderItemId | - | String | No | FK → OrderItem | cascade delete |
| sourceKind | - | AllocationSourceKind | No | | STOCK or SUPPLIER |
| supplierId | - | String | Yes | FK → Supplier | null when sourceKind = STOCK |
| quantity | - | int | No | | |
| unitPrice | - | decimal(12,2) | No | | |
| createdAt | - | Date | No | | `@default(now())` |
| updatedAt | - | Date | No | | `@updatedAt` |

*Relations only, not attributes:* `orderItem`, `supplier`.

### StockCheckSession

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| csvFileName | - | String | No | | |
| uploadedById | - | String | No | FK → User | |
| orderId | - | String | Yes | FK → ClientOrder | |
| processedAt | - | Date | No | | `@default(now())` |
| rowsProcessed | - | int | No | | `@default(0)` |

*Relations only, not attributes:* `uploadedBy`, `order`.

### StockSnapshot

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| productCode | - | String | No | PK | natural key, not a cuid |
| productName | - | String | No | | |
| quantityInStock | - | int | No | | never decremented by the app |
| unitPrice | - | decimal(12,2) | Yes | | |
| lastUpdatedAt | - | Date | No | | `@updatedAt`; one writer (`StockSyncService`) |

*Relations only, not attributes:* none — `StockSnapshot` has no FKs, no back-relations. It is a pure Djawahir mirror.

### Supplier

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| name | - | String | No | | |
| contactEmail | - | String | Yes | | |
| contactPhone | - | String | Yes | | |
| paymentFlexibilityScore | - | float | No | | `@default(2.5)`; ranking criterion 1, weight 0.40 |
| availabilityScore | - | float | No | | `@default(2.5)`; ranking criterion 2, weight 0.30 |
| customerServiceScore | - | float | No | | `@default(2.5)`; ranking criterion 4, weight 0.10 |
| createdById | - | String | No | FK → User | |
| createdAt | - | Date | No | | `@default(now())` |
| deletedAt | - | Date | Yes | | soft-delete |
| wilaya | - | String | Yes | | V2 field |
| address | - | String | Yes | | V2 field |
| responsable | - | String | Yes | | V2 field |
| website | - | String | Yes | | V2 field |
| facebook | - | String | Yes | | V2 field |
| ouedkniss | - | String | Yes | | V2 field |
| fax | - | String | Yes | | V2 field |
| dateAppel | - | Date | Yes | | V2 field, CRM tracking |
| dateMission | - | Date | Yes | | V2 field, CRM tracking |
| lastComment | - | String | Yes | | V2 field |
| commentHistory | - | String | Yes | | V2 field — **ambiguous**: plain `String`, not `Json`; unclear if it holds serialized/delimited multi-entry history or free text. Flag for supervisor. |
| workedWithBefore | - | boolean | No | | `@default(false)`; UI metadata only, NOT folded into ranking score (v1) |

*Relations only, not attributes:* `products`, `purchaseRequestItemSuppliers`, `phones`, `types`, `statuts`, `brandCoverage`, `categoryCoverage`, `allocations`, `procurementOrderLines`, `createdBy`.

### SupplierProduct

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| supplierId | - | String | No | FK → Supplier | cascade delete |
| productCode | - | String | No | | indexed — ranking query filters on this |
| productName | - | String | No | | |
| unitPrice | - | decimal(12,2) | No | | ranking criterion 3 (price), min-max normalized at ranking time |
| deliveryTimeDays | - | int | No | | `@default(7)` |
| priceDate | - | Date | Yes | | when price was quoted (most recent field added) |
| updatedAt | - | Date | No | | `@updatedAt` |

*Relations only, not attributes:* `supplier`.

### PurchaseRequest

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| orderId | - | String | No | FK → ClientOrder | one PR per order (not DB-enforced unique, but one-per-order by convention — see note below) |
| requestedById | - | String | No | FK → User | |
| assignedToId | - | String | Yes | FK → User | reserved for future "claimed" transition; always null currently |
| status | - | PurchaseRequestStatus | No | | `@default(PENDING)` |
| createdAt | - | Date | No | | `@default(now())` |
| confirmedAt | - | Date | Yes | | **STUDY-LATER**: unused, redundant with `investigationDoneAt`, slated for removal |
| purchasingOrderNote | - | String | Yes | | frozen on submit |
| investigationDoneAt | - | Date | Yes | | |

*Relations only, not attributes:* `order`, `requestedBy`, `assignedTo`, `items`.

> Note: `PurchaseRequest.orderId` has **no `@unique` constraint** in schema.prisma despite CLAUDE.md describing "one PR per order" — the one-per-order invariant is enforced by application logic (`PurchaseRequestService` checks for an existing PR before creating), not by the database schema. Flagged as a schema/documentation difference — trusting schema.prisma per instructions.

### PurchaseRequestItem

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| purchaseRequestId | - | String | No | FK → PurchaseRequest | cascade delete |
| productCode | - | String | No | | |
| productName | - | String | No | | |
| quantityNeeded | - | int | No | | |
| foundStatus | - | ItemFoundStatus | Yes | | per-item summary |
| purchasingNote | - | String | Yes | | frozen on submit |

*Relations only, not attributes:* `purchaseRequest`, `suppliers`.

### PurchaseRequestItemSupplier

*(Association/join entity — see Section 4.)*

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| purchaseRequestItemId | - | String | No | FK → PurchaseRequestItem | cascade delete |
| supplierId | - | String | No | FK → Supplier | |
| confirmedPrice | - | decimal(12,2) | No | | |
| confirmedQuantity | - | int | No | | |
| confirmedPriceValidUntil | - | Date | Yes | | renamed from `deliveryTimeDays` (migration `20260518120000`) |
| supplierNote | - | String | Yes | | frozen on submit |
| createdAt | - | Date | No | | `@default(now())` |

*Relations only, not attributes:* `purchaseRequestItem`, `supplier`.

### Notification

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| recipientId | - | String | No | FK → User | |
| type | - | NotificationType | No | | |
| message | - | String | No | | French content |
| linkUrl | - | String | Yes | | |
| isRead | - | boolean | No | | `@default(false)` |
| createdAt | - | Date | No | | `@default(now())` |

*Relations only, not attributes:* `recipient`.

### CommercialProposal (UI label: "Bon d'Achat")

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| orderId | - | String | No | FK → ClientOrder, UNIQUE | enforces 1:1 with ClientOrder |
| generatedById | - | String | No | FK → User | |
| notes | - | String | Yes | | |
| validUntil | - | Date | Yes | | always null for Bon d'Achat by design (commitment, not time-bound) |
| pdfPath | - | String | Yes | | |
| createdAt | - | Date | No | | `@default(now())` |

*Relations only, not attributes:* `order`, `generatedBy`.

### ProformaInvoice (UI label: "Facture Proforma")

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| orderId | - | String | No | FK → ClientOrder, UNIQUE | enforces 1:1 with ClientOrder |
| generatedById | - | String | No | FK → User | |
| invoiceNumber | - | String | No | UNIQUE | format `HYD-FP-NNNNNN/MM/YYYY` |
| taxRate | - | decimal(5,2) | No | | `@default(19.00)`; stored but treated as 0 conceptually (HT-only doc per CLAUDE.md) — **flag**: default value (19.00) does not match the documented HT-only behavior; worth confirming with student whether app code overrides this at write time |
| totalHT | - | decimal(12,2) | No | | |
| totalTTC | - | decimal(12,2) | No | | per CLAUDE.md, totalTTC = totalHT (HT-only) |
| pdfPath | - | String | Yes | | |
| createdAt | - | Date | No | | `@default(now())` |

*Relations only, not attributes:* `order`, `generatedBy`.

### SupplierPhone

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| supplierId | - | String | No | FK → Supplier | cascade delete |
| label | - | String | No | | e.g. "Mob-1", "Tél fixe" |
| number | - | String | No | | |

*Relations only, not attributes:* `supplier`.

### SupplierTypeAssignment

*(Association/join entity — see Section 4.)*

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| supplierId | - | String | No | FK → Supplier, UNIQUE(composite) | cascade delete; `@@unique([supplierId, type])` |
| type | - | SupplierTypeKind | No | UNIQUE(composite) | |

*Relations only, not attributes:* `supplier`.

### SupplierStatutAssignment

*(Association/join entity — see Section 4.)*

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| supplierId | - | String | No | FK → Supplier, UNIQUE(composite) | cascade delete; `@@unique([supplierId, statut])` |
| statut | - | SupplierStatut | No | UNIQUE(composite) | |

*Relations only, not attributes:* `supplier`.

### SupplierBrandCoverage

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| supplierId | - | String | No | FK → Supplier, UNIQUE(composite) | cascade delete; `@@unique([supplierId, family])` |
| family | - | String | No | UNIQUE(composite) | one of 12 brand families |
| brandNames | - | String | No | | free text, e.g. "GRUNDFOS, WILO" |

*Relations only, not attributes:* `supplier`.

### SupplierCategoryCoverage

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| supplierId | - | String | No | FK → Supplier, UNIQUE(composite) | cascade delete; `@@unique([supplierId, category, subCategory])` |
| category | - | String | No | UNIQUE(composite) | one of 33 top-level categories |
| subCategory | - | String | No | UNIQUE(composite) | one of ~140 sub-categories |

*Relations only, not attributes:* `supplier`.

### ProcurementOrder

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| orderId | - | String | No | FK → ClientOrder, UNIQUE | enforces 1:1 with ClientOrder |
| isCompleted | - | boolean | No | | `@default(false)`; no lifecycle enum by design |
| completedAt | - | Date | Yes | | |
| completedById | - | String | Yes | FK → User | |
| createdAt | - | Date | No | | `@default(now())` |

*Relations only, not attributes:* `order`, `completedBy`, `lines`.

### ProcurementOrderLine

| Attribute | Visibility | Type | Nullable | Key | Notes |
|---|---|---|---|---|---|
| id | - | String | No | PK | `@default(cuid())` |
| procurementOrderId | - | String | No | FK → ProcurementOrder | cascade delete |
| productCode | - | String | No | | snapshot from OrderItemAllocation |
| productName | - | String | No | | snapshot |
| sourceKind | - | AllocationSourceKind | No | | STOCK or SUPPLIER (reused enum) |
| supplierId | - | String | Yes | FK → Supplier | null when sourceKind = STOCK |
| supplierNameSnapshot | - | String | Yes | | denormalized; survives supplier soft-delete |
| quantity | - | int | No | | |
| unitPrice | - | decimal(12,2) | No | | |
| totalPrice | - | decimal(12,2) | No | | pre-computed `quantity * unitPrice` |
| createdAt | - | Date | No | | `@default(now())` |

*Relations only, not attributes:* `procurementOrder`, `supplier`.

**Total: 21 models.**

---

## 2. Enums

| Enum | Values |
|---|---|
| `Role` | SALES, PURCHASING_TEAM, ADMIN |
| `OrderStatus` | DRAFT, STOCK_CHECKED, AWAITING_PURCHASING, PURCHASING_CONFIRMED, PROPOSAL_SENT, PROFORMA_ISSUED, CLOSED |
| `ItemStatus` | AVAILABLE, MISSING, PARTIAL, UNKNOWN |
| `PurchaseRequestStatus` | PENDING, IN_PROGRESS, RESOLVED, CONFIRMED_BY_SALES, DISMISSED_BY_SALES |
| `NotificationType` | MISSING_ITEMS, STOCK_CONFIRMED, NEW_ASSIGNMENT, GENERIC, NEW_PROCUREMENT_ORDER |
| `OrderConfirmationStatus` | WORKING, CONFIRMED_BY_CLIENT, DISMISSED |
| `ItemFoundStatus` | FOUND, NOT_FOUND, PARTIAL |
| `SupplierTypeKind` | IMPORTATEUR, FABRICANT, DISTRIBUTEUR, REVENDEUR |
| `SupplierStatut` | INTERESSANT, A_RAPPELER, A_VISITER, DEJA_AVANCE |
| `AllocationSourceKind` | STOCK, SUPPLIER |

**Total: 10 enums.**

> **Discrepancy flag:** `NotificationType.NEW_ASSIGNMENT` exists in `schema.prisma` but CLAUDE.md's "Notification types (4)" section only documents `MISSING_ITEMS`, `STOCK_CONFIRMED`, `NEW_PROCUREMENT_ORDER`, and `GENERIC` — 4 of the 5 enum values. `NEW_ASSIGNMENT` appears to have no current call site (consistent with `PurchaseRequest.assignedToId` being "reserved for future" and always null). Trusting schema.prisma: the enum has 5 values; draw all 5 on the UML enumeration, but note `NEW_ASSIGNMENT` as currently unused/reserved.

---

## 3. Relationships

| From | To | Cardinality | FK field | On delete |
|---|---|---|---|---|
| ClientOrder | User | 0..* → 1..1 | `ClientOrder.createdById` | Restrict (default, required FK) |
| ClientOrder | User | 0..* → 0..1 | `ClientOrder.confirmedById` | SetNull (default, optional FK) |
| OrderItem | ClientOrder | 0..* → 1..1 | `OrderItem.orderId` | **Cascade** |
| OrderItemAllocation | OrderItem | 0..* → 1..1 | `OrderItemAllocation.orderItemId` | **Cascade** |
| OrderItemAllocation | Supplier | 0..* → 0..1 | `OrderItemAllocation.supplierId` | SetNull (default, optional FK) |
| StockCheckSession | User | 0..* → 1..1 | `StockCheckSession.uploadedById` | Restrict (default) |
| StockCheckSession | ClientOrder | 0..* → 0..1 | `StockCheckSession.orderId` | SetNull (default) |
| Supplier | User | 0..* → 1..1 | `Supplier.createdById` | Restrict (default) |
| SupplierProduct | Supplier | 0..* → 1..1 | `SupplierProduct.supplierId` | **Cascade** |
| PurchaseRequest | ClientOrder | 0..* → 1..1 | `PurchaseRequest.orderId` | Restrict (default) — see note in §1 re: no DB-level unique |
| PurchaseRequest | User | 0..* → 1..1 | `PurchaseRequest.requestedById` | Restrict (default) |
| PurchaseRequest | User | 0..* → 0..1 | `PurchaseRequest.assignedToId` | SetNull (default) |
| PurchaseRequestItem | PurchaseRequest | 0..* → 1..1 | `PurchaseRequestItem.purchaseRequestId` | **Cascade** |
| PurchaseRequestItemSupplier | PurchaseRequestItem | 0..* → 1..1 | `PurchaseRequestItemSupplier.purchaseRequestItemId` | **Cascade** |
| PurchaseRequestItemSupplier | Supplier | 0..* → 1..1 | `PurchaseRequestItemSupplier.supplierId` | Restrict (default) |
| Notification | User | 0..* → 1..1 | `Notification.recipientId` | Restrict (default) |
| CommercialProposal | ClientOrder | 0..1 → 1..1 | `CommercialProposal.orderId` (unique) | Restrict (default) |
| CommercialProposal | User | 0..* → 1..1 | `CommercialProposal.generatedById` | Restrict (default) |
| ProformaInvoice | ClientOrder | 0..1 → 1..1 | `ProformaInvoice.orderId` (unique) | Restrict (default) |
| ProformaInvoice | User | 0..* → 1..1 | `ProformaInvoice.generatedById` | Restrict (default) |
| SupplierPhone | Supplier | 0..* → 1..1 | `SupplierPhone.supplierId` | **Cascade** |
| SupplierTypeAssignment | Supplier | 0..* → 1..1 | `SupplierTypeAssignment.supplierId` | **Cascade** |
| SupplierStatutAssignment | Supplier | 0..* → 1..1 | `SupplierStatutAssignment.supplierId` | **Cascade** |
| SupplierBrandCoverage | Supplier | 0..* → 1..1 | `SupplierBrandCoverage.supplierId` | **Cascade** |
| SupplierCategoryCoverage | Supplier | 0..* → 1..1 | `SupplierCategoryCoverage.supplierId` | **Cascade** |
| ProcurementOrder | ClientOrder | 0..1 → 1..1 | `ProcurementOrder.orderId` (unique) | Restrict (default) |
| ProcurementOrder | User | 0..* → 0..1 | `ProcurementOrder.completedById` | SetNull (default) |
| ProcurementOrderLine | ProcurementOrder | 0..* → 1..1 | `ProcurementOrderLine.procurementOrderId` | **Cascade** |
| ProcurementOrderLine | Supplier | 0..* → 0..1 | `ProcurementOrderLine.supplierId` | SetNull (default) |

**Total: 29 direct FK relationships** (one row per FK-bearing field enumerated in §1).

> Prisma leaves `onDelete` unspecified for most relations. Emulated default referential actions (used here since no `onDelete` is written in schema.prisma for those rows): **Restrict** when the FK column is required (non-nullable), **SetNull** when the FK column is optional (nullable). Only relations with an explicit `onDelete: Cascade` in the schema are marked **Cascade** above — these are the parent/child compositions (ClientOrder→OrderItem, PurchaseRequest→PurchaseRequestItem→PurchaseRequestItemSupplier, Supplier→its five V2 child tables and SupplierProduct, ProcurementOrder→ProcurementOrderLine, OrderItem→OrderItemAllocation).

### Many-to-many via join entities

- **Supplier ↔ PurchaseRequestItem**, resolved via **`PurchaseRequestItemSupplier`** (association class carrying its own attributes: `confirmedPrice`, `confirmedQuantity`, `confirmedPriceValidUntil`, `supplierNote`). This is the multi-supplier-per-item design — draw as an association class, not a plain join table, since it has payload beyond the two FKs.
- **Supplier ↔ SupplierTypeKind**, resolved via **`SupplierTypeAssignment`** (pure join — no payload beyond the enum value itself; `@@unique([supplierId, type])` enforces set semantics).
- **Supplier ↔ SupplierStatut**, resolved via **`SupplierStatutAssignment`** (pure join, same shape as above).
- **OrderItem ↔ Supplier**, resolved via **`OrderItemAllocation`** — technically a one-to-many from OrderItem (not m:n, since each allocation belongs to exactly one OrderItem), but it plays the same "association class with payload" role: `sourceKind`, `quantity`, `unitPrice` live on the join.

---

## 4. Diagram Scope Recommendation

### CORE (draw first — order lifecycle + supplier ranking chain)
- `User` (actor/creator reference for nearly everything)
- `ClientOrder`
- `OrderItem`
- `OrderItemAllocation`
- `Supplier`
- `SupplierProduct`
- `PurchaseRequest`
- `PurchaseRequestItem`
- `PurchaseRequestItemSupplier`
- `ProcurementOrder`
- `ProcurementOrderLine`

This set is the full order → stock-check → push → investigation → confirm → procurement pipeline plus the ranking inputs (`Supplier` scores, `SupplierProduct.unitPrice`).

### SUPPORTING (audit / log / snapshot tables — draw second, or omit if the diagram needs to stay small)
- `StockSnapshot` — read-only Djawahir mirror, no FKs at all
- `StockCheckSession` — audit trail of CSV imports
- `Notification` — cross-cutting messaging, not part of the domain lifecycle
- `CommercialProposal` — document-generation output (Bon d'Achat)
- `ProformaInvoice` — document-generation output (Facture Proforma)
- `SupplierPhone`, `SupplierTypeAssignment`, `SupplierStatutAssignment`, `SupplierBrandCoverage`, `SupplierCategoryCoverage` — V2 directory detail, satellite to `Supplier`; useful for showing the directory's richness but not essential to the core workflow story

### Pure association/join classes (flag distinctly in the diagram — stereotype «association class» or draw as diamond-linked)
- `PurchaseRequestItemSupplier` (association class with payload — CORE, must be drawn as such since it carries the confirmed price/quantity/delivery data)
- `SupplierTypeAssignment` (pure join, SUPPORTING)
- `SupplierStatutAssignment` (pure join, SUPPORTING)
- `OrderItemAllocation` (association-with-payload between OrderItem and Supplier, but structurally a plain one-to-many entity — CORE)

`SupplierBrandCoverage` and `SupplierCategoryCoverage` are NOT joins between two entity tables — `family`/`category`/`subCategory` are plain string columns (drawn from constants, not FK'd to their own lookup tables), so these are ordinary child entities of `Supplier`, not association classes.

---

## Report

- **Total models:** 21
- **Total enums:** 10
- **Total relationships:** 29 direct FK-based associations (2 of these — `PurchaseRequestItemSupplier`'s two FKs and `OrderItemAllocation`'s two FKs — are payload-bearing association classes rather than plain associations; 2 more — `SupplierTypeAssignment` and `SupplierStatutAssignment` — are pure joins; all called out separately in §3/§4 for diagramming purposes)

### Ambiguous / flagged fields
- `Supplier.commentHistory` (`String?`) — plain string, not `Json`; unclear whether it holds structured multi-entry history or free text. Confirm intended shape with the student before modeling it as anything other than a single `String` attribute.
- `ProformaInvoice.taxRate` defaults to `19.00` in the schema even though CLAUDE.md and the `totalTTC = totalHT` convention describe the document as HT-only. The column exists and is non-null; whichever value application code writes at generation time governs actual behavior — schema alone doesn't resolve this. Flagged, not resolved, per "trust schema.prisma, flag differences" instruction.
- `PurchaseRequest.orderId` has no `@unique` constraint despite the documented "one PR per order" invariant — enforced in application code (`PurchaseRequestService`), not the database. Worth a note on the diagram if strict UML multiplicity (1) is expected, since the schema alone only supports 0..* → 1.
- `NotificationType.NEW_ASSIGNMENT` — enum value present in schema, not mentioned in CLAUDE.md's 4-type list, no apparent current call site (consistent with the still-unused `PurchaseRequest.assignedToId`). Include it in the enumeration for completeness; note it as reserved/unused.
- `PurchaseRequest.confirmedAt` and `OrderItem.quantityAvailable`'s non-nullability are both flagged in-schema by the student as deferred cleanup (see CLAUDE.md "Known schema cleanup deferred") — carried into this audit for visibility, not new findings.
