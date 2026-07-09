// Locale constants shared between server (src/i18n/request.ts) and client
// (language toggle) code. Kept separate from request.ts so client
// components don't accidentally pull in "next/headers" via that import.
export const LOCALE_COOKIE = "NEXT_LOCALE";
export const DEFAULT_LOCALE = "en";
export const SUPPORTED_LOCALES = ["en", "fr"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

export function isSupportedLocale(value: string | undefined): value is Locale {
  return SUPPORTED_LOCALES.includes(value as Locale);
}
