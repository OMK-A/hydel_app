// Cookie-based locale resolution — deliberately NOT using next-intl's
// middleware/routing (no [locale] URL segment). The active locale lives
// in a plain cookie; src/middleware.ts stays untouched (auth-only).
import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { DEFAULT_LOCALE, isSupportedLocale, LOCALE_COOKIE } from "./locales";

export default getRequestConfig(async () => {
  const cookieStore = await cookies();
  const cookieLocale = cookieStore.get(LOCALE_COOKIE)?.value;
  const locale = isSupportedLocale(cookieLocale) ? cookieLocale : DEFAULT_LOCALE;

  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});
