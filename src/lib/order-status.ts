// Status → badge style mapping. Pure (no IO, no React). One BadgeStyle
// shape so every status renders the same way across the app — list
// pages, detail pages, history pages all consume these helpers.
import type {
  ItemFoundStatus,
  ItemStatus,
  OrderConfirmationStatus,
  OrderStatus,
  PurchaseRequestStatus,
} from "@prisma/client";

type BadgeStyle = {
  variant: "default" | "secondary" | "destructive" | "outline";
  className: string;
  label: string;
};

/**
 * Maps each OrderStatus to a badge variant + tailwind classes.
 * Pure: no IO, no React. Reused by the list and detail pages.
 *
 * shadcn's Badge only ships 6 generic variants, none of them semantically
 * "in-progress" / "success" / "info" — so the visual distinction between
 * statuses comes from className overrides, not from variant alone.
 */
export function statusBadgeVariant(status: OrderStatus): BadgeStyle {
  switch (status) {
    case "DRAFT":
      return { variant: "outline", className: "", label: "Draft" };
    case "STOCK_CHECKED":
      return {
        variant: "secondary",
        className: "bg-blue-100 text-blue-800",
        label: "Stock checked",
      };
    case "AWAITING_PURCHASING":
      return {
        variant: "secondary",
        className: "bg-amber-100 text-amber-800",
        label: "Awaiting purchasing",
      };
    case "PURCHASING_CONFIRMED":
      return {
        variant: "secondary",
        className: "bg-violet-100 text-violet-800",
        label: "Purchasing confirmed",
      };
    case "PROPOSAL_SENT":
      return {
        variant: "secondary",
        className: "bg-indigo-100 text-indigo-800",
        label: "Proposal sent",
      };
    case "PROFORMA_ISSUED":
      return {
        variant: "secondary",
        className: "bg-teal-100 text-teal-800",
        label: "Proforma issued",
      };
    case "CLOSED":
      return {
        variant: "secondary",
        className: "bg-emerald-100 text-emerald-800",
        label: "Closed",
      };
  }
}

// Style only — no label. ItemStatus display text is translated at the call
// site (client components have useTranslations; this helper can't call
// hooks), keyed via itemStatusLabelKey() below.
export function itemStatusBadgeVariant(
  status: ItemStatus
): Omit<BadgeStyle, "label"> {
  switch (status) {
    case "AVAILABLE":
      return {
        variant: "secondary",
        className: "bg-emerald-100 text-emerald-800",
      };
    case "PARTIAL":
      return {
        variant: "secondary",
        className: "bg-amber-100 text-amber-800",
      };
    case "MISSING":
      return {
        variant: "secondary",
        className: "bg-red-100 text-red-800",
      };
    case "UNKNOWN":
      return {
        variant: "secondary",
        className: "bg-violet-100 text-violet-800",
      };
  }
}

/**
 * Maps ItemStatus to its key in the "common" message namespace
 * (statusAvailable / statusPartial / statusMissing / statusUnknown).
 * Pure — no IO, no React. Callers translate via t(itemStatusLabelKey(status)).
 */
export function itemStatusLabelKey(status: ItemStatus): string {
  switch (status) {
    case "AVAILABLE":
      return "statusAvailable";
    case "PARTIAL":
      return "statusPartial";
    case "MISSING":
      return "statusMissing";
    case "UNKNOWN":
      return "statusUnknown";
  }
}

export function confirmationBadgeVariant(
  status: OrderConfirmationStatus
): BadgeStyle {
  switch (status) {
    case "WORKING":
      return {
        variant: "secondary",
        className: "bg-blue-100 text-blue-800",
        label: "Working",
      };
    case "CONFIRMED_BY_CLIENT":
      return {
        variant: "secondary",
        className: "bg-emerald-100 text-emerald-800",
        label: "Confirmed by client",
      };
    case "DISMISSED":
      return {
        variant: "secondary",
        className: "bg-slate-200 text-slate-700",
        label: "Dismissed",
      };
  }
}

export function prStatusBadgeVariant(
  status: PurchaseRequestStatus
): BadgeStyle {
  switch (status) {
    case "PENDING":
      return {
        variant: "secondary",
        className: "bg-amber-100 text-amber-800",
        label: "Pending",
      };
    case "IN_PROGRESS":
      return {
        variant: "secondary",
        className: "bg-blue-100 text-blue-800",
        label: "In progress",
      };
    case "RESOLVED":
      return {
        variant: "secondary",
        className: "bg-emerald-100 text-emerald-800",
        label: "Resolved",
      };
    case "CONFIRMED_BY_SALES":
      return {
        variant: "secondary",
        className: "bg-emerald-100 text-emerald-800",
        label: "Confirmed by Sales",
      };
    case "DISMISSED_BY_SALES":
      return {
        variant: "secondary",
        className: "bg-slate-200 text-slate-700",
        label: "Dismissed by Sales",
      };
  }
}

// Style only — no label, same pattern as itemStatusBadgeVariant. Display
// text is translated at the call site via foundStatusLabelKey() below.
export function foundStatusBadgeVariant(
  status: ItemFoundStatus
): Omit<BadgeStyle, "label"> {
  switch (status) {
    case "FOUND":
      return {
        variant: "secondary",
        className: "bg-emerald-100 text-emerald-800",
      };
    case "NOT_FOUND":
      return {
        variant: "secondary",
        className: "bg-red-100 text-red-800",
      };
    case "PARTIAL":
      return {
        variant: "secondary",
        className: "bg-amber-100 text-amber-800",
      };
  }
}

/**
 * Maps ItemFoundStatus to its key in the "common" message namespace
 * (foundFound / foundNotFound / foundPartial). Pure — no IO, no React.
 * Callers translate via t(foundStatusLabelKey(status)).
 */
export function foundStatusLabelKey(status: ItemFoundStatus): string {
  switch (status) {
    case "FOUND":
      return "foundFound";
    case "NOT_FOUND":
      return "foundNotFound";
    case "PARTIAL":
      return "foundPartial";
  }
}
