import type { Role } from "@prisma/client";

type BadgeStyle = {
  variant: "default" | "secondary" | "destructive" | "outline";
  className: string;
  label: string;
};

export function roleBadgeStyle(role: Role): BadgeStyle {
  switch (role) {
    case "SALES":
      return {
        variant: "secondary",
        className: "bg-indigo-100 text-indigo-800",
        label: "Sales",
      };
    case "PURCHASING_TEAM":
      return {
        variant: "secondary",
        className: "bg-amber-100 text-amber-800",
        label: "Purchasing",
      };
    case "ADMIN":
      return {
        variant: "secondary",
        className: "bg-red-100 text-red-800",
        label: "Admin",
      };
  }
}
