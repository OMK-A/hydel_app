// Header — top bar shown above every dashboard page. Sign-out via
// next-auth's signOut(). The user name/email/role is passed in from
// the layout; client component because the sign-out call must run
// in the browser.
"use client";

import { signOut } from "next-auth/react";
import { useTheme } from "next-themes";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Role } from "@prisma/client";
import { LOCALE_COOKIE, type Locale } from "@/i18n/locales";

export function ThemeToggle() {
  const t = useTranslations("a11y");
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={isDark ? t("switchToLightMode") : t("switchToDarkMode")}
      onClick={() => setTheme(isDark ? "light" : "dark")}
    >
      {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  );
}

export function LanguageToggle() {
  const t = useTranslations("a11y");
  const router = useRouter();
  const locale = useLocale() as Locale;
  const nextLocale: Locale = locale === "en" ? "fr" : "en";

  function switchLocale() {
    document.cookie = `${LOCALE_COOKIE}=${nextLocale}; path=/; max-age=31536000`;
    router.refresh();
  }

  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={nextLocale === "en" ? t("switchToEnglish") : t("switchToFrench")}
      onClick={switchLocale}
    >
      {nextLocale.toUpperCase()}
    </Button>
  );
}

export function Header({
  userName,
  userEmail,
  userRole,
}: {
  userName: string;
  userEmail: string;
  userRole: Role;
}) {
  const t = useTranslations("common");

  return (
    <header className="flex items-center justify-between border-b bg-card px-6 py-3">
      <div className="text-sm">
        <span className="font-medium text-foreground">{userName}</span>
        <span className="ml-2 text-muted-foreground">({userRole})</span>
      </div>
      <div className="flex items-center gap-2">
        <ThemeToggle />
        <LanguageToggle />
        <Button
          variant="outline"
          size="sm"
          onClick={() => signOut({ callbackUrl: "/login" })}
        >
          {t("signOut")}
        </Button>
      </div>
    </header>
  );
}
