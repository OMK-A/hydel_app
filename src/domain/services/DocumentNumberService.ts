/**
 * DocumentNumberService — generates document numbers for the two
 * commercial documents HYDEL emits.
 *
 *   Format: HYD-{prefix}-{seq6}/{MM}/{YYYY}
 *   Examples:
 *     HYD-BA-000001/04/2026   (Bon d'Achat)
 *     HYD-FP-000001/04/2026   (Facture Pro-forma)
 *
 * Counter is the count of existing rows + 1. Stable, monotonically
 * increasing, scoped per document type.
 *
 * STUDY-LATER: count+1 is racy under concurrent generation (two
 * concurrent calls could collide on the same number). Acceptable for
 * a thesis app where Sales generates one document at a time. A
 * future hardening would use a dedicated sequence table or Postgres
 * `nextval()`.
 */

import { prisma } from "@/lib/prisma";

const PROPOSAL_PREFIX = "BA";
const PROFORMA_PREFIX = "FP";

function pad6(n: number): string {
  return String(n).padStart(6, "0");
}

function monthYear(d: Date): { mm: string; yyyy: string } {
  return {
    mm: String(d.getMonth() + 1).padStart(2, "0"),
    yyyy: String(d.getFullYear()),
  };
}

function format(prefix: string, seq: number, when: Date): string {
  const { mm, yyyy } = monthYear(when);
  return `HYD-${prefix}-${pad6(seq)}/${mm}/${yyyy}`;
}

export async function generateProposalNumber(): Promise<string> {
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const count = await prisma.commercialProposal.count({
    where: { createdAt: { gte: startOfMonth } },
  });
  return format(PROPOSAL_PREFIX, count + 1, now);
}

export async function generateProformaNumber(): Promise<string> {
  const now = new Date();
  const { mm, yyyy } = monthYear(now);
  const suffix = `/${mm}/${yyyy}`;
  const rows = await prisma.proformaInvoice.findMany({
    where: { invoiceNumber: { endsWith: suffix } },
    select: { invoiceNumber: true },
  });
  const maxSeq = rows.reduce((max, r) => {
    const seq = parseInt(r.invoiceNumber.slice(7, 13), 10);
    return seq > max ? seq : max;
  }, 0);
  return format(PROFORMA_PREFIX, maxSeq + 1, now);
}
