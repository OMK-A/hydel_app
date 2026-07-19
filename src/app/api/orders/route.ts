// POST /api/orders — Sales creates a new ClientOrder.
// Thin Controller: validates input, then delegates the business work
// to two domain services (StockSync, then StockCheck).
//
// DEFENSE: bulkhead pattern. Both sync and check are wrapped so that a
// failure (CSV missing, classification error) NEVER fails the order
// create — the order is returned and the user retries the check
// manually. Order creation must succeed independently of Djawahir's
// health.
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { StockSyncService } from "@/domain/services/StockSyncService";
import { StockCheckService } from "@/domain/services/StockCheckService";
import { isValidAlgerianPhone } from "@/lib/phone";

// Existing zod schema — keep yours; only showing for context
const CreateOrderSchema = z.object({
  clientName: z.string().min(1).max(200),
  clientEmail: z.string().email().optional(),
  clientPhone: z.string().min(1).refine(isValidAlgerianPhone, {
    message: "Enter a valid Algerian phone number",
  }),
  items: z
    .array(
      z.object({
        productCode: z.string().min(1),
        productName: z.string().min(1),
        quantityRequested: z.number().int().positive(),
      })
    )
    .min(1),
});

export async function POST(req: Request) {
  // ── 1. Authorization ───────────────────────────────────────────────
  const user = await requireRole(["SALES", "ADMIN"]);

  // ── 2. Parse + validate input ──────────────────────────────────────
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = CreateOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { clientName, clientEmail, clientPhone, items } = parsed.data;

  try {
    // ── 3. Create the order + items in one transaction ──────────────
    const newOrder = await prisma.clientOrder.create({
      data: {
        clientName,
        clientEmail,
        clientPhone,
        createdById: user.id,
        items: {
          create: items.map((i) => ({
            productCode: i.productCode,
            productName: i.productName,
            quantityRequested: i.quantityRequested,
          })),
        },
      },
    });

    // ── 4. Sync from Djawahir (bulkhead — failure is non-fatal) ─────
    // We deliberately catch and log instead of letting the error
    // propagate. Order creation must NEVER fail because of a
    // downstream sync issue — the user has already typed everything
    // in and submitted; they get their order back regardless.
    try {
      await StockSyncService.syncFromDjawahir();
    } catch (syncErr) {
      console.error(
        `[POST /api/orders] Djawahir sync failed for order ${newOrder.id}; ` +
          `proceeding with last known StockSnapshot.`,
        syncErr
      );
    }

    // ── 5. Run the stock check ──────────────────────────────────────
    // This always runs, even if sync failed. Worst case: snapshot is
    // empty, every item classifies as MISSING, and the order routes
    // to Purchasing — exactly the workflow they exist to handle.
    try {
      await StockCheckService.checkOrder(newOrder.id, user.id);
    } catch (checkErr) {
      // Even check failure shouldn't block the response — the order
      // was created. Log loudly; this is a real bug to investigate.
      console.error(
        `[POST /api/orders] Stock check failed for order ${newOrder.id}.`,
        checkErr
      );
    }

    return NextResponse.json({ id: newOrder.id }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/orders] Unexpected error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}