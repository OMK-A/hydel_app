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
 * Known v1 limitation: the count + 1 approach is racy under concurrent
 * generation (two requests counting the same baseline could collide on
 * the same number). Fine for a thesis app where Sales generates one
 * document at a time. A future hardening would replace this with a
 * dedicated sequence table or a Postgres `nextval`.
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
  const count = await prisma.commercialProposal.count();
  return format(PROPOSAL_PREFIX, count + 1, new Date());
}

export async function generateProformaNumber(): Promise<string> {
  const count = await prisma.proformaInvoice.count();
  return format(PROFORMA_PREFIX, count + 1, new Date());
}
