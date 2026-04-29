// POST /api/orders/[orderId]/commercial-document — generates a PDF
// (Bon d'Achat OR Pro-forma) and persists the matching DB row.
//
// DEFENSE: HT-only policy. Per HYDEL's reference proforma there is no
// IVA breakdown and no TTC line. taxRate stored as 0; totalTTC =
// totalHT. Generation is allowed while WORKING and CONFIRMED_BY_CLIENT
// (Sales may need to reprint after the deal closes); blocked when
// DISMISSED. OrderStatus is nudged forward as audit-only.
import { NextResponse } from "next/server";
import { z } from "zod";
import React from "react";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import {
  generateProformaNumber,
  generateProposalNumber,
} from "@/domain/services/DocumentNumberService";
import { CommercialDocumentPDF } from "@/components/pdf/CommercialDocumentPDF";
import { Prisma } from "@prisma/client";
import type { OrderStatus } from "@prisma/client";

// Force the Node.js runtime — @react-pdf/renderer needs the Node toolchain
// (Buffer, fs, etc.) so this route cannot run on the Edge runtime.
export const runtime = "nodejs";

// ──────────────────────────────────────────────────────────────────────────
// Validation
// ──────────────────────────────────────────────────────────────────────────

const LineSchema = z.object({
  designation: z.string().min(1),
  quantite: z.number().int().positive(),
  unitPrice: z.number().nonnegative().nullable(),
});

const BodySchema = z.object({
  documentType: z.enum(["proposal", "proforma"]),
  client: z.object({
    name: z.string().min(1),
    phone: z.string().nullable().optional(),
    email: z.string().nullable().optional(),
  }),
  company: z.object({
    name: z.string().min(1),
    address: z.string().min(1),
    phone: z.string().min(1),
    fax: z.string().min(1),
    mobile: z.string().min(1),
    email: z.string().min(1),
  }),
  lines: z.array(LineSchema).min(1),
  // Optional at the schema level: Bon d'Achat omits it; Pro-forma
  // requires it (enforced below in the per-type branch).
  validityDays: z.number().int().positive().optional(),
  notes: z.string().nullable().optional(),
});

// Idempotent status transitions: don't move a more-advanced order back.
// OrderStatus is no longer used as a generation gate (the only gate now
// is confirmationStatus), but we still push the status forward as an
// audit trail of the last document emitted.
const PROPOSAL_TERMINAL: OrderStatus[] = [
  "PROPOSAL_SENT",
  "PROFORMA_ISSUED",
  "CLOSED",
];
const PROFORMA_TERMINAL: OrderStatus[] = ["PROFORMA_ISSUED", "CLOSED"];

export async function POST(
  req: Request,
  ctx: { params: Promise<{ orderId: string }> }
) {
  const user = await requireRole(["SALES", "ADMIN"]);
  const { orderId } = await ctx.params;

  // ── 1. Parse + validate body ───────────────────────────────────────
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", issues: parsed.error.issues },
      { status: 400 }
    );
  }
  const input = parsed.data;

  // ── 2. Authorize against order ─────────────────────────────────────
  const order = await prisma.clientOrder.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      createdById: true,
      deletedAt: true,
      confirmationStatus: true,
      status: true,
    },
  });
  if (!order || order.deletedAt !== null) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }
  if (user.role === "SALES" && order.createdById !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // ── 3. Workflow gating ─────────────────────────────────────────────
  // Generation is allowed while WORKING (the active deal) and while
  // CONFIRMED_BY_CLIENT (Sales may need to reprint after the client
  // signs). DISMISSED orders are blocked. OrderStatus is intentionally
  // NOT consulted here — the confirmation lifecycle is the only gate.
  if (order.confirmationStatus === "DISMISSED") {
    return NextResponse.json(
      { error: "Cannot generate documents for a dismissed order" },
      { status: 400 }
    );
  }
  if (
    order.confirmationStatus !== "WORKING" &&
    order.confirmationStatus !== "CONFIRMED_BY_CLIENT"
  ) {
    return NextResponse.json(
      {
        error: `Cannot generate documents: order is ${order.confirmationStatus}`,
      },
      { status: 400 }
    );
  }

  // ── 4. Generate document number + dates ────────────────────────────
  // Bon d'Achat carries no expiry (purchase commitment); Pro-forma
  // requires validityDays in the payload.
  const documentNumber =
    input.documentType === "proposal"
      ? await generateProposalNumber()
      : await generateProformaNumber();
  const createdAt = new Date();
  let validUntil: Date | null = null;
  if (input.documentType === "proforma") {
    if (input.validityDays === undefined) {
      return NextResponse.json(
        { error: "validityDays required for proforma generation" },
        { status: 400 }
      );
    }
    validUntil = new Date(createdAt);
    validUntil.setDate(validUntil.getDate() + input.validityDays);
  }

  // ── 5. Render PDF ──────────────────────────────────────────────────
  let pdfBuffer: Buffer;
  try {
    // Cast: CommercialDocumentPDF returns a <Document>, but TS only sees
    // its own Props type on the wrapping element. The runtime element IS
    // a DocumentProps tree once invoked — react-pdf's narrow type bound
    // is what's misleading here.
    const element = React.createElement(CommercialDocumentPDF, {
      type: input.documentType,
      documentNumber,
      createdAt,
      validUntil,
      client: input.client,
      company: input.company,
      lines: input.lines,
      notes: input.notes ?? null,
    }) as unknown as React.ReactElement<DocumentProps>;
    pdfBuffer = await renderToBuffer(element);
  } catch (err) {
    console.error(
      `[POST /api/orders/${orderId}/commercial-document] PDF render failed:`,
      err
    );
    return NextResponse.json(
      { error: "Failed to render PDF" },
      { status: 500 }
    );
  }

  // ── 6. Persist + idempotent status transition ──────────────────────
  const totalHT = input.lines.reduce((acc, l) => {
    if (l.unitPrice === null) return acc;
    return acc + l.unitPrice * l.quantite;
  }, 0);

  try {
    await prisma.$transaction(async (tx) => {
      if (input.documentType === "proposal") {
        await tx.commercialProposal.upsert({
          where: { orderId },
          create: {
            orderId,
            generatedById: user.id,
            notes: input.notes ?? null,
            validUntil,
          },
          update: {
            generatedById: user.id,
            notes: input.notes ?? null,
            validUntil,
            createdAt: new Date(),
          },
        });

        // Note: idempotent forward-only status transition for audit.
        // Safe to update even when confirmationStatus is non-WORKING
        // because OrderStatus is informational once the order is in
        // history — we never move it backwards, and no write path
        // depends on this value past the WORKING phase.
        if (!PROPOSAL_TERMINAL.includes(order.status)) {
          await tx.clientOrder.update({
            where: { id: orderId },
            data: { status: "PROPOSAL_SENT" },
          });
        }
      } else {
        // HT-only policy: store taxRate=0, totalTTC=totalHT.
        const totalDecimal = new Prisma.Decimal(totalHT.toFixed(2));
        await tx.proformaInvoice.upsert({
          where: { orderId },
          create: {
            orderId,
            generatedById: user.id,
            invoiceNumber: documentNumber,
            taxRate: new Prisma.Decimal(0),
            totalHT: totalDecimal,
            totalTTC: totalDecimal,
          },
          update: {
            generatedById: user.id,
            invoiceNumber: documentNumber,
            taxRate: new Prisma.Decimal(0),
            totalHT: totalDecimal,
            totalTTC: totalDecimal,
            createdAt: new Date(),
          },
        });

        // Same idempotent forward-only transition as the proposal
        // branch — see comment above. OrderStatus is audit-only past
        // WORKING.
        if (!PROFORMA_TERMINAL.includes(order.status)) {
          await tx.clientOrder.update({
            where: { id: orderId },
            data: { status: "PROFORMA_ISSUED" },
          });
        }
      }
    });
  } catch (err) {
    console.error(
      `[POST /api/orders/${orderId}/commercial-document] Persist failed:`,
      err
    );
    return NextResponse.json(
      { error: "Failed to persist document" },
      { status: 500 }
    );
  }

  // ── 7. Return PDF as download ──────────────────────────────────────
  const safeName = documentNumber.replace(/\//g, "-");
  // renderToBuffer returns a Node Buffer; converting to Uint8Array gives
  // us a BodyInit shape Next.js's Response accepts directly.
  const body2 = new Uint8Array(pdfBuffer);
  return new Response(body2, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${safeName}.pdf"`,
      "Content-Length": String(body2.byteLength),
    },
  });
}
