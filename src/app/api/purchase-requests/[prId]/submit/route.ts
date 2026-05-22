// POST /api/purchase-requests/[prId]/submit — Purchasing finalizes
// their investigation. Single transaction freezes per-item and
// per-supplier fields, transitions PR to RESOLVED, advances order to
// PURCHASING_CONFIRMED, then fires a STOCK_CONFIRMED notification to
// the original Sales user.
//
// DEFENSE: foundStatus is auto-derived from supplier quantities rather
// than accepted from the client. Zero suppliers → NOT_FOUND; total
// confirmed qty >= quantityNeeded → FOUND; otherwise PARTIAL. This
// guarantees the status always reflects sourcing reality.
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { NotificationService } from "@/domain/services/NotificationService";

const SupplierSchema = z.object({
  supplierId: z.string().min(1),
  confirmedPrice: z.number().positive(),
  confirmedQuantity: z.number().int().positive(),
  confirmedPriceValidUntil: z.coerce.date().nullable().optional(),
  supplierNote: z.string().nullable(),
});

const ItemSchema = z.object({
  purchaseRequestItemId: z.string().min(1),
  purchasingNote: z.string().nullable(),
  suppliers: z.array(SupplierSchema),
});

const SubmitInvestigationSchema = z.object({
  purchasingOrderNote: z.string().nullable(),
  items: z.array(ItemSchema).min(1),
});

type Ctx = { params: Promise<{ prId: string }> };

export async function POST(req: Request, ctx: Ctx) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const { prId } = await ctx.params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = SubmitInvestigationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const pr = await prisma.purchaseRequest.findUnique({
    where: { id: prId },
    include: {
      order: {
        select: {
          id: true,
          confirmationStatus: true,
          createdById: true,
          clientName: true,
        },
      },
      items: { select: { id: true } },
    },
  });
  if (!pr) {
    return NextResponse.json(
      { error: "Purchase request not found" },
      { status: 404 }
    );
  }
  if (pr.status !== "PENDING" && pr.status !== "IN_PROGRESS") {
    return NextResponse.json(
      { error: `PR is already closed (status: ${pr.status})` },
      { status: 400 }
    );
  }
  if (pr.order.confirmationStatus !== "WORKING") {
    return NextResponse.json(
      { error: "Cannot submit investigation for a closed order" },
      { status: 400 }
    );
  }

  // Defense-in-depth: every item id in the payload must belong to this PR.
  const knownItemIds = new Set(pr.items.map((i) => i.id));
  for (const it of parsed.data.items) {
    if (!knownItemIds.has(it.purchaseRequestItemId)) {
      return NextResponse.json(
        { error: `Item ${it.purchaseRequestItemId} does not belong to PR ${prId}` },
        { status: 400 }
      );
    }
  }
  if (parsed.data.items.length !== pr.items.length) {
    return NextResponse.json(
      {
        error: `Payload covers ${parsed.data.items.length} item(s); PR has ${pr.items.length}.`,
      },
      { status: 400 }
    );
  }

  const now = new Date();

  try {
    await prisma.$transaction(async (tx) => {
      // 1. Per-item: auto-derive foundStatus from supplier quantities, freeze
      //    purchasingNote, then wipe and re-create supplier rows.
      for (const draft of parsed.data.items) {
        // Fetch quantityNeeded so we can compute foundStatus server-side.
        const prItem = await tx.purchaseRequestItem.findUniqueOrThrow({
          where: { id: draft.purchaseRequestItemId },
          select: { quantityNeeded: true },
        });

        let foundStatus: "FOUND" | "NOT_FOUND" | "PARTIAL";
        if (draft.suppliers.length === 0) {
          foundStatus = "NOT_FOUND";
        } else {
          const totalConfirmed = draft.suppliers.reduce(
            (sum, s) => sum + s.confirmedQuantity,
            0
          );
          foundStatus =
            totalConfirmed >= prItem.quantityNeeded ? "FOUND" : "PARTIAL";
        }

        await tx.purchaseRequestItem.update({
          where: { id: draft.purchaseRequestItemId },
          data: {
            foundStatus,
            purchasingNote: draft.purchasingNote,
          },
        });
        await tx.purchaseRequestItemSupplier.deleteMany({
          where: { purchaseRequestItemId: draft.purchaseRequestItemId },
        });
        if (draft.suppliers.length > 0) {
          await tx.purchaseRequestItemSupplier.createMany({
            data: draft.suppliers.map((s) => ({
              purchaseRequestItemId: draft.purchaseRequestItemId,
              supplierId: s.supplierId,
              // Decimal accepts a string; toFixed(2) keeps precision
              // consistent with SupplierProduct / StockSnapshot prices.
              confirmedPrice: s.confirmedPrice.toFixed(2),
              confirmedQuantity: s.confirmedQuantity,
              confirmedPriceValidUntil: s.confirmedPriceValidUntil ?? null,
              supplierNote: s.supplierNote,
            })),
          });
        }
      }

      // 2. Close the PR with RESOLVED + freeze the per-PR note.
      await tx.purchaseRequest.update({
        where: { id: prId },
        data: {
          status: "RESOLVED",
          purchasingOrderNote: parsed.data.purchasingOrderNote,
          investigationDoneAt: now,
        },
      });

      // 3. Advance the order's workflow status.
      await tx.clientOrder.update({
        where: { id: pr.order.id },
        data: { status: "PURCHASING_CONFIRMED" },
      });
    });
  } catch (err) {
    console.error(
      `[POST /api/purchase-requests/${prId}/submit] Transaction failed:`,
      err
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }

  // Notify Sales OUTSIDE the transaction — notification failure must not
  // roll back the submitted investigation.
  try {
    await NotificationService.notifyUser(pr.order.createdById, {
      type: "STOCK_CONFIRMED",
      message: `Purchasing finished investigating order ${pr.order.id.slice(0, 8)} (${pr.order.clientName}).`,
      linkUrl: `/dashboard/orders/${pr.order.id}`,
    });
  } catch (err) {
    console.error(
      `[POST /api/purchase-requests/${prId}/submit] Notification failed after PR closed.`,
      err
    );
  }

  return NextResponse.json({ ok: true, prId }, { status: 200 });
}
