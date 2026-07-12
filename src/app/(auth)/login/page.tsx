// Login page — only public route under /(auth). Calls NextAuth's
// signIn("credentials") with the form values; on success, redirects
// to /dashboard. The auth `authorize()` callback in src/lib/auth.ts
// owns the credential validation logic.
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import {
  ThemeToggle,
  LanguageToggle,
} from "@/components/dashboard/header";

/**
 * Login page — Client Component because it uses interactive state and
 * NextAuth's client-side signIn() helper.
 *
 * On successful login, NextAuth sets the session cookie automatically;
 * we just navigate to /dashboard, where middleware confirms the cookie.
 */
export default function LoginPage() {
  const router = useRouter();
  const t = useTranslations("login");
  const tOrders = useTranslations("orders");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    const result = await signIn("credentials", {
      email,
      password,
      redirect: false, // we handle redirect ourselves so we can show errors
    });

    setIsSubmitting(false);

    if (result?.error) {
      setError(t("invalidCredentials"));
      return;
    }
    router.push("/dashboard");
    router.refresh(); // ensure RSC re-fetches with the new session cookie
  }

  return (
    <div className="flex min-h-screen w-full flex-col md:flex-row">
      {/* Theme + language toggles — same components as the dashboard
          header, reused as-is. Fixed to the viewport's top-right corner
          so they float above the split layout; at every breakpoint that
          corner lands on a light surface (the white form panel on
          desktop, the light mobile branding strip on mobile), not on the
          dark gradient panel. */}
      <div className="fixed right-4 top-4 z-50 flex items-center gap-2">
        <ThemeToggle />
        <LanguageToggle />
      </div>

      {/* Mobile-only compact branding strip — replaces the full left panel
          below the md breakpoint. Logo + wordmark only, no tagline. */}
      <div className="flex items-center justify-center gap-2 border-b border-border bg-background px-4 py-4 md:hidden">
        <Image
          src="/hydel-connect-logo.png"
          alt="HYDEL-CONNECT"
          width={48}
          height={52}
        />
        <span className="text-lg font-bold text-foreground">HYDEL</span>
      </div>

      {/* Left branding panel — desktop/tablet only (md+). Theme-aware
          brand surface: a mid-tone blue-to-teal gradient in light mode,
          a deep slate/navy-to-dark-teal gradient in dark mode. It hooks
          into the app's global next-themes toggle purely via Tailwind
          `dark:` variants — the `dark` class next-themes stamps on <html>
          cascades here through globals.css's `@custom-variant dark`, so
          no separate provider is needed.
          DEFENSE: the logo's own dominant pixel colors (sampled) are all
          dark navy/teal tones. In light mode the mid-tone background gives
          it enough contrast on its own and the copy is dark slate. In dark
          mode the background is dark too, so (a) the copy flips to light,
          and (b) a soft white radial glow sits behind ONLY the logo to
          keep the dark-navy mark legible without lightening the whole
          panel. */}
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-sky-400 via-blue-500 to-teal-400 dark:from-slate-950 dark:via-blue-900 dark:to-teal-700 md:flex md:w-[55%] md:flex-col md:items-center md:justify-center md:px-12">
        <div
          aria-hidden
          className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full bg-white/25 blur-3xl dark:bg-teal-400/20"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute bottom-0 right-0 h-80 w-80 rounded-full bg-white/15 blur-3xl dark:bg-blue-400/15"
        />
        <svg
          aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.15] dark:opacity-[0.08]"
          viewBox="0 0 800 800"
          preserveAspectRatio="xMidYMid slice"
          fill="none"
        >
          <path
            d="M0,420 C200,320 300,520 500,420 C700,320 800,520 800,420 L800,800 L0,800 Z"
            fill="white"
          />
          <path
            d="M0,520 C200,440 300,600 500,520 C700,440 800,600 800,520 L800,800 L0,800 Z"
            fill="white"
            opacity="0.5"
          />
        </svg>

        <div className="relative z-10 flex flex-col items-center gap-6 text-center">
          <div className="relative flex items-center justify-center">
            {/* Dark-mode-only backing glow behind the logo — keeps the
                dark-navy mark readable against the dark gradient. */}
            <span
              aria-hidden
              className="pointer-events-none absolute left-1/2 top-1/2 hidden h-56 w-56 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/20 blur-2xl dark:block"
            />
            <Image
              src="/hydel-connect-logo.png"
              alt="HYDEL-CONNECT"
              width={240}
              height={261}
              priority
              className="relative"
            />
          </div>
          <div className="space-y-2">
            <p className="text-2xl font-bold tracking-wide text-slate-900 dark:text-white">
              HYDEL-CONNECT
            </p>
            <p className="max-w-xs text-sm font-light text-slate-800/80 dark:text-blue-100/80">
              {t("tagline")}
            </p>
          </div>
          <div className="max-w-sm space-y-2 border-t border-slate-900/15 pt-6 dark:border-white/15">
            <p className="text-lg font-semibold text-slate-900 dark:text-white">
              {t("welcomeHeadline")}
            </p>
            <p className="text-sm font-light text-slate-800/80 dark:text-blue-100/80">
              {t("welcomeSubline")}
            </p>
          </div>
        </div>
      </div>

      {/* Right panel — unchanged sign-in form, recentered within its half
          of the screen. Field styling, button, and submit handler are
          untouched. */}
      <div className="flex flex-1 items-center justify-center bg-background p-4 md:w-[45%] md:flex-none">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>HYDEL Hydraulique</CardTitle>
            <CardDescription>{t("description")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">{tOrders("email")}</Label>
                <Input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">{t("password")}</Label>
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                />
              </div>
              {error && (
                <p className="text-sm text-red-600" role="alert">
                  {error}
                </p>
              )}
              <Button type="submit" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? t("signingIn") : t("signIn")}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
