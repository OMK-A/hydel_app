// Header — top bar shown above every dashboard page. Sign-out via
// next-auth's signOut(). The user name/email/role is passed in from
// the layout; client component because the sign-out call must run
// in the browser.
"use client";

import { signOut } from "next-auth/react";
import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Role } from "@prisma/client";

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={() => setTheme(isDark ? "light" : "dark")}
    >
      {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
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
  return (
    <header className="flex items-center justify-between border-b bg-card px-6 py-3">
      <div className="text-sm">
        <span className="font-medium text-foreground">{userName}</span>
        <span className="ml-2 text-muted-foreground">({userRole})</span>
      </div>
      <div className="flex items-center gap-2">
        <ThemeToggle />
        <Button
          variant="outline"
          size="sm"
          onClick={() => signOut({ callbackUrl: "/login" })}
        >
          Sign out
        </Button>
      </div>
    </header>
  );
}
