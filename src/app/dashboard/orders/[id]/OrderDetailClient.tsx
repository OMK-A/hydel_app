// OrderDetailClient — the workhorse Sales-side detail page. ~900
// lines, intentionally one big file for now (see
// CLAUDE.md "study-later: split into smaller components").
//
// Sections rendered:
//   1. Immutability/Investigation banners
//   2. Client info card (with InlineNoteEditor for the Sales note)
//   3. Sales-to-Purchasing note card (frozen after first push)
//   4. Items table (per-row checkbox, status badges, change banner)
//   5. Push UI + Re-check + Edit Order buttons
//   5.5 Commercial-document buttons (Bon d'Achat + Pro-forma)
//   6. Confirm / Dismiss buttons
//   7. Investigation Results card (frozen, read-only)
//
// STUDY-LATER: at 900+ lines this file deserves a split — InlineNote,
// ItemsTable, InvestigationResults sections are each big enough to be
// their own files. Deferred post-defense.
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type {
  ItemFoundStatus,
  ItemStatus,
  OrderConfirmationStatus,
  OrderStatus,
  PurchaseRequestStatus,
  Role,
} from "@prisma/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  foundStatusBadgeVariant,
  foundStatusLabelKey,
  itemStatusBadgeVariant,
  itemStatusLabelKey,
} from "@/lib/order-status";
import { formatDZD, formatDateISO } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PushModal, type PushModalItem } from "./PushModal";
import {
  ConfirmDismissModal,
  type ConfirmDismissAction,
} from "./ConfirmDismissModal";
import {
  EditOrderModal,
  type EditableItem,
  type PushedItemSummary,
} from "./EditOrderModal";
import {
  CommercialDocumentDialog,
  type DocumentInitialLine,
} from "./CommercialDocumentDialog";
import { HYDEL_COMPANY } from "@/lib/hydel-company";

export type DetailAllocation = {
  id: string;
  sourceKind: "STOCK" | "SUPPLIER";
  supplierId: string | null;
  supplierName: string | null;
  quantity: number;
  unitPrice: number;
};

export type DetailItem = {
  id: string;
  productCode: string;
  productName: string;
  quantityRequested: number;
  quantityAvailable: number;
  unitPrice: number | null;
  status: ItemStatus;
  previousStatus: ItemStatus | null;
  salesInternalNote: string | null;
  salesToPurchasingNote: string | null;
  pushedToPurchasingAt: string | null;
  sellingPrice: number | null;
  allocations: DetailAllocation[];
};

export type DetailPRItemSupplier = {
  id: string;
  supplierId: string;
  supplierName: string;
  confirmedPrice: number;
  confirmedQuantity: number;
  confirmedPriceValidUntil: string | null;
  supplierNote: string | null;
};

export type DetailPRItem = {
  id: string;
  productCode: string;
  productName: string;
  quantityNeeded: number;
  foundStatus: ItemFoundStatus | null;
  purchasingNote: string | null;
  suppliers: DetailPRItemSupplier[];
};

export type DetailPR = {
  id: string;
  status: PurchaseRequestStatus;
  investigationDoneAt: string | null;
  purchasingOrderNote: string | null;
  items: DetailPRItem[];
};

export type DetailOrder = {
  id: string;
  clientName: string;
  clientEmail: string | null;
  clientPhone: string | null;
  status: OrderStatus;
  confirmationStatus: OrderConfirmationStatus;
  confirmedAt: string | null;
  confirmedByName: string | null;
  createdById: string;
  createdByName: string;
  createdAt: string;
  salesInternalNote: string | null;
  salesToPurchasingNote: string | null;
  pushFrozenAt: string | null;
};

type StockSummary = { quantityInStock: number; unitPrice: number | null };

type SourceOption = {
  value: string; // 'STOCK' or `SUPPLIER:${supplierId}`
  label: string;
  priceHint: number | null;
};

type AllocationDraft = {
  _localId: string;
  sourceKey: string; // '' = unset, 'STOCK', or 'SUPPLIER:${supplierId}'
  quantity: number;
  unitPrice: number;
};

type OrderTotals = {
  totalCost: string | null;
  totalSelling: string | null;
  totalMarginPercent: number | null;
  itemsContributing: number;
  itemsTotal: number;
};

// Shape fed from each DecisionSection to the parent for live totals recomputation.
type ItemLiveSnapshot = {
  completedAllocations: Array<{ quantity: number; unitPrice: number }>;
  spInput: number | null;
};

type Props = {
  order: DetailOrder;
  items: DetailItem[];
  purchaseRequests: DetailPR[];
  documentLines: DocumentInitialLine[];
  currentUserId: string;
  currentUserRole: Role;
  stockByCode: Record<string, StockSummary>;
  totals: OrderTotals;
};

function InlineNoteEditor({
  value,
  editable,
  placeholder,
  ariaLabel,
  endpoint,
  rows = 3,
}: {
  value: string | null;
  editable: boolean;
  placeholder?: string;
  ariaLabel: string;
  endpoint: string;
  rows?: number;
}) {
  const router = useRouter();
  const t = useTranslations("common");
  const tOrders = useTranslations("orders");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave() {
    setError(null);
    setSaving(true);
    // Empty textarea persists as null — keeps the DB clean of "" rows.
    const payload = { salesInternalNote: draft.trim() === "" ? null : draft };
    const res = await fetch(endpoint, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      setEditing(false);
      setSaving(false);
      router.refresh();
      return;
    }
    let message = tOrders("saveNoteFailed");
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // keep default
    }
    setError(message);
    setSaving(false);
  }

  if (!editing) {
    return (
      <div className="flex items-start justify-between gap-2">
        <p className="whitespace-pre-wrap text-sm text-foreground">
          {value && value.length > 0 ? (
            value
          ) : (
            <span className="italic text-muted-foreground">{t("noNote")}</span>
          )}
        </p>
        {editable && (
          <Button
            variant="outline"
            size="xs"
            onClick={() => {
              setDraft(value ?? "");
              setError(null);
              setEditing(true);
            }}
          >
            {t("edit")}
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Textarea
        aria-label={ariaLabel}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={placeholder}
        rows={rows}
        disabled={saving}
      />
      {error && (
        <p className="text-xs text-red-600" role="alert">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button
          variant="outline"
          size="xs"
          onClick={() => {
            setEditing(false);
            setDraft(value ?? "");
            setError(null);
          }}
          disabled={saving}
        >
          {t("cancel")}
        </Button>
        <Button size="xs" onClick={handleSave} disabled={saving}>
          {saving ? tOrders("saving") : t("save")}
        </Button>
      </div>
    </div>
  );
}

function buildSourceOptions(
  item: DetailItem,
  stockByCode: Record<string, StockSummary>,
  prInvestigationByCode: Map<string, { item: DetailPRItem; investigationDone: boolean }>,
  stockOptionLabel: (qty: number) => string
): SourceOption[] {
  const options: SourceOption[] = [];

  const stock = stockByCode[item.productCode];
  if (stock && stock.quantityInStock > 0) {
    options.push({
      value: "STOCK",
      label: stockOptionLabel(stock.quantityInStock),
      priceHint: stock.unitPrice,
    });
  }

  const inv = prInvestigationByCode.get(item.productCode);
  if (inv) {
    for (const s of inv.item.suppliers) {
      options.push({
        value: `SUPPLIER:${s.supplierId}`,
        label: s.supplierName,
        priceHint: s.confirmedPrice,
      });
    }
  }

  return options;
}

function isComplete(d: AllocationDraft): boolean {
  if (!d.sourceKey) return false;
  if (d.sourceKey.startsWith("SUPPLIER:") && d.sourceKey.slice(9) === "") return false;
  return d.quantity > 0 && d.unitPrice >= 0;
}

function DecisionSection({
  orderId,
  item,
  isWorking,
  sourceOptions,
  onStateChange,
}: {
  orderId: string;
  item: DetailItem;
  isWorking: boolean;
  sourceOptions: SourceOption[];
  onStateChange: (itemId: string, state: ItemLiveSnapshot) => void;
}) {
  const t = useTranslations("orders");
  const tA11y = useTranslations("a11y");
  // ── Allocation drafts ──────────────────────────────────────────────
  const toDraft = (a: DetailAllocation): AllocationDraft => ({
    _localId: Math.random().toString(36).slice(2, 11),
    sourceKey:
      a.sourceKind === "STOCK" ? "STOCK" : `SUPPLIER:${a.supplierId}`,
    quantity: a.quantity,
    unitPrice: a.unitPrice,
  });

  const serializeDrafts = (ds: AllocationDraft[]) =>
    JSON.stringify(
      ds.map((d) => ({ s: d.sourceKey, q: d.quantity, p: d.unitPrice }))
    );

  const [drafts, setDrafts] = useState<AllocationDraft[]>(() =>
    item.allocations.map(toDraft)
  );
  // Tracks the serialized completed rows that were last successfully saved.
  // A ref (not state) so updates don't re-trigger the autosave useEffect.
  const savedSnapshotRef = useRef<string>(
    serializeDrafts(item.allocations.map(toDraft))
  );

  // Weighted cost totals (live).
  const totals = useMemo(() => {
    const valid = drafts.filter(
      (d) => d.sourceKey && d.quantity > 0 && d.unitPrice >= 0
    );
    const totalQty = valid.reduce((s, d) => s + d.quantity, 0);
    const totalPrice = valid.reduce(
      (s, d) => s + d.quantity * d.unitPrice,
      0
    );
    const perUnit =
      totalQty > 0
        ? Math.round((totalPrice / totalQty) * 100) / 100
        : null;
    return { totalQty, totalPrice, perUnit };
  }, [drafts]);

  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Selling price (autosave-on-blur) ──────────────────────────────
  const [spInput, setSpInput] = useState<number | null>(item.sellingPrice);
  const [spSavedVal, setSpSavedVal] = useState<number | null>(
    item.sellingPrice
  );

  // ── Profit / margin (live — updates as Sales types) ────────────────
  const profitDisplay = useMemo(() => {
    const cost = totals.perUnit;
    const selling = spInput;
    if (!selling || cost === null) return null;
    const profitPerUnit = Math.round((selling - cost) * 100) / 100;
    const margin = Math.round(((selling - cost) / selling) * 1000) / 10;
    return { profitPerUnit, margin };
  }, [totals.perUnit, spInput]);

  // ── Draft helpers ──────────────────────────────────────────────────
  function addDraft() {
    setDrafts((prev) => [
      ...prev,
      {
        _localId: Math.random().toString(36).slice(2, 11),
        sourceKey: "",
        quantity: 1,
        unitPrice: 0,
      },
    ]);
  }

  function removeDraft(localId: string) {
    setDrafts((prev) => prev.filter((d) => d._localId !== localId));
  }

  // Source pick auto-fills the cost price; unitPrice stays read-only after.
  function handleSourceChange(localId: string, newSourceKey: string) {
    const opt = sourceOptions.find((o) => o.value === newSourceKey);
    setDrafts((prev) =>
      prev.map((d) =>
        d._localId === localId
          ? { ...d, sourceKey: newSourceKey, unitPrice: opt?.priceHint ?? 0 }
          : d
      )
    );
  }

  function handleQtyChange(localId: string, raw: string) {
    const qty = parseInt(raw, 10);
    setDrafts((prev) =>
      prev.map((d) =>
        d._localId === localId
          ? { ...d, quantity: isNaN(qty) ? 0 : qty }
          : d
      )
    );
  }

  // ── Save allocations — single code path; called by autosave effect ─
  async function handleSave(completed: AllocationDraft[]) {
    const allocations = completed.map((d) => {
      const isStock = d.sourceKey === "STOCK";
      return {
        sourceKind: isStock ? ("STOCK" as const) : ("SUPPLIER" as const),
        supplierId: isStock ? null : d.sourceKey.slice(9),
        quantity: d.quantity,
        unitPrice: d.unitPrice,
      };
    });

    try {
      const res = await fetch(
        `/api/orders/${orderId}/items/${item.id}/allocations`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ allocations }),
        }
      );

      if (res.status === 204) {
        savedSnapshotRef.current = serializeDrafts(completed);
        return;
      }

      let message = "Failed to save decision.";
      try {
        const data = (await res.json()) as { error?: string };
        if (data.error) message = data.error;
      } catch {
        // keep default
      }
      console.error("Decision save failed:", message);
    } catch (err) {
      console.error("Decision save failed:", err);
    }
  }

  // ── Autosave selling price on blur ────────────────────────────────
  async function handleSpBlur() {
    if (spInput === spSavedVal) return; // unchanged — skip

    try {
      const res = await fetch(
        `/api/orders/${orderId}/items/${item.id}/selling-price`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sellingPrice: spInput }),
        }
      );

      if (res.status === 204) {
        setSpSavedVal(spInput);
        return;
      }

      let message = "Save failed";
      try {
        const data = (await res.json()) as { error?: string };
        if (data.error) message = data.error;
      } catch {
        // keep default
      }
      console.error("Selling price autosave failed:", message);
    } catch (err) {
      console.error("Selling price autosave failed:", err);
    }
  }

  // ── Autosave: fires 500ms after completed-row set changes ─────────
  useEffect(() => {
    if (!isWorking) return;

    const completed = drafts.filter(isComplete);
    const completedSerial = serializeDrafts(completed);

    // Nothing changed from what's on the server — skip
    if (completedSerial === savedSnapshotRef.current) return;

    // Debounce: clear pending timer, schedule fresh one
    if (autosaveTimerRef.current !== null) {
      clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = setTimeout(() => {
      autosaveTimerRef.current = null;
      void handleSave(completed);
    }, 500);

    return () => {
      if (autosaveTimerRef.current !== null) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
    };
  // serializeDrafts and handleSave are recreated each render but are
  // functionally stable; only drafts changes should retrigger.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drafts]);

  // ── Clean up autosave timer on unmount ───────────────────────────
  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current !== null) clearTimeout(autosaveTimerRef.current);
    };
  }, []);

  // Report live state to parent so order-level totals recompute without
  // waiting for a network round-trip or page refresh.
  useEffect(() => {
    const completed = drafts
      .filter(isComplete)
      .map((d) => ({ quantity: d.quantity, unitPrice: d.unitPrice }));
    onStateChange(item.id, { completedAllocations: completed, spInput });
  }, [drafts, spInput, onStateChange, item.id]);

  const noSources = sourceOptions.length === 0;

  // Color keyed on MARGIN %: < 10 % → red (thin or negative), ≥ 10 % → green.
  // Both "Profit / unit" and "Margin" lines share this class — threshold is on
  // margin so the absolute-profit number tracks the same color for consistency.
  function profitColorClass(margin: number): string {
    if (margin < 10) return "text-red-600";
    return "text-green-700";
  }

  // ══════════════════════════════════════════════════════════════════
  // READ-ONLY view (order confirmed or dismissed)
  // ══════════════════════════════════════════════════════════════════
  if (!isWorking) {
    const roTotalQty = item.allocations.reduce((s, a) => s + a.quantity, 0);
    const roTotalPrice = item.allocations.reduce(
      (s, a) => s + a.quantity * a.unitPrice,
      0
    );
    const roPerUnit =
      roTotalQty > 0
        ? Math.round((roTotalPrice / roTotalQty) * 100) / 100
        : null;

    const roProfit = (() => {
      if (!item.sellingPrice || roPerUnit === null) return null;
      const sp = item.sellingPrice;
      const profitPerUnit = Math.round((sp - roPerUnit) * 100) / 100;
      const margin = Math.round(((sp - roPerUnit) / sp) * 1000) / 10;
      return { profitPerUnit, margin };
    })();

    return (
      <div className="space-y-1 pt-1">
        <p className="text-xs font-medium uppercase tracking-wide text-accent-foreground">
          {t("decision")}
        </p>
        <div className="flex items-center gap-2 text-xs text-foreground">
          <span className="text-muted-foreground">{t("sellingPriceLabel")}</span>
          <strong>{formatDZD(item.sellingPrice)}</strong>
        </div>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                {t("source")}
              </TableHead>
              <TableHead className="w-20 text-right text-xs uppercase tracking-wide text-muted-foreground">
                {t("quantity")}
              </TableHead>
              <TableHead className="w-32 text-right text-xs uppercase tracking-wide text-muted-foreground">
                {t("unitPrice")}
              </TableHead>
              <TableHead className="w-8"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {item.allocations.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={4}
                  className="py-2 text-xs italic text-muted-foreground"
                >
                  {t("noSourcesAllocated")}
                </TableCell>
              </TableRow>
            ) : (
              item.allocations.map((a) => {
                const label =
                  a.sourceKind === "STOCK"
                    ? t("stockSourceLabel")
                    : (a.supplierName ?? t("supplierFallbackLabel"));
                return (
                  <TableRow
                    key={a.id}
                    className="border-b border-muted/30 hover:bg-transparent"
                  >
                    <TableCell className="py-2 text-xs font-medium text-foreground">
                      {label}
                    </TableCell>
                    <TableCell className="w-20 py-2 text-right text-xs text-foreground">
                      {a.quantity}
                    </TableCell>
                    <TableCell className="w-32 py-2 text-right text-xs font-semibold tabular-nums text-foreground">
                      {formatDZD(a.unitPrice)}
                    </TableCell>
                    <TableCell className="w-8 py-2"></TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
        {item.allocations.length > 0 && (
          <>
            <div className="flex gap-6 border-t pt-1 text-xs text-muted-foreground">
              <span>
                {t("weightedPerUnit")}{" "}
                <strong>{formatDZD(roPerUnit)}</strong>
              </span>
              <span>
                {t("total")} <strong>{formatDZD(roTotalPrice)}</strong>
              </span>
            </div>
            {roProfit !== null ? (
              <div
                className={cn(
                  "flex gap-6 border-t pt-1 text-xs",
                  profitColorClass(roProfit.margin)
                )}
              >
                <span>
                  {t("profitPerUnit")}{" "}
                  <strong>{formatDZD(roProfit.profitPerUnit)}</strong>
                </span>
                <span>
                  {t("margin")}{" "}
                  <strong>{roProfit.margin.toFixed(1)}%</strong>
                </span>
              </div>
            ) : (
              <div className="flex gap-6 border-t pt-1 text-xs text-muted-foreground">
                <span>{t("profitPerUnit")} <strong>—</strong></span>
                <span>{t("margin")} <strong>—</strong></span>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════
  // EDITABLE view
  // ══════════════════════════════════════════════════════════════════
  return (
    <div className="space-y-2 pt-1">
      <p className="text-xs font-medium uppercase tracking-wide text-accent-foreground">
        {t("decision")}
      </p>

      {/* Selling price — autosave on blur; Enter key blurs to trigger save */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="whitespace-nowrap text-xs text-muted-foreground">
          {t("sellingPricePerUnit")}
        </label>
        <input
          type="number"
          min={0}
          step={0.01}
          value={spInput ?? ""}
          onChange={(e) => {
            const v = parseFloat(e.target.value);
            setSpInput(isNaN(v) ? null : v);
          }}
          onBlur={handleSpBlur}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          className="w-28 rounded border px-2 py-1 text-right text-xs focus:outline-none focus:ring-1 focus:ring-slate-400 [appearance:textfield] [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none"
          aria-label={tA11y("sellingPricePerUnit")}
          placeholder="0.00"
        />
      </div>

      {/* Allocation rows — unit price is read-only, auto-filled from source */}
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
              {t("source")}
            </TableHead>
            <TableHead className="w-20 text-right text-xs uppercase tracking-wide text-muted-foreground">
              {t("quantity")}
            </TableHead>
            <TableHead className="w-32 text-right text-xs uppercase tracking-wide text-muted-foreground">
              {t("unitPrice")}
            </TableHead>
            <TableHead className="w-8"></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {drafts.map((d) => (
            <TableRow
              key={d._localId}
              className="border-b border-muted/30 hover:bg-transparent"
            >
              <TableCell className="py-2">
                <select
                  value={d.sourceKey}
                  onChange={(e) =>
                    handleSourceChange(d._localId, e.target.value)
                  }
                  className="min-w-[160px] rounded border bg-card px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-slate-400"
                >
                  <option value="">{t("selectSourcePlaceholder")}</option>
                  {sourceOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </TableCell>
              <TableCell className="w-20 py-2 text-right">
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={d.quantity}
                  onChange={(e) => handleQtyChange(d._localId, e.target.value)}
                  className="w-16 rounded border px-2 py-1 text-right text-xs focus:outline-none focus:ring-1 focus:ring-slate-400"
                  aria-label={tA11y("quantity")}
                />
              </TableCell>
              <TableCell className="w-32 py-2 text-right">
                {/* Cost price — read-only, set by source picker */}
                <span className="text-right text-xs font-semibold tabular-nums text-foreground">
                  {d.sourceKey ? formatDZD(d.unitPrice || null) : "—"}
                </span>
              </TableCell>
              <TableCell className="w-8 py-2">
                <button
                  type="button"
                  onClick={() => removeDraft(d._localId)}
                  className="px-1 text-muted-foreground hover:text-red-500"
                  aria-label={tA11y("removeAllocationRow")}
                >
                  ×
                </button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {/* + Add source */}
      <div>
        {noSources ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="inline-flex">
                  <Button variant="outline" size="xs" disabled>
                    {t("addSource")}
                  </Button>
                </span>
              }
            />
            <TooltipContent>
              {t("noSourcesAvailableTooltip")}
            </TooltipContent>
          </Tooltip>
        ) : (
          <Button variant="outline" size="xs" onClick={addDraft}>
            {t("addSource")}
          </Button>
        )}
      </div>

      {/* Footer: cost numbers, then profit/margin after divider */}
      {drafts.length > 0 && (
        <div className="space-y-1 border-t pt-1 text-xs">
          <div className="flex gap-6 text-muted-foreground">
            <span>
              {t("weightedPerUnit")}{" "}
              <strong>{formatDZD(totals.perUnit)}</strong>
            </span>
            <span>
              {t("total")} <strong>{formatDZD(totals.totalPrice)}</strong>
            </span>
          </div>
          {profitDisplay !== null ? (
            <div
              className={cn(
                "flex gap-6 border-t pt-1",
                profitColorClass(profitDisplay.margin)
              )}
            >
              <span>
                {t("profitPerUnit")}{" "}
                <strong>{formatDZD(profitDisplay.profitPerUnit)}</strong>
              </span>
              <span>
                {t("margin")}{" "}
                <strong>{profitDisplay.margin.toFixed(1)}%</strong>
              </span>
            </div>
          ) : (
            <div className="flex gap-6 border-t pt-1 text-muted-foreground">
              <span>
                {t("profitPerUnit")} <strong>—</strong>
              </span>
              <span>
                {t("margin")} <strong>—</strong>
              </span>
            </div>
          )}
        </div>
      )}

    </div>
  );
}

// Pure client-side mirror of OrderPricingService.resolveOrderTotals.
// Operates on numbers (not Prisma Decimals) so it can run in the browser
// from live DecisionSection state without a server round-trip.
function computeOrderTotals(
  items: Array<{
    id: string;
    quantityRequested: number;
    sellingPrice: number | null;
    allocations: Array<{ quantity: number; unitPrice: number }>;
  }>
): {
  totalCost: number | null;
  totalSelling: number | null;
  totalMarginPercent: number | null;
  itemsContributing: number;
  itemsTotal: number;
} {
  let totalCost = 0;
  let totalSelling = 0;
  let itemsContributing = 0;

  for (const item of items) {
    const sp = item.sellingPrice;
    if (sp === null || sp <= 0) continue;

    const totalAllocQty = item.allocations.reduce((s, a) => s + a.quantity, 0);
    if (totalAllocQty === 0) continue;
    const weightedCostPerUnit =
      item.allocations.reduce((s, a) => s + a.quantity * a.unitPrice, 0) /
      totalAllocQty;

    totalCost += weightedCostPerUnit * item.quantityRequested;
    totalSelling += sp * item.quantityRequested;
    itemsContributing++;
  }

  if (itemsContributing === 0) {
    return {
      totalCost: null,
      totalSelling: null,
      totalMarginPercent: null,
      itemsContributing: 0,
      itemsTotal: items.length,
    };
  }

  const totalMarginPercent =
    totalSelling > 0
      ? Math.round(((totalSelling - totalCost) / totalSelling) * 1000) / 10
      : null;

  return {
    totalCost: Math.round(totalCost * 100) / 100,
    totalSelling: Math.round(totalSelling * 100) / 100,
    totalMarginPercent,
    itemsContributing,
    itemsTotal: items.length,
  };
}

export function OrderDetailClient({
  order,
  items,
  purchaseRequests,
  documentLines,
  currentUserId,
  currentUserRole,
  stockByCode,
  totals,
}: Props) {
  const t = useTranslations("common");
  const tOrders = useTranslations("orders");
  const tA11y = useTranslations("a11y");
  const isWorking = order.confirmationStatus === "WORKING";
  // stockByCode used by DecisionSection — forwarded per-item below.
  const isAdmin = currentUserRole === "ADMIN";
  const isCreator = currentUserId === order.createdById;
  // Investigation-complete lock: once Purchasing submits (or the order
  // has progressed even further), Sales can no longer edit/push/recheck
  // — the only remaining moves are Confirm or Dismiss. Confirm/Dismiss
  // are gated separately on `isWorking` only.
  const isInvestigationLocked =
    order.status === "PURCHASING_CONFIRMED" ||
    order.status === "PROPOSAL_SENT" ||
    order.status === "PROFORMA_ISSUED" ||
    order.status === "CLOSED";
  const canMutate = isWorking && !isInvestigationLocked && (isAdmin || isCreator);
  // TYPE 1 (Sales internal) notes stay editable until confirmationStatus
  // flips — investigation-complete lock does NOT apply to private notes.
  const canEditInternalNotes = isWorking && (isAdmin || isCreator);
  const canConfirmOrDismiss = isWorking && (isAdmin || isCreator);
  const showInvestigationCompleteBanner = isWorking && isInvestigationLocked;
  const canSeeInternalNotes =
    currentUserRole === "SALES" || currentUserRole === "ADMIN";

  // ── Live totals (Approach B — callback-based state lift) ─────────────
  // Each DecisionSection keeps its own internal state but calls
  // handleDecisionStateChange on every drafts/spInput change.
  // The parent accumulates these snapshots and recomputes order-level
  // totals via useMemo — no page refresh needed.
  const [itemLiveState, setItemLiveState] = useState<Map<string, ItemLiveSnapshot>>(
    () => new Map()
  );
  const handleDecisionStateChange = useCallback(
    (itemId: string, snapshot: ItemLiveSnapshot) => {
      setItemLiveState((prev) => {
        const next = new Map(prev);
        next.set(itemId, snapshot);
        return next;
      });
    },
    []
  );

  // Falls back to server-hydrated props when an item hasn't reported yet
  // (first render, before DecisionSection effects fire).
  const liveTotals = useMemo(() => {
    const itemsForTotals = items.map((item) => {
      const live = itemLiveState.get(item.id);
      return {
        id: item.id,
        quantityRequested: item.quantityRequested,
        sellingPrice: live !== undefined ? live.spInput : item.sellingPrice,
        allocations:
          live !== undefined
            ? live.completedAllocations
            : item.allocations.map((a) => ({ quantity: a.quantity, unitPrice: a.unitPrice })),
      };
    });
    return computeOrderTotals(itemsForTotals);
  }, [items, itemLiveState]);

  // Per-page-load banner dismissal (no persistence — comes back on refresh).
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const changedItems = useMemo(
    () =>
      items.filter(
        (i) => i.previousStatus !== null && i.previousStatus !== i.status
      ),
    [items]
  );

  // Selection state for the push UI. Keyed by item id.
  // Pre-select non-AVAILABLE unpushed items; Sales can manually check AVAILABLE ones too.
  const [selected, setSelected] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      items
        .filter((i) => i.status !== "AVAILABLE" && i.pushedToPurchasingAt === null)
        .map((i) => [i.id, true])
    )
  );
  const selectedItems = useMemo(
    () =>
      items.filter(
        (i) =>
          selected[i.id] &&
          i.pushedToPurchasingAt === null
      ),
    [items, selected]
  );
  const selectedCount = selectedItems.length;

  const isFirstPush =
    order.salesToPurchasingNote === null && order.pushFrozenAt === null;
  const [pushOpen, setPushOpen] = useState(false);

  const [confirmModal, setConfirmModal] =
    useState<ConfirmDismissAction | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [documentDialog, setDocumentDialog] =
    useState<"proposal" | "proforma" | null>(null);
  const [liveDocumentLines, setLiveDocumentLines] =
    useState<DocumentInitialLine[]>(documentLines);
  const [loadingLines, setLoadingLines] = useState(false);

  async function openDocumentDialog(type: "proposal" | "proforma") {
    setLoadingLines(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/selling-prices`);
      if (res.ok) {
        const data = (await res.json()) as {
          sellingPrices: Record<string, number | null>;
        };
        setLiveDocumentLines(
          items.map((item) => ({
            designation: `${item.productCode} — ${item.productName}`,
            quantite: item.quantityRequested,
            unitPrice: data.sellingPrices[item.id] ?? null,
          }))
        );
      }
    } catch {
      // fall back to server-hydrated lines on network error
    } finally {
      setLoadingLines(false);
    }
    setDocumentDialog(type);
  }

  // Document generation gate is intentionally broader than canMutate.
  // It stays open through CONFIRMED_BY_CLIENT (so Sales can still print
  // the Bon d'Achat or Pro-forma after the deal is signed) but closes
  // on DISMISSED. The order's other write paths (edit, push, recheck,
  // notes) remain locked by canMutate / isInvestigationLocked — only
  // the two generation buttons get this widened gate.
  const canGenerateDocuments =
    (order.confirmationStatus === "WORKING" ||
      order.confirmationStatus === "CONFIRMED_BY_CLIENT") &&
    (isAdmin || isCreator);

  const router = useRouter();
  const [rechecking, setRechecking] = useState(false);
  const [recheckError, setRecheckError] = useState<string | null>(null);

  async function handleRecheck() {
    setRecheckError(null);
    setRechecking(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/recheck-stock`, {
        method: "POST",
      });
      if (!res.ok) {
        let message = tOrders("recheckFailed");
        try {
          const data = (await res.json()) as { error?: string };
          if (data.error) message = data.error;
        } catch {
          // keep default
        }
        setRecheckError(message);
        setRechecking(false);
        return;
      }
      router.refresh();
      setRechecking(false);
    } catch (err) {
      console.error("Re-check failed:", err);
      setRecheckError(tOrders("networkErrorTryAgain"));
      setRechecking(false);
    }
  }

  const editableUnpushedItems: EditableItem[] = useMemo(
    () =>
      items
        .filter((i) => i.pushedToPurchasingAt === null)
        .map((i) => ({
          id: i.id,
          productCode: i.productCode,
          productName: i.productName,
          quantityRequested: String(i.quantityRequested),
          salesInternalNote: i.salesInternalNote ?? "",
        })),
    [items]
  );

  const editPushedItems: PushedItemSummary[] = useMemo(
    () =>
      items
        .filter((i) => i.pushedToPurchasingAt !== null)
        .map((i) => ({
          id: i.id,
          productCode: i.productCode,
          productName: i.productName,
          quantityRequested: i.quantityRequested,
          pushedToPurchasingAt: i.pushedToPurchasingAt!,
        })),
    [items]
  );

  const stockNotChecked = order.status === "DRAFT";
  // Only RESOLVED PRs carry actual investigation output. Cascade-closed PRs
  // (CONFIRMED_BY_SALES / DISMISSED_BY_SALES) also have investigationDoneAt
  // set as a generic "PR closed at" timestamp — those would render an empty
  // results card, so filter them out here.
  const investigationDonePR = purchaseRequests.find(
    (pr) => pr.status === "RESOLVED"
  );
  const pushModalItems: PushModalItem[] = selectedItems.map((i) => ({
    id: i.id,
    productCode: i.productCode,
    productName: i.productName,
  }));

  // Lookup for inline investigation sub-rows. Covers all PRs so pushed items
  // show "awaiting" while pending and results once submitted.
  // Later PRs override earlier ones for the same productCode (edge case).
  const prInvestigationByCode = useMemo(() => {
    const map = new Map<
      string,
      { item: DetailPRItem; investigationDone: boolean }
    >();
    for (const pr of purchaseRequests) {
      const investigationDone = pr.investigationDoneAt !== null;
      for (const it of pr.items) {
        map.set(it.productCode, { item: it, investigationDone });
      }
    }
    return map;
  }, [purchaseRequests]);

  return (
    <TooltipProvider>
      <div className="mx-auto max-w-[1600px] space-y-6 px-6 lg:px-12">
        {/* IMMUTABILITY HEADER */}
        {!isWorking && (
          <div className="rounded-md border bg-muted px-4 py-2 text-sm text-foreground">
            {tOrders("orderHasBeen")}{" "}
            <b>{order.confirmationStatus}</b>
            {order.confirmedAt && (
              <>
                {" "}
                {tOrders("onDatePrefix")}{" "}
                {new Date(order.confirmedAt).toLocaleString()}
              </>
            )}
            {order.confirmedByName && (
              <>
                {" "}
                {tOrders("byName")} {order.confirmedByName}
              </>
            )}
            .
          </div>
        )}

        {/* INVESTIGATION-COMPLETE BANNER */}
        {showInvestigationCompleteBanner && (
          <div className="rounded-md border border-violet-300 bg-violet-50 px-4 py-2 text-sm text-violet-900">
            {tOrders("investigationCompleteBanner")}
          </div>
        )}

        {/* SECTION 2 — CLIENT INFO CARD */}
        <Card>
          <CardHeader>
            <CardTitle>{tOrders("client")}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm md:grid-cols-2">
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                  {tOrders("name")}
                </dt>
                <dd className="mt-1 text-foreground">{order.clientName}</dd>
              </div>
              {order.clientEmail && (
                <div>
                  <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                    {tOrders("email")}
                  </dt>
                  <dd className="mt-1 text-foreground">{order.clientEmail}</dd>
                </div>
              )}
              {order.clientPhone && (
                <div>
                  <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                    {tOrders("phone")}
                  </dt>
                  <dd className="mt-1 text-foreground">{order.clientPhone}</dd>
                </div>
              )}
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                  {tOrders("createdBy")}
                </dt>
                <dd className="mt-1 text-foreground">{order.createdByName}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                  {tOrders("createdAt")}
                </dt>
                <dd className="mt-1 text-foreground">
                  {new Date(order.createdAt).toLocaleString()}
                </dd>
              </div>
            </dl>

            {canSeeInternalNotes && (
              <div className="mt-6 space-y-2 border-t pt-4">
                <Label>
                  {tOrders("internalNoteLabel")}
                </Label>
                <InlineNoteEditor
                  value={order.salesInternalNote}
                  editable={canEditInternalNotes}
                  ariaLabel={tA11y("orderSalesInternalNote")}
                  endpoint={`/api/orders/${order.id}/sales-note`}
                />
              </div>
            )}
          </CardContent>
        </Card>

        {/* SECTION 2.5 — SALES-TO-PURCHASING NOTE (public, frozen) */}
        {order.salesToPurchasingNote !== null && (
          <Card className="border-l-4 border-l-indigo-500 bg-indigo-50/40">
            <CardHeader>
              <CardTitle>{tOrders("noteToPurchasing")}</CardTitle>
              {order.pushFrozenAt && (
                <p className="text-xs text-muted-foreground">
                  {tOrders("frozenOn", {
                    date: new Date(order.pushFrozenAt).toLocaleString(),
                  })}
                </p>
              )}
            </CardHeader>
            <CardContent>
              <p className="whitespace-pre-wrap text-sm text-foreground">
                {order.salesToPurchasingNote}
              </p>
            </CardContent>
          </Card>
        )}

        {/* RE-CHECK STOCK BANNER (above items table) */}
        {changedItems.length > 0 && !bannerDismissed && (
          <div className="flex items-start justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <div>
              <b>{tOrders("stockChangedNotice")}</b>{" "}
              {tOrders("itemsHaveNewAvailability", {
                count: changedItems.length,
              })}
            </div>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setBannerDismissed(true)}
            >
              {tOrders("dismissBanner")}
            </Button>
          </div>
        )}

        {/* SECTION 3 — ITEMS TABLE */}
        <Card>
          <CardHeader>
            <CardTitle>{tOrders("itemsCount", { count: items.length })}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 px-4">
            {items.map((item) => {
              const itemStyle = itemStatusBadgeVariant(item.status);
              const isPushed = item.pushedToPurchasingAt !== null;
              const isSelectable =
                !isPushed &&
                !stockNotChecked;
              const lineTotal =
                item.unitPrice !== null && item.status === "AVAILABLE"
                  ? item.unitPrice * item.quantityRequested
                  : null;
              const showChanged =
                item.previousStatus !== null &&
                item.previousStatus !== item.status;
              const inv = isPushed
                ? prInvestigationByCode.get(item.productCode)
                : undefined;
              const invFoundStyle =
                inv?.investigationDone && inv.item.foundStatus
                  ? foundStatusBadgeVariant(inv.item.foundStatus)
                  : null;

              return (
                <div
                  key={item.id}
                  className="overflow-hidden rounded-[12px] border-[0.5px] bg-card"
                >
                  {/* HEADER ZONE */}
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b bg-card px-4 py-3">
                    <div className="flex items-start gap-3">
                      {canMutate && (
                        <div className="pt-0.5">
                          {isPushed ? (
                            <Tooltip>
                              <TooltipTrigger
                                render={
                                  <span className="inline-flex">
                                    <Badge
                                      variant="secondary"
                                      className="bg-slate-100 text-slate-600"
                                    >
                                      {tOrders("pushed")}
                                    </Badge>
                                  </span>
                                }
                              >
                                {tOrders("pushed")}
                              </TooltipTrigger>
                              <TooltipContent>
                                {tOrders("pushed")}{" "}
                                {new Date(
                                  item.pushedToPurchasingAt!
                                ).toLocaleString()}
                              </TooltipContent>
                            </Tooltip>
                          ) : isSelectable ? (
                            <Checkbox
                              checked={selected[item.id] ?? false}
                              onCheckedChange={(checked) =>
                                setSelected((prev) => ({
                                  ...prev,
                                  [item.id]: checked,
                                }))
                              }
                            />
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </div>
                      )}
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-primary">
                            {item.productCode}
                          </span>
                          <span className="font-medium text-foreground">
                            {item.productName}
                          </span>
                          {stockNotChecked ? (
                            <Badge
                              variant="secondary"
                              className="bg-slate-100 text-slate-600"
                            >
                              {tOrders("pending")}
                            </Badge>
                          ) : (
                            <Badge
                              variant={itemStyle.variant}
                              className={itemStyle.className}
                            >
                              {t(itemStatusLabelKey(item.status))}
                            </Badge>
                          )}
                          {showChanged && (
                            <Badge
                              variant="secondary"
                              className="bg-yellow-100 text-yellow-800"
                            >
                              {tOrders("changedFrom", {
                                status: item.previousStatus ?? "",
                              })}
                            </Badge>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {tOrders("itemMeta", {
                            requested: item.quantityRequested,
                            available: stockNotChecked
                              ? "—"
                              : item.quantityAvailable,
                            catalogPrice: formatDZD(item.unitPrice),
                          })}
                          {lineTotal !== null && (
                            <>
                              {" "}
                              ·{" "}
                              {tOrders("itemMetaLineTotal", {
                                lineTotal: formatDZD(lineTotal),
                              })}
                            </>
                          )}
                        </p>
                      </div>
                    </div>
                    {canSeeInternalNotes && (
                      <div className="w-full max-w-xs sm:w-64">
                        <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                          {tOrders("internalNote")}
                        </p>
                        <InlineNoteEditor
                          value={item.salesInternalNote}
                          editable={canEditInternalNotes}
                          ariaLabel={tA11y("internalNoteForProduct", { productCode: item.productCode })}
                          endpoint={`/api/orders/${order.id}/items/${item.id}/sales-note`}
                          rows={2}
                        />
                      </div>
                    )}
                  </div>

                  {/* INVESTIGATION ZONE */}
                  {isPushed && (
                    <div className="bg-accent px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {inv?.investigationDone ? (
                          invFoundStyle &&
                          inv.item.foundStatus && (
                            <Badge
                              variant={invFoundStyle.variant}
                              className={invFoundStyle.className}
                            >
                              {t(foundStatusLabelKey(inv.item.foundStatus))}
                            </Badge>
                          )
                        ) : (
                          <span className="text-xs italic text-muted-foreground">
                            {tOrders("pushedAwaitingInvestigation")}
                          </span>
                        )}
                      </div>
                      {inv?.item.purchasingNote && (
                        <p className="mt-2 text-xs text-foreground">
                          <span className="font-medium text-muted-foreground">
                            {tOrders("purchasingNoteLabel")}
                          </span>{" "}
                          {inv.item.purchasingNote}
                        </p>
                      )}
                      <p className="mt-3 text-[10px] font-semibold uppercase tracking-wide text-accent-foreground">
                        {tOrders("supplierOffers")}
                      </p>
                      {inv?.investigationDone ? (
                        inv.item.suppliers.length > 0 ? (
                          <div className="mt-2 space-y-1">
                            {inv.item.suppliers.map((s) => (
                              <div
                                key={s.id}
                                className="rounded border bg-card px-3 py-2"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-4">
                                  <span className="font-medium text-foreground">
                                    {s.supplierName}
                                  </span>
                                  <div className="grid grid-cols-3 gap-6">
                                    <div className="flex flex-col items-end">
                                      <span className="text-xs uppercase tracking-wide text-muted-foreground">
                                        {tOrders("price")}
                                      </span>
                                      <span className="text-sm font-semibold text-foreground">
                                        {formatDZD(s.confirmedPrice)}
                                      </span>
                                    </div>
                                    <div className="flex flex-col items-end">
                                      <span className="text-xs uppercase tracking-wide text-muted-foreground">
                                        {tOrders("qty")}
                                      </span>
                                      <span className="text-sm font-semibold text-foreground">
                                        {tOrders("units", { qty: s.confirmedQuantity })}
                                      </span>
                                    </div>
                                    <div className="flex flex-col items-end">
                                      <span className="text-xs uppercase tracking-wide text-muted-foreground">
                                        {tOrders("validUntil")}
                                      </span>
                                      <span className="text-sm font-semibold text-foreground">
                                        {formatDateISO(
                                          s.confirmedPriceValidUntil
                                        )}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                                {s.supplierNote && (
                                  <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">
                                    {s.supplierNote}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="mt-2 text-xs italic text-muted-foreground">
                            {tOrders("noSupplierRecorded")}
                          </p>
                        )
                      ) : (
                        <p className="mt-2 text-xs italic text-muted-foreground">
                          —
                        </p>
                      )}
                    </div>
                  )}

                  {/* DECISION ZONE */}
                  <div className="border-l-4 border-l-primary bg-card px-4 py-3">
                    <DecisionSection
                      orderId={order.id}
                      item={item}
                      isWorking={isWorking}
                      sourceOptions={buildSourceOptions(
                        item,
                        stockByCode,
                        prInvestigationByCode,
                        (qty) => tOrders("stockAvailable", { qty })
                      )}
                      onStateChange={handleDecisionStateChange}
                    />
                  </div>
                </div>
              );
            })}

            {/* ORDER TOTALS SUMMARY — rendered from liveTotals (client useMemo),
                which falls back to server-computed values on initial load and
                updates instantly as Sales edits allocations / selling prices. */}
            <div className="flex flex-col items-end gap-1 pb-2 pt-4 text-xs">
              <div className="flex items-center gap-6">
                <span className="uppercase tracking-wide text-muted-foreground">
                  {tOrders("totalCost")}
                </span>
                <span className="font-semibold tabular-nums text-foreground">
                  {liveTotals.totalCost !== null
                    ? formatDZD(liveTotals.totalCost)
                    : "—"}
                </span>
              </div>
              <div className="flex items-center gap-6">
                <span className="uppercase tracking-wide text-muted-foreground">
                  {tOrders("totalSelling")}
                </span>
                <span className="font-semibold tabular-nums text-foreground">
                  {liveTotals.totalSelling !== null
                    ? formatDZD(liveTotals.totalSelling)
                    : "—"}
                </span>
              </div>
              <div
                className={cn(
                  "flex items-center gap-6 border-t pt-1",
                  liveTotals.totalMarginPercent !== null
                    ? liveTotals.totalMarginPercent < 10
                      ? "text-red-600"
                      : "text-green-700"
                    : "text-muted-foreground"
                )}
              >
                <span className="uppercase tracking-wide">{tOrders("totalMargin")}</span>
                <span className="font-semibold tabular-nums">
                  {liveTotals.totalMarginPercent !== null
                    ? `${liveTotals.totalMarginPercent.toFixed(1)}%`
                    : "—"}
                </span>
              </div>
              <span className="text-muted-foreground">
                {tOrders("itemsContributingOf", {
                  contributing: liveTotals.itemsContributing,
                  total: liveTotals.itemsTotal,
                })}
              </span>
            </div>

          </CardContent>
        </Card>

        {/* SECTION 4 + 5 — PUSH UI + RE-CHECK BUTTON */}
        {canMutate && (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              onClick={() => setPushOpen(true)}
              disabled={selectedCount === 0}
            >
              {tOrders("pushSelectedItems")}
            </Button>
            <span className="text-sm text-muted-foreground">
              {tOrders("itemsSelected", { count: selectedCount })}
            </span>
            <Button
              variant="outline"
              onClick={handleRecheck}
              disabled={rechecking}
            >
              {rechecking ? tOrders("rechecking") : tOrders("recheckStock")}
            </Button>
            {recheckError && (
              <p className="text-xs text-red-600" role="alert">
                {recheckError}
              </p>
            )}
            <Button variant="outline" onClick={() => setEditOpen(true)}>
              {tOrders("editOrder")}
            </Button>
          </div>
        )}

        {/* SECTION 5.5 — DOCUMENT GENERATION */}
        {canGenerateDocuments && (
          <div className="flex flex-wrap items-center gap-3 border-t pt-4">
            <Button
              variant="outline"
              disabled={loadingLines}
              onClick={() => openDocumentDialog("proposal")}
            >
              {loadingLines ? t("loading") : tOrders("generatePurchaseVoucher")}
            </Button>
            <Button
              variant="outline"
              disabled={loadingLines}
              onClick={() => openDocumentDialog("proforma")}
            >
              {loadingLines ? t("loading") : tOrders("generateProformaInvoice")}
            </Button>
          </div>
        )}

        {/* SECTION 6 — CONFIRM / DISMISS */}
        {canConfirmOrDismiss && (
          <div className="flex flex-wrap items-center gap-3 border-t pt-4">
            <Button
              className="bg-emerald-600 text-white hover:bg-emerald-700"
              onClick={() => setConfirmModal("CONFIRM")}
            >
              {tOrders("markConfirmedByClient")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => setConfirmModal("DISMISS")}
            >
              {tOrders("dismissOrder")}
            </Button>
          </div>
        )}

        {/* PURCHASING ORDER NOTE — per-PR general note from Purchasing, shown once submitted */}
        {investigationDonePR?.purchasingOrderNote && (
          <div className="rounded-md border bg-muted p-3 text-sm">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              {tOrders("purchasingGeneralNote")}
            </p>
            <p className="mt-1 whitespace-pre-wrap text-foreground">
              {investigationDonePR.purchasingOrderNote}
            </p>
          </div>
        )}

        {/* MODALS */}
        <PushModal
          open={pushOpen}
          onOpenChange={setPushOpen}
          orderId={order.id}
          selectedItems={pushModalItems}
          isFirstPush={isFirstPush}
        />
        {confirmModal !== null && (
          <ConfirmDismissModal
            open={confirmModal !== null}
            onOpenChange={(open) => {
              if (!open) setConfirmModal(null);
            }}
            orderId={order.id}
            action={confirmModal}
          />
        )}

        {canMutate && (
          <EditOrderModal
            open={editOpen}
            onOpenChange={setEditOpen}
            orderId={order.id}
            initialUnpushedItems={editableUnpushedItems}
            pushedItems={editPushedItems}
          />
        )}

        {documentDialog !== null && (
          <CommercialDocumentDialog
            open={documentDialog !== null}
            onOpenChange={(open) => {
              if (!open) setDocumentDialog(null);
            }}
            orderId={order.id}
            documentType={documentDialog}
            initialClient={{
              name: order.clientName,
              phone: order.clientPhone,
              email: order.clientEmail,
            }}
            initialLines={liveDocumentLines}
            initialCompany={HYDEL_COMPANY}
          />
        )}
      </div>
    </TooltipProvider>
  );
}
