# HYDEL-CONNECT — Complete Page Map

**Purpose of this document:** a business-readable inventory of every screen in the application, how the screens nest inside each other, who is allowed in, and what each screen is for.

**Scope:** 21 real pages (addressable web addresses) plus 5 pop-up windows that behave like screens of their own. Read-only documentation — no application code was changed.

**Date produced:** 27 November 2026

---

## How access control works (read this before the table)

Access is decided in two places:

1. **The front door.** Everything under `/dashboard` requires being signed in. Anyone not signed in is sent to the login screen.
2. **Each individual screen.** Most screens then check the visitor's department. There are exactly three departments (roles): **Sales**, **Purchasing**, and **Admin**.

Some screens only do check #1 — they let *any* signed-in person in, regardless of department. Those screens are simply *not shown in the menu* for departments that shouldn't normally use them. This matters: "not in my menu" is not the same as "blocked". Those cases are flagged in the table with **(not blocked, just hidden from the menu)** and listed again in the "Needs clarification" section at the end.

Three further rules worth knowing:

- **Sales sees only its own orders.** A salesperson opening another salesperson's order gets a "not found" message rather than a "forbidden" message — deliberately, so they cannot even confirm the other order exists.
- **Admin sees everything** that Sales and Purchasing can see, plus user management.
- **Closed orders become read-only.** Once an order is marked Confirmed or Dismissed, its screen still opens but almost all buttons disappear. The two commercial-document buttons stay available on confirmed orders (so an invoice can still be issued after the deal is signed), but not on dismissed ones.

---

## a. Page hierarchy (tree)

```
/  Entry point — immediately forwards to the Home dashboard
│
├── /login                                     Sign in (the only page open to the public)
│
└── /dashboard                                 Home dashboard (department-specific welcome + live counters)
    │
    ├── /dashboard/orders                      Active Orders list
    │   ├── /dashboard/orders/new               Create a new client order
    │   ├── /dashboard/orders/history           Closed Orders archive
    │   └── /dashboard/orders/[id]              Order detail — the main Sales workspace
    │        ├── (pop-up) Edit order items
    │        ├── (pop-up) Send items to Purchasing
    │        ├── (pop-up) Confirm or Dismiss the order
    │        └── (pop-up) Produce a commercial document (Bon d'Achat or Proforma)
    │
    ├── /dashboard/market-investigation        Market Investigation board (Purchasing's active work queue)
    │   ├── /dashboard/market-investigation/history      Closed investigations archive
    │   └── /dashboard/market-investigation/[prId]       Investigation worksheet for one order
    │            └── (pop-up) Submit investigation back to Sales
    │
    ├── /dashboard/purchase-requests          Purchase Requests list (Purchasing's buying checklist)
    │   ├── /dashboard/purchase-requests/history         Completed purchase requests archive
    │   └── /dashboard/purchase-requests/[poId]          Purchase request detail — what to buy, from whom
    │
    ├── /dashboard/suppliers                  Supplier Directory
    │   ├── /dashboard/suppliers/new                     Add a new supplier
    │   ├── /dashboard/suppliers/[supplierId]/edit       Edit a supplier + manage its price list
    │   └── /dashboard/suppliers/products               Product Catalogue (see note below)
    │
    ├── /dashboard/notifications              Notifications inbox
    │
    └── /dashboard/admin/users                User Management (Admin only)
        ├── /dashboard/admin/users/new                   Create a user account
        └── /dashboard/admin/users/[userId]/edit         Edit a user account
```

**Note on the Product Catalogue.** By web address it sits *under* the Supplier Directory, but the side menu presents it as a separate top-level entry called "Product Catalog". The tree above follows the web address; the menu treats it as a sibling of Suppliers.

**Reading `[id]`, `[prId]`, `[poId]`, `[supplierId]`, `[userId]`.** These are placeholders for one specific record. `/dashboard/orders/[id]` is one template that produces a distinct screen per order.

---

## b. Page details

| Route | Page name | Parent page | Who can access | Main purpose | Key actions | Main data read / written |
|---|---|---|---|---|---|---|
| `/` | Entry point | — | Anyone | Sends every visitor straight to the Home dashboard; nothing is displayed. | None (automatic forward) | None |
| `/login` | Sign in | — | Anyone (public) | Lets an existing employee sign in; there is no self-registration anywhere in the app. | Enter e-mail + password and sign in; switch language; switch light/dark appearance | Reads: User account (to verify credentials). Deactivated accounts are refused here. |
| `/dashboard` | Home dashboard | Entry point | Any signed-in person; the content shown is tailored per department | Gives each department a personalised starting point: a greeting, live counters, and a four-step reminder of their part of the process. | Jump to any shortcut or counter (all are links); no data is changed here | Reads: counts of active Orders, open Investigations, Suppliers, active Users (counters are filtered to what the department may see) |
| `/dashboard/orders` | Active Orders | Home dashboard | Sales (own orders only), Admin (all orders). Purchasing can also open it **(not blocked, just hidden from the menu)** — read-only in practice | Lists client orders that are still in play, newest first, capped at 50. | Open an order; start a new order (Sales and Admin only) | Reads: Client Order (client name, workflow status, creation date) |
| `/dashboard/orders/new` | New Order | Active Orders | Sales, Admin (enforced) | Captures a new client order: client contact details plus the list of products and quantities requested. | Add / remove product lines; search the Djawahir stock list by product name or code; write a private internal note per order and per line; submit the order | Writes: Client Order, Order Items. On save the system refreshes the Djawahir stock extract and classifies every line as Available / Partial / Missing / Unknown |
| `/dashboard/orders/history` | Closed Orders | Active Orders | Sales (own), Admin (all). Purchasing can also open it **(not blocked, just hidden from the menu)** | Archive of orders that have been confirmed by the client or dismissed, newest closure first, capped at 50. | Open an order (opens read-only); Admin only: reopen a closed order back to active | Reads: Client Order (workflow status, confirmation status, closure date). Admin reopen writes back to Client Order and reopens any investigation that was auto-closed with it |
| `/dashboard/orders/[id]` | Order detail | Active Orders (or Closed Orders / Notifications, depending on where you came from) | Any signed-in person, except that Sales may only open **its own** orders; others get "not found". Buttons are then gated by department and by order state | The main working surface for one order: stock position per line, decisions on where to source each line, selling price and margin, the Purchasing results, and the commercial documents. | Re-check stock; edit line items; choose a sourcing split per line (from own stock and/or named suppliers); set the client selling price (saves automatically); read Purchasing's returned prices; produce a Bon d'Achat or Proforma PDF; confirm or dismiss the order; write and edit private internal notes | Reads: Client Order, Order Items, stock snapshot per product, all Investigations and the supplier prices they returned, calculated cost / selling / margin totals. Writes: sourcing allocations, selling price, internal notes |
| *(pop-up)* Edit order items | Edit order items | Order detail | Sales / Admin, only while the order is active and Purchasing has not yet returned results | Lets the salesperson correct the order's product lines after creation. | Change quantity, change product, add a line, remove a line, save | Writes: Order Items. Lines already sent to Purchasing are shown but frozen; the rest are re-classified against stock on save |
| *(pop-up)* Send items to Purchasing | Send items to Purchasing | Order detail | Sales / Admin, only while the order is active | Hands selected unavailable lines over to the Purchasing department to source. | Tick the lines to hand over; write a message to Purchasing per line; write one message for the whole order (only possible on the very first hand-over); submit | Writes: Investigation (created or extended), Investigation Items, hand-over messages (permanently frozen once sent). Notifies every Purchasing user |
| *(pop-up)* Confirm or Dismiss | Close the order | Order detail | Sales / Admin, only while the order is active | Records the final outcome of the deal — the client signed, or the client walked away. | Confirm (client signed) or Dismiss, with a "this cannot be undone" warning | Writes: Client Order outcome, who closed it and when. Auto-closes any open Investigation. On Confirm only, also creates the Purchase Request checklist for Purchasing and notifies them |
| *(pop-up)* Commercial document | Bon d'Achat / Proforma Invoice | Order detail | Sales / Admin, while the order is active **or** already confirmed (blocked once dismissed) | Produces the two client-facing French documents as downloadable PDFs. | Review and adjust the document lines and prices; set a validity date (Proforma only); generate and download the PDF | Reads: Order Items plus resolved selling prices. Writes: the stored Bon d'Achat or Proforma record (re-generating overwrites the previous one) and advances the order's workflow stage |
| `/dashboard/market-investigation` | Market Investigation | Home dashboard | Purchasing, Admin (enforced) | Purchasing's active work queue: one entry per order that Sales has handed over, oldest-waiting first, with recently submitted ones below for reference. | Open an investigation; go to the investigation archive | Reads: Investigation (client, originating salesperson, number of items, status, date) |
| `/dashboard/market-investigation/history` | Investigation history | Market Investigation | Purchasing, Admin (enforced) | Archive of investigations that were closed automatically because Sales confirmed or dismissed the underlying order. | Open an investigation (read-only) | Reads: Investigation and its originating Client Order |
| `/dashboard/market-investigation/[prId]` | Investigation worksheet | Market Investigation (or Investigation history / Notifications) | Purchasing, Admin (enforced). Becomes read-only once submitted or once the order closes | Where Purchasing records, per requested product, which suppliers can supply it, at what price, in what quantity, and until when that price holds. | Mark each product Found / Partly found / Not found; attach one or several suppliers per product (chosen from a ranked shortlist); enter confirmed price, quantity and price-valid-until date per supplier; write notes per supplier, per product, and for the whole investigation; submit the finished investigation | Reads: Investigation, Order Items, Suppliers and their rating scores. Writes: supplier lines, statuses and notes. On submit everything freezes, the order moves to "Purchasing confirmed", and the originating salesperson is notified |
| `/dashboard/purchase-requests` | Purchase Requests | Home dashboard | Purchasing, Admin (enforced). Sales has no entry point to this area at all | Purchasing's buying checklist: one entry per confirmed order, showing how many lines to buy and from how many different suppliers. | Open a purchase request; go to the completed archive | Reads: Purchase Request, its lines, the originating Client Order, count of distinct suppliers |
| `/dashboard/purchase-requests/history` | Completed Purchase Requests | Purchase Requests | Purchasing, Admin (enforced) | Archive of purchase requests already marked as fully procured. | Open a completed request (read-only); return to the active list | Reads: Purchase Request (completion date, who completed it, line count) |
| `/dashboard/purchase-requests/[poId]` | Purchase Request detail | Purchase Requests (or Completed Purchase Requests) | Purchasing, Admin (enforced) | The actual buying instruction: what comes out of own stock, and then one block per supplier listing exactly what to order from them, with sub-totals and a grand total. | Mark the whole request as completed (with a confirmation warning; cannot be reversed afterwards) | Reads: Purchase Request lines, Supplier contact details, originating client details. Writes: completion flag, completion date, who completed it. No notification is sent |
| `/dashboard/suppliers` | Supplier Directory | Home dashboard | Purchasing, Admin (enforced) | The searchable register of all suppliers, with their region, type, commercial follow-up status and three rating scores. | Filter by supplier, product category, sub-category, region, supplier type, "worked with before", and follow-up status; add a supplier; edit a supplier; remove a supplier (with confirmation) | Reads: Supplier plus its types, follow-up statuses and category coverage. Writes: supplier removal (kept in the database, hidden from lists) |
| `/dashboard/suppliers/new` | New Supplier | Supplier Directory | Purchasing, Admin (enforced) | Registers a new supplier with the full set of commercial and contact details. | Fill in identity, region and address, supplier types, several phone numbers, website / social links, commercial follow-up dates and comments, brand coverage, product-category coverage, and the three rating scores; save | Writes: Supplier and all its related detail records |
| `/dashboard/suppliers/[supplierId]/edit` | Edit Supplier | Supplier Directory | Purchasing, Admin (enforced) | Maintains an existing supplier's file and, on the same screen, the price list of products that supplier offers. | Edit every field above; add, change or remove the supplier's products with unit price, delivery time and the date the price was quoted | Reads / writes: Supplier, its phones, types, follow-up statuses, brand and category coverage, and its Supplier Products |
| `/dashboard/suppliers/products` | Product Catalogue | Supplier Directory (shown in the menu as a top-level entry) | Purchasing, Admin (enforced) | Lets Purchasing look up a product and immediately see every supplier offering it, cheapest first, with a comparison score per supplier. | Pick a product by code or name; filter by category, sub-category or supplier; open a supplier's file in a new tab | Reads: Supplier Products joined to Suppliers (price, quote date, region, rating score). Display-only, capped at 500 rows |
| `/dashboard/notifications` | Notifications | Home dashboard | Any signed-in person. Sales and Purchasing see **only their own**; Admin sees everyone's | The inbox for the three events that cross departments: items handed to Purchasing, investigation results returned to Sales, and a new purchase request for Purchasing. | Open the linked order / investigation / purchase request; mark one as read; mark all as read. Admin instead gets a per-user filter and no "mark read" buttons (Admin cannot mark someone else's notifications) | Reads: Notification (and the recipient's name for Admin). Writes: read / unread state |
| `/dashboard/admin/users` | User Management | Home dashboard | Admin only (enforced) | The register of all employee accounts with their department and whether they can still sign in. | Create a user; edit a user; deactivate or reactivate a user (an Admin cannot deactivate their own account) | Reads: User (name, e-mail, department, active, created date). Writes: active / inactive state |
| `/dashboard/admin/users/new` | New User | User Management | Admin only (enforced) | Creates an employee account — the only way anyone gets access to the system. | Enter name, e-mail, department and an initial password (minimum 8 characters); save | Writes: User, with the password stored in encrypted form. E-mail must be unique |
| `/dashboard/admin/users/[userId]/edit` | Edit User | User Management | Admin only (enforced) | Updates an existing employee account. | Change name, e-mail and department; optionally set a new password (leaving it blank keeps the current one) | Reads / writes: User |

---

## c. Needs clarification

These are observations, not conclusions. Each one is a question for the product owner rather than something this document decides.

**1. Three screens let any signed-in person in, and rely on the menu to hide them.**
`/dashboard/orders`, `/dashboard/orders/history` and `/dashboard/orders/[id]` only check that the visitor is signed in. A Purchasing user who types or pastes one of those addresses will see client orders — including, on the detail screen, client contact details and internal commercial figures. The code comments say this is intentional ("they can see orders, just no write actions"), and the action buttons are indeed hidden for them. It is still worth confirming that Purchasing is *meant* to be able to read order detail, because the menu currently implies they cannot.

**2. The user-edit screen is more permissive than the project documentation claims.**
The project's own specification states that a user's department is fixed at creation and that there is no password reset. The actual Edit User screen lets an Admin change the department *and* set a new password, and the server accepts both. Either the documentation is out of date or the screen is doing more than intended. This should be resolved deliberately, since changing someone's department silently changes what they can see.

**3. Two different features are both called "Purchase Requests" in conversation.**
- "Market Investigation" is the older feature (finding suppliers and prices). Internally the records are still named *purchase requests*, and one column header on its archive screen still reads "PR Status".
- "Purchase Requests" is the newer feature (the buying checklist after an order is confirmed).

The screens themselves are labelled correctly, but the overlap is a live source of confusion in discussion and in the underlying data names. Worth agreeing on one vocabulary.

**4. One order stage is declared but never actually reached.**
The order workflow lists a final stage called "Closed". Nothing in the application ever sets it — it exists only as a defensive placeholder. Any report or dashboard that counts orders by stage will always show zero there. Confirm whether this stage is still wanted.

**5. One notification type is declared but never sent.**
A notification type called "New assignment" exists and the inbox even has an icon ready for it, but nothing in the application ever creates one. A sixth type, "Generic", is likewise unused. These are dead options, not features.

**6. Two overlapping ways to search supplier data.**
The Supplier Directory can filter by product category and sub-category; the Product Catalogue can filter by product, category, sub-category and supplier. They answer slightly different questions ("which suppliers cover this category?" versus "who sells this exact product, and at what price?"), but a user who does not know that distinction will find them redundant. A third screen ("Supplier Research") was merged into the Product Catalogue earlier in the project.

**7. Sub-category filters do not follow the chosen category.**
On both the Supplier Directory and the Product Catalogue, the sub-category list shows every sub-category in the system rather than only those belonging to the selected category. This is a known, deliberately deferred limitation, but it reads as a bug to a first-time user.

**8. The "New Supplier" heading is not translated.**
Every other screen title switches between English and French with the language toggle. This one is hard-coded in English. Cosmetic, but visible.

**9. Deactivating a user does not take effect immediately.**
A deactivated person is refused at the next sign-in, but an already-open session keeps working until it naturally expires. This is documented in the project as a known limitation. If immediate lock-out is an operational requirement, it is not currently met.
