"use client";

import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/button";
import type { Role } from "@prisma/client";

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
    <header className="flex items-center justify-between border-b bg-white px-6 py-3">
      <div className="text-sm">
        <span className="font-medium text-slate-900">{userName}</span>
        <span className="ml-2 text-slate-500">({userRole})</span>
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={() => signOut({ callbackUrl: "/login" })}
      >
        Sign out
      </Button>
    </header>
  );
}
