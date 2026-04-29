/**
 * Imports HYDEL's supplier directory from
 *   data/seed/annuaire_fournisseurs_v2.xlsx
 * into the V2 schema (Step 1) using the V2 endpoints' shape.
 *
 * Idempotent by supplier name: re-running the script is safe and only
 * inserts suppliers whose name doesn't already exist. The 5 D1-seeded
 * suppliers stay untouched.
 *
 * Usage:
 *   npx tsx scripts/import-supplier-directory.ts
 *
 * Sheet layout (verified against the actual file — diverges from the
 * task's pseudocode in two places):
 *
 *   "Fournisseurs"   header at row index 4, data rows 5..22
 *     0:N°  1:Société  2:Wilaya  3:Type  4:Nb sub  5:Catégories couvertes
 *     6:Marques  7:Date d'appel  8:Date de mission
 *     9:Dernier commentaire  (statuts encoded as a "[Statut1, Statut2]" prefix)
 *     10:Adresse  11:Déjà travaillé avec ?  12:w1  13:w2  14:w4
 *
 *   "Coordonnées"   header at row index 2, data rows 3..20
 *     0:N°  1:Société  2:Responsable  3:Téléphones mobiles
 *     4:Tél fixe  5:Fax  6:Email  7:Site web
 *     8:Réseaux (Facebook / Ouedkniss)
 *
 *   "Couverture détaillée"   header at row index 3, data rows 4..151
 *     0:N°  1:Société  2:Catégorie  3:Sous-catégorie
 *     4:Produit  5:Code produit  6:Prix unitaire (DZD)
 */

import path from "node:path";
import * as XLSX from "xlsx";
import type {
  Prisma,
  SupplierStatut,
  SupplierTypeKind,
} from "@prisma/client";
import { prisma } from "../src/lib/prisma";

type Row = unknown[];

const FILE_PATH = path.resolve(
  process.cwd(),
  "data/seed/annuaire_fournisseurs_v2.xlsx"
);

// ──────────────────────────────────────────────────────────────────────────
// Cell coercions
// ──────────────────────────────────────────────────────────────────────────

function asString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const t = value.trim();
    return t.length === 0 ? null : t;
  }
  if (typeof value === "number") return String(value);
  return null;
}

function asNumber(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function parseExcelDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return value;
  if (typeof value === "number") {
    // Excel serial: days since 1899-12-30, fractional = time of day.
    const ms = (value - 25569) * 86400 * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === "string") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

// ──────────────────────────────────────────────────────────────────────────
// Multi-value parsers
// ──────────────────────────────────────────────────────────────────────────

const TYPE_LOOKUP: Record<string, SupplierTypeKind> = {
  Importateur: "IMPORTATEUR",
  Fabricant: "FABRICANT",
  Distributeur: "DISTRIBUTEUR",
  Revendeur: "REVENDEUR",
};

function parseTypes(raw: string | null): SupplierTypeKind[] {
  if (!raw) return [];
  const out: SupplierTypeKind[] = [];
  for (const part of raw.split(",").map((s) => s.trim()).filter(Boolean)) {
    const mapped = TYPE_LOOKUP[part];
    if (mapped && !out.includes(mapped)) out.push(mapped);
  }
  return out;
}

const STATUT_LOOKUP: Record<string, SupplierStatut> = {
  Intéressant: "INTERESSANT",
  Interessant: "INTERESSANT",
  "À rappeler": "A_RAPPELER",
  "A rappeler": "A_RAPPELER",
  "À visiter": "A_VISITER",
  "A visiter": "A_VISITER",
  "Déjà avancé": "DEJA_AVANCE",
  "Deja avance": "DEJA_AVANCE",
};

/**
 * Pulls the leading "[Statut1, Statut2]" prefix from the comment text,
 * if any. Returns the parsed statuts plus the comment with the prefix
 * stripped.
 */
function extractStatutsFromComment(rawComment: string | null): {
  statuts: SupplierStatut[];
  comment: string | null;
} {
  if (!rawComment) return { statuts: [], comment: null };
  // ES2017 target — no `s` (dotAll) flag; use [\s\S] for newline match.
  const m = rawComment.match(/^\s*\[([^\]]+)\]\s*([\s\S]*)$/);
  if (!m) return { statuts: [], comment: rawComment };
  const inside = m[1];
  const rest = m[2].trim();
  const statuts: SupplierStatut[] = [];
  for (const part of inside.split(",").map((s) => s.trim()).filter(Boolean)) {
    const mapped = STATUT_LOOKUP[part];
    if (mapped && !statuts.includes(mapped)) statuts.push(mapped);
  }
  return { statuts, comment: rest.length === 0 ? null : rest };
}

function parsePhones(
  rawMobiles: string | null,
  telFixe: string | null
): { label: string; number: string }[] {
  const out: { label: string; number: string }[] = [];
  if (rawMobiles) {
    const lines = rawMobiles
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    lines.forEach((line, idx) => {
      out.push({ label: `Mob-${idx + 1}`, number: line });
    });
  }
  if (telFixe) {
    out.push({ label: "Tél fixe", number: telFixe.trim() });
  }
  return out;
}

function parseBrandCoverage(
  raw: string | null
): { family: string; brandNames: string }[] {
  if (!raw) return [];
  const out: { family: string; brandNames: string }[] = [];
  const seen = new Set<string>();
  const lines = raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const line of lines) {
    const i = line.indexOf(":");
    if (i === -1) continue;
    const family = line.slice(0, i).trim();
    const brandNames = line.slice(i + 1).trim();
    if (!family || !brandNames) continue;
    if (seen.has(family)) continue;
    seen.add(family);
    out.push({ family, brandNames });
  }
  return out;
}

/**
 * The "Réseaux" cell contains zero, one, or both of: a Facebook URL
 * (anything matching "fb." or "facebook") and an Ouedkniss URL. Values
 * may be separated by comma, newline, or slash.
 */
function parseSocials(raw: string | null): {
  facebook: string | null;
  ouedkniss: string | null;
} {
  if (!raw) return { facebook: null, ouedkniss: null };
  const parts = raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  let facebook: string | null = null;
  let ouedkniss: string | null = null;
  for (const p of parts) {
    const lower = p.toLowerCase();
    if (lower.includes("ouedkniss") && !ouedkniss) {
      ouedkniss = p;
    } else if (
      (lower.includes("fb.") || lower.includes("facebook")) &&
      !facebook
    ) {
      facebook = p;
    }
  }
  return { facebook, ouedkniss };
}

function uniqueCategoryCoverage(
  coverageRows: Row[]
): { category: string; subCategory: string }[] {
  const seen = new Set<string>();
  const out: { category: string; subCategory: string }[] = [];
  for (const row of coverageRows) {
    const cat = asString(row[2]);
    const sub = asString(row[3]);
    if (!cat || !sub) continue;
    const key = `${cat}::${sub}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ category: cat, subCategory: sub });
  }
  return out;
}

// ──────────────────────────────────────────────────────────────────────────
// Main
// ──────────────────────────────────────────────────────────────────────────

async function firstAdminId(tx: Prisma.TransactionClient): Promise<string> {
  const admin = await tx.user.findFirst({
    where: { role: "ADMIN", isActive: true },
    orderBy: { createdAt: "asc" },
  });
  if (admin) return admin.id;
  const anyUser = await tx.user.findFirst({ orderBy: { createdAt: "asc" } });
  if (!anyUser)
    throw new Error("No users in the DB to assign as createdById");
  return anyUser.id;
}

async function main() {
  const wb = XLSX.readFile(FILE_PATH);

  const sheetSuppliers = wb.Sheets["Fournisseurs"];
  const sheetContacts = wb.Sheets["Coordonnées"];
  const sheetCoverage = wb.Sheets["Couverture détaillée"];
  if (!sheetSuppliers || !sheetContacts || !sheetCoverage) {
    throw new Error(
      `Missing one of the expected sheets. Got: ${wb.SheetNames.join(", ")}`
    );
  }

  const supplierRows = XLSX.utils.sheet_to_json<Row>(sheetSuppliers, {
    header: 1,
    defval: null,
    raw: true,
  });
  const contactRows = XLSX.utils.sheet_to_json<Row>(sheetContacts, {
    header: 1,
    defval: null,
    raw: true,
  });
  const coverageRows = XLSX.utils.sheet_to_json<Row>(sheetCoverage, {
    header: 1,
    defval: null,
    raw: true,
  });

  // Hardcoded data start rows per the verified layout.
  const supplierData = supplierRows.slice(5);
  const contactData = contactRows.slice(3);
  const coverageData = coverageRows.slice(4);

  const contactByName = new Map<string, Row>();
  for (const r of contactData) {
    const name = asString(r[1]);
    if (name) contactByName.set(name, r);
  }

  let imported = 0;
  let skipped = 0;
  const warnings: string[] = [];

  for (const row of supplierData) {
    const name = asString(row[1]);
    if (!name) continue;

    const existing = await prisma.supplier.findFirst({ where: { name } });
    if (existing) {
      console.log(`SKIP ${name} (already exists)`);
      skipped += 1;
      continue;
    }

    const wilaya = asString(row[2]);
    const types = parseTypes(asString(row[3]));
    const categoriesRaw = asString(row[5]); // not stored directly — coverage comes from sheet 3
    const brandRaw = asString(row[6]);
    const dateAppel = parseExcelDate(row[7]);
    const dateMission = parseExcelDate(row[8]);
    const rawComment = asString(row[9]);
    const { statuts, comment } = extractStatutsFromComment(rawComment);
    const address = asString(row[10]);
    const workedWithBefore = asString(row[11]) === "Yes";
    const w1 = asNumber(row[12], 2.5);
    const w2 = asNumber(row[13], 2.5);
    const w4 = asNumber(row[14], 2.5);

    void categoriesRaw; // intentionally unused: detailed coverage uses sheet 3

    const contact = contactByName.get(name);
    const responsable = contact ? asString(contact[2]) : null;
    const phonesRaw = contact ? asString(contact[3]) : null;
    const telFixe = contact ? asString(contact[4]) : null;
    const fax = contact ? asString(contact[5]) : null;
    const contactEmail = contact ? asString(contact[6]) : null;
    const website = contact ? asString(contact[7]) : null;
    const reseauxRaw = contact ? asString(contact[8]) : null;
    const { facebook, ouedkniss } = parseSocials(reseauxRaw);

    const phones = parsePhones(phonesRaw, telFixe);
    const brandCoverage = parseBrandCoverage(brandRaw);

    // Per-supplier coverage rows from sheet 3, matched by name.
    const supplierCoverage = coverageData.filter(
      (r) => asString(r[1]) === name
    );
    const categoryCoverage = uniqueCategoryCoverage(supplierCoverage);

    const productsAll: {
      productCode: string;
      productName: string;
      unitPrice: number;
      deliveryTimeDays: number;
    }[] = [];
    for (const r of supplierCoverage) {
      const productCode = asString(r[5]);
      const productName = asString(r[4]);
      const priceCell = r[6];
      if (!productCode) continue;
      if (!productName) continue;
      const price = asNumber(priceCell, NaN);
      if (!Number.isFinite(price)) {
        warnings.push(
          `${name}: skipping product ${productCode} (non-numeric price ${String(priceCell)})`
        );
        continue;
      }
      productsAll.push({
        productCode,
        productName,
        unitPrice: price,
        deliveryTimeDays: 7,
      });
    }
    // De-dupe by productCode within this supplier.
    const productSeen = new Set<string>();
    const products = productsAll.filter((p) => {
      if (productSeen.has(p.productCode)) return false;
      productSeen.add(p.productCode);
      return true;
    });

    // Single transaction: supplier + every relation. If any insert fails,
    // the whole supplier rolls back so we never leave a half-imported row.
    await prisma.$transaction(async (tx) => {
      const createdById = await firstAdminId(tx);
      const supplier = await tx.supplier.create({
        data: {
          name,
          contactEmail,
          contactPhone: telFixe,
          paymentFlexibilityScore: w1,
          availabilityScore: w2,
          customerServiceScore: w4,
          wilaya,
          address,
          responsable,
          website,
          facebook,
          ouedkniss,
          fax,
          dateAppel,
          dateMission,
          lastComment: comment,
          commentHistory: null,
          workedWithBefore,
          createdById,
        },
        select: { id: true },
      });

      if (phones.length > 0) {
        await tx.supplierPhone.createMany({
          data: phones.map((p) => ({
            supplierId: supplier.id,
            label: p.label,
            number: p.number,
          })),
        });
      }
      if (types.length > 0) {
        await tx.supplierTypeAssignment.createMany({
          data: types.map((t) => ({ supplierId: supplier.id, type: t })),
        });
      }
      if (statuts.length > 0) {
        await tx.supplierStatutAssignment.createMany({
          data: statuts.map((s) => ({ supplierId: supplier.id, statut: s })),
        });
      }
      if (brandCoverage.length > 0) {
        await tx.supplierBrandCoverage.createMany({
          data: brandCoverage.map((b) => ({
            supplierId: supplier.id,
            family: b.family,
            brandNames: b.brandNames,
          })),
        });
      }
      if (categoryCoverage.length > 0) {
        await tx.supplierCategoryCoverage.createMany({
          data: categoryCoverage.map((c) => ({
            supplierId: supplier.id,
            category: c.category,
            subCategory: c.subCategory,
          })),
        });
      }
      if (products.length > 0) {
        await tx.supplierProduct.createMany({
          data: products.map((p) => ({
            supplierId: supplier.id,
            productCode: p.productCode,
            productName: p.productName,
            unitPrice: p.unitPrice,
            deliveryTimeDays: p.deliveryTimeDays,
          })),
        });
      }
    });

    console.log(
      `+ ${name}: ${phones.length} phones, ${types.length} types, ${statuts.length} statuts, ${brandCoverage.length} brand groups, ${categoryCoverage.length} categories, ${products.length} products`
    );
    imported += 1;
  }

  console.log("─".repeat(60));
  console.log(`Imported: ${imported}, Skipped: ${skipped}`);
  if (warnings.length > 0) {
    console.log("Warnings:");
    for (const w of warnings) console.log("  -", w);
  }
  console.log("Import complete.");
}

main()
  .catch((err) => {
    console.error("Importer failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
