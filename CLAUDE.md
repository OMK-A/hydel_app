# HYDEL Hydraulique — Thesis Project Context for Claude Code

## Project
Integrated web application for HYDEL Hydraulique that coordinates Sales and Purchasing departments. Thesis project for a CS bachelor's degree. The student will defend architectural decisions to a jury — code must be clean, understandable, and defensible.

## Locked Stack — NO deviations without explicit approval
- **Framework:** Next.js 15.x (NOT 16 — 16 has breaking changes: middleware→proxy rename, async params, and NextAuth v4 peer-dep conflict)
- **Database:** PostgreSQL (Docker: `postgresql://hydel:hydel_dev@localhost:5432/hydel`)
- **ORM:** Prisma 6.x (NOT 7.x — 7 has breaking config changes). Package: `prisma@^6` and `@prisma/client@^6`
- **Auth:** NextAuth.js v4 (package `next-auth`, NOT `next-auth@beta`) with Credentials provider (JWT sessions)
- **Styling:** Tailwind CSS + shadcn/ui components only
- **CSV parsing:** papaparse
- **PDF generation:** @react-pdf/renderer
- **Validation:** zod
- **Password hashing:** bcryptjs

**Do NOT suggest or install:** Drizzle, tRPC, Zustand, Redux, Clerk, Auth.js v5 beta, Supabase auth, Tanstack Query, Mongoose, Express, Framer Motion, or any alternative stack. If you think one is needed, STOP and ask.

## Architecture Rules (non-negotiable — these map to thesis defense)
- **Layered architecture** per Larman's *Applying UML and Patterns*:
  - UI layer: React components in `src/app/` and `src/components/`
  - Domain layer: business logic in `src/domain/services/` (NOT in API routes)
  - Technical Services layer: `src/lib/` (prisma client, auth helpers, csv parser, rbac)
- **API Route Handlers are thin Controllers** (GRASP Controller pattern). They parse input, call a domain service, return the response. No business logic inside them.
- **Domain services are pure, testable TypeScript classes/functions.** They depend on `prisma` but never on Next.js request/response objects.
- **RBAC enforced in two places:** `src/middleware.ts` for route protection, `requireRole()` helper inside Server Components and Route Handlers.

## Folder Structure (create exactly this)
```
src/
├── app/
│   ├── (auth)/login/page.tsx
│   ├── (dashboard)/
│   │   ├── layout.tsx
│   │   ├── orders/
│   │   ├── purchase-requests/
│   │   ├── suppliers/
│   │   ├── notifications/
│   │   └── admin/users/
│   └── api/
├── domain/
│   └── services/
├── lib/
│   ├── prisma.ts
│   ├── auth.ts
│   └── rbac.ts
├── components/
│   ├── ui/           # shadcn
│   ├── orders/
│   ├── suppliers/
│   └── shared/
└── middleware.ts
```

## Roles (3, exact enum names)
```
SALES | PURCHASING_TEAM | ADMIN
```

- **SALES:** create/edit/delete their own client orders, run stock check, fill proposals/proformas, generate PDFs
- **PURCHASING_TEAM:** view missing-items requests, CRUD on suppliers and supplier products, set supplier scoring inputs (paymentFlexibility, availability, customerService), run ranking, confirm prices, notify Sales
- **ADMIN:** everything + user management (create, edit, deactivate users)

**No self-registration exists.** Admin creates all user accounts.

## 4 Supplier Ranking Criteria (locked — this overrides the French cahier)
Weighted sum of FOUR criteria, all on a 0-5 scale, in strict priority order w₁ > w₂ > w₃ > w₄:
1. Payment flexibility (Supplier.paymentFlexibilityScore, Float 0-5, default 2.5, Purchasing-edited) — weight w₁=0.40
2. Product availability (Supplier.availabilityScore, Float 0-5, default 2.5, Purchasing-edited) — weight w₂=0.30
3. Price (SupplierProduct.unitPrice, Decimal DA, min-max normalized across competing offers and scaled to 0-5 at ranking time) — weight w₃=0.20
4. Customer service (Supplier.customerServiceScore, Float 0-5, default 2.5, Purchasing-edited) — weight w₄=0.10

Weights sum to 1.0 and respect strict priority ordering. Configurable later, hardcoded in the service for now.
## Order Creation Flow (UPDATED)
POST /api/orders coordinates the full insert + stock check workflow:
  1. Validate input
  2. Create ClientOrder + OrderItems (Prisma transaction)
  3. StockSyncService.syncFromDjawahir() — try/catch; log failure, continue
  4. StockCheckService.checkOrder(orderId) — classifies items,
     creates PurchaseRequest if MISSING/PARTIAL exists,
     calls NotificationService.notifyRole('PURCHASING_TEAM')
  5. Return { id }

Order detail page's "Re-check stock" button calls the same
StockSyncService + StockCheckService — for refreshing status when
Djawahir updates after the order was placed.

Sync failure must NEVER fail order creation (graceful degradation).
## Files Claude Code MUST NOT MODIFY (the student writes these by hand)
- `src/domain/services/SupplierRankingService.ts`
- `src/domain/services/StockCheckService.ts`
- `src/middleware.ts`
- `src/lib/rbac.ts`

If a task requires touching these, STOP and tell the student to write it manually.

## Migration command policy
The interactive `prisma migrate dev` command does NOT work in non-interactive AI-agent sessions when migrations require user prompts (e.g. enum value removal). When an AI agent needs to migrate:
1. Generate SQL via `prisma migrate diff --from-url <DATABASE_URL> --to-schema-datamodel prisma/schema.prisma --script` and write it as `prisma/migrations/<timestamp>_<name>/migration.sql`
2. Apply with `prisma migrate deploy`
3. Verify with `prisma migrate status`
Alternatively, ask the user to run `prisma migrate dev --name <name>` themselves in their own terminal.

## Style
- TypeScript strict mode, no `any`
- All identifiers in English
- Concise inline comments on non-obvious decisions (not line-by-line)
- Files should be short and focused; prefer splitting over mega-files

## After every change
Run `npm run build` and fix type errors before declaring done. Commit with a clear message.