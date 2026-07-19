// Algerian mobile/landline phone validation. Mobile: 05/06/07 + 8 digits.
// Landline: 01-04 + 7 digits. Accepts +213 / 00213 international prefixes.
const ALGERIAN_PHONE_REGEX = /^0(?:[567]\d{8}|[1-4]\d{7})$/;

export const PHONE_HELP =
  "Enter an Algerian phone number, e.g. 0551234567 or +213551234567";

export function normalizeAlgerianPhone(raw: string): string {
  let normalized = raw.replace(/[\s.\-()]/g, "");
  if (normalized.startsWith("+213")) {
    normalized = "0" + normalized.slice(4);
  } else if (normalized.startsWith("00213")) {
    normalized = "0" + normalized.slice(5);
  }
  if (normalized.startsWith("00")) {
    normalized = "0" + normalized.slice(2);
  }
  return normalized;
}

export function isValidAlgerianPhone(raw: string): boolean {
  return ALGERIAN_PHONE_REGEX.test(normalizeAlgerianPhone(raw));
}
