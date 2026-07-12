import type { Role } from "@prisma/client";

type BadgeStyle = {
  variant: "default" | "secondary" | "destructive" | "outline";
  className: string;
};

// Style only — no label. Display text is translated at the call site via
// roleLabelKey() below, reusing the same keys as UserForm's role select
// (messages/*.json "userForm" namespace) so the two stay in sync.
export function roleBadgeStyle(role: Role): BadgeStyle {
  switch (role) {
    case "SALES":
      return {
        variant: "secondary",
        className: "bg-indigo-100 text-indigo-800",
      };
    case "PURCHASING_TEAM":
      return {
        variant: "secondary",
        className: "bg-amber-100 text-amber-800",
      };
    case "ADMIN":
      return {
        variant: "secondary",
        className: "bg-red-100 text-red-800",
      };
  }
}

export function roleLabelKey(role: Role): string {
  switch (role) {
    case "SALES":
      return "roleSales";
    case "PURCHASING_TEAM":
      return "rolePurchasing";
    case "ADMIN":
      return "roleAdmin";
  }
}
