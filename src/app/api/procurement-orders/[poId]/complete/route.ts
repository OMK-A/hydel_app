// POST /api/procurement-orders/[poId]/complete — Purchasing marks a PO done.
// Irreversible: once isCompleted=true, the endpoint rejects further calls (409).
// Silent: no notification fires — user's explicit choice.
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

interface RouteContext {
  params: Promise<{ poId: string }>;
}

export async function POST(_req: Request, { params }: RouteContext) {
  const user = await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const { poId } = await params;

  const po = await prisma.procurementOrder.findUnique({
    where: { id: poId },
    select: { id: true, isCompleted: true },
  });

  if (!po) {
    return NextResponse.json(
      { error: "Procurement order not found" },
      { status: 404 }
    );
  }

  if (po.isCompleted) {
    // 409 guards against double-submit races — the frontend won't normally
    // reach this path because the button disappears after completion, but
    // the API stays honest about idempotency.
    return NextResponse.json(
      { error: "This purchase request is already completed" },
      { status: 409 }
    );
  }

  const updated = await prisma.procurementOrder.update({
    where: { id: poId },
    data: {
      isCompleted: true,
      completedAt: new Date(),
      completedById: user.id,
    },
    select: { id: true, completedAt: true },
  });

  return NextResponse.json({ ok: true, completedAt: updated.completedAt });
}
