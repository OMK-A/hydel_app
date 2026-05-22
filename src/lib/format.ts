/**
 * Pure Fabrication (GRASP) — pure formatting helpers, no domain
 * knowledge. Centralized so changing the locale (or adding a Euro
 * formatter for export reports) is a one-file edit.
 *
 * Currency formatting helpers — DZD (Algerian Dinar).
 *
 * Renamed from earlier `formatDA` after HYDEL's reference proforma
 * confirmed DZD as the displayed suffix.
 */

const dzdFormatter = new Intl.NumberFormat("fr-DZ", {
  style: "currency",
  currency: "DZD",
  maximumFractionDigits: 2,
});

const dzdNumberFormatter = new Intl.NumberFormat("fr-DZ", {
  style: "decimal",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Format a value with the "DZD" currency suffix. Returns "—" for null.
 * Use this when the surrounding UI does NOT already say "DZD" / "HT".
 */
export function formatDZD(value: number | null): string {
  if (value === null) return "—";
  return dzdFormatter.format(value);
}

/**
 * Format a value as a number with no currency suffix. Returns "—" for null.
 * Use this in PDF cells whose column header already says "HT" or "DZD".
 */
export function formatDZDNumber(value: number | null): string {
  if (value === null) return "—";
  return dzdNumberFormatter.format(value);
}

/**
 * Format a Date (or ISO string from SSR serialization) as YYYY-MM-DD.
 * Returns "—" for null / undefined / empty string.
 */
export function formatDateISO(
  d: Date | string | null | undefined
): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toISOString().slice(0, 10);
}
