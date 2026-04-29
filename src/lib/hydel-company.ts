/**
 * Pure data — HYDEL company defaults for the document header.
 *
 * Centralized HYDEL identity. Used as the default header block on
 * generated commercial documents (Bon d'Achat and Facture Pro-forma). The form lets Sales override these per-document, so this
 * is a starting point — not a hard constraint.
 */
export const HYDEL_COMPANY = {
  name: "HYDEL",
  address:
    "SNTP Est Groupe B N°: 2 El-Hamiz Dar El-Beida, 16033, Alger - Algérie",
  phone: "+213 (0) 23 86 98 05",
  fax: "+213 (0) 23 85 96 61",
  mobile: "+213 550 99 11 27",
  email: "commercial@hydel.dz",
} as const;

export type HydelCompany = {
  name: string;
  address: string;
  phone: string;
  fax: string;
  mobile: string;
  email: string;
};
