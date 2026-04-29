/**
 * CommercialDocumentPDF — shared template for the Bon d'Achat (the
 * client-signed purchase voucher) and the Facture Pro-forma. Both
 * documents share the same layout per HYDEL's reference proforma
 * (HT-only, DZD, 4 columns); only the title and the trailing signature
 * block differ. The "proposal" discriminant is kept as the internal
 * name to avoid renaming through the codebase.
 *
 * DEFENSE: HT-only is a deliberate spec choice matching HYDEL's
 * actual reference proforma. Algerian B2B practice in this segment
 * commonly omits the IVA breakdown on a Pro-forma; the actual
 * tax-bearing invoice ("facture définitive") is issued separately.
 *
 * This file is server-only. Do not add "use client".
 */

import {
  Document,
  Page,
  Text,
  View,
  StyleSheet,
} from "@react-pdf/renderer";
import { formatDZDNumber } from "@/lib/format";
import type { HydelCompany } from "@/lib/hydel-company";

export type CommercialDocumentLine = {
  designation: string;
  quantite: number;
  unitPrice: number | null;
};

type Props = {
  type: "proposal" | "proforma";
  documentNumber: string;
  createdAt: Date;
  /**
   * Expiration date. Null for Bon d'Achat (it's a purchase commitment,
   * not a time-bound offer) and required-non-null in practice for the
   * Pro-forma. The PDF only renders the "Expire le" line when this is
   * non-null.
   */
  validUntil: Date | null;
  client: { name: string; phone?: string | null; email?: string | null };
  company: HydelCompany;
  lines: CommercialDocumentLine[];
  notes?: string | null;
};

const COLOR = {
  text: "#1f2937",
  muted: "#6b7280",
  brand: "#1f4e79",
  border: "#d1d5db",
  zebra: "#f8fafc",
  headerBg: "#e5e7eb",
};

const styles = StyleSheet.create({
  page: {
    padding: 32,
    fontFamily: "Helvetica",
    fontSize: 10,
    color: COLOR.text,
  },

  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  headerLeft: { width: "60%" },
  headerRight: { width: "40%", alignItems: "flex-end" },
  title: {
    fontSize: 24,
    fontFamily: "Helvetica-Bold",
    color: COLOR.text,
    marginBottom: 8,
  },
  metaLine: { fontSize: 10, color: COLOR.muted, marginTop: 1 },

  logo: {
    fontSize: 28,
    fontFamily: "Helvetica-Bold",
    color: COLOR.brand,
    letterSpacing: 4,
    marginBottom: 6,
  },
  contactLine: {
    fontSize: 9,
    color: COLOR.muted,
    textAlign: "right",
    marginTop: 1,
  },

  spacer: { height: 24 },

  identityRow: { flexDirection: "row", justifyContent: "space-between" },
  identityCol: { width: "48%" },
  identityHeader: {
    fontSize: 10,
    fontFamily: "Helvetica-Bold",
    marginBottom: 4,
  },
  clientName: { fontSize: 12, marginBottom: 2 },
  clientLine: { fontSize: 10, color: COLOR.muted, marginTop: 1 },

  table: {
    borderWidth: 1,
    borderColor: COLOR.border,
    borderRadius: 2,
  },
  tHeader: {
    flexDirection: "row",
    backgroundColor: COLOR.headerBg,
    borderBottomWidth: 1,
    borderBottomColor: COLOR.border,
  },
  tRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: COLOR.border,
  },
  tRowZebra: {
    flexDirection: "row",
    backgroundColor: COLOR.zebra,
    borderBottomWidth: 1,
    borderBottomColor: COLOR.border,
  },
  tCellHeader: {
    padding: 6,
    fontSize: 10,
    fontFamily: "Helvetica-Bold",
  },
  tCell: {
    padding: 6,
    fontSize: 10,
  },
  colDesignation: { width: "45%" },
  colQuantite: { width: "15%", textAlign: "right" },
  colUnitPrice: { width: "20%", textAlign: "right" },
  colTotal: { width: "20%", textAlign: "right" },

  totalRow: {
    flexDirection: "row",
    backgroundColor: COLOR.headerBg,
  },
  totalLabel: {
    width: "60%",
    padding: 6,
    fontSize: 10,
    fontFamily: "Helvetica-Bold",
    textAlign: "right",
  },
  totalValue: {
    width: "20%",
    padding: 6,
    fontSize: 10,
    fontFamily: "Helvetica-Bold",
    textAlign: "right",
  },

  footnote: {
    marginTop: 8,
    fontSize: 9,
    fontStyle: "italic",
    color: COLOR.muted,
  },

  notesHeader: {
    marginTop: 18,
    fontSize: 10,
    fontFamily: "Helvetica-Bold",
    marginBottom: 4,
  },
  notesBody: { fontSize: 10, color: COLOR.text, lineHeight: 1.4 },

  signatureBox: {
    marginTop: 32,
    width: "100%",
    padding: 8,
    borderWidth: 1,
    borderColor: "#999999",
    minHeight: 110,
  },
  signatureLabel: {
    fontSize: 9,
    color: "#555555",
    marginBottom: 4,
  },
  signatureClientLine: {
    fontSize: 10,
    color: COLOR.text,
    marginTop: 6,
  },
});

function formatDate(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = String(d.getFullYear());
  return `${dd}/${mm}/${yyyy}`;
}

export function CommercialDocumentPDF({
  type,
  documentNumber,
  createdAt,
  validUntil,
  client,
  company,
  lines,
  notes,
}: Props) {
  const title =
    type === "proposal" ? "BON D'ACHAT" : "FACTURE PRO-FORMA";

  const grandTotal = lines.reduce((acc, l) => {
    if (l.unitPrice === null) return acc;
    return acc + l.unitPrice * l.quantite;
  }, 0);

  const hasMissingPrices = lines.some((l) => l.unitPrice === null);

  return (
    <Document title={`${title} ${documentNumber}`}>
      <Page size="A4" style={styles.page}>
        {/* ── HEADER ROW ───────────────────────────────────────── */}
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.metaLine}>
              Crée le : {formatDate(createdAt)}
            </Text>
            {validUntil !== null && (
              <Text style={styles.metaLine}>
                Expire le : {formatDate(validUntil)}
              </Text>
            )}
            <Text style={styles.metaLine}>N° : {documentNumber}</Text>
          </View>
          <View style={styles.headerRight}>
            <Text style={styles.logo}>{company.name}</Text>
            <Text style={styles.contactLine}>{company.address}</Text>
            <Text style={styles.contactLine}>Tél: {company.phone}</Text>
            <Text style={styles.contactLine}>Mob: {company.mobile}</Text>
            <Text style={styles.contactLine}>Email: {company.email}</Text>
          </View>
        </View>

        <View style={styles.spacer} />

        {/* ── IDENTITY ROW ─────────────────────────────────────── */}
        <View style={styles.identityRow}>
          <View style={styles.identityCol}>
            <Text style={styles.identityHeader}>Facturé à</Text>
            <Text style={styles.clientName}>{client.name}</Text>
            {client.phone && (
              <Text style={styles.clientLine}>{client.phone}</Text>
            )}
            {client.email && (
              <Text style={styles.clientLine}>{client.email}</Text>
            )}
          </View>
          <View style={styles.identityCol} />
        </View>

        <View style={styles.spacer} />

        {/* ── LINE ITEMS TABLE ─────────────────────────────────── */}
        <View style={styles.table}>
          <View style={styles.tHeader}>
            <Text style={[styles.tCellHeader, styles.colDesignation]}>
              Désignation
            </Text>
            <Text style={[styles.tCellHeader, styles.colQuantite]}>
              Quantité
            </Text>
            <Text style={[styles.tCellHeader, styles.colUnitPrice]}>
              Prix unitaire HT
            </Text>
            <Text style={[styles.tCellHeader, styles.colTotal]}>Total HT</Text>
          </View>

          {lines.map((line, i) => {
            const lineTotal =
              line.unitPrice === null ? null : line.unitPrice * line.quantite;
            const rowStyle = i % 2 === 1 ? styles.tRowZebra : styles.tRow;
            return (
              <View key={i} style={rowStyle}>
                <Text style={[styles.tCell, styles.colDesignation]}>
                  {line.designation}
                </Text>
                <Text style={[styles.tCell, styles.colQuantite]}>
                  {line.quantite}
                </Text>
                <Text style={[styles.tCell, styles.colUnitPrice]}>
                  {line.unitPrice === null
                    ? "—"
                    : `${formatDZDNumber(line.unitPrice)} DZD`}
                </Text>
                <Text style={[styles.tCell, styles.colTotal]}>
                  {lineTotal === null
                    ? "—"
                    : `${formatDZDNumber(lineTotal)} DZD`}
                </Text>
              </View>
            );
          })}

          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Total HT</Text>
            <Text style={styles.totalValue}>
              {`${formatDZDNumber(grandTotal)} DZD`}
            </Text>
          </View>
        </View>

        {hasMissingPrices && (
          <Text style={styles.footnote}>
            Note : les lignes avec un prix manquant ne sont pas comptées dans
            le total. Veuillez compléter le prix avant envoi.
          </Text>
        )}

        {notes && notes.trim().length > 0 && (
          <View>
            <Text style={styles.notesHeader}>Notes :</Text>
            <Text style={styles.notesBody}>{notes}</Text>
          </View>
        )}

        {type === "proposal" && <SignatureBlock />}
      </Page>
    </Document>
  );
}

function SignatureBlock() {
  return (
    <View style={styles.signatureBox}>
      <Text style={styles.signatureLabel}>Signature et cachet client</Text>
      <Text style={styles.signatureClientLine}>Bon pour accord</Text>
      <Text style={styles.signatureClientLine}>Date : _____________</Text>
    </View>
  );
}
