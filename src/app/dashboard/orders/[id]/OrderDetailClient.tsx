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

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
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
  itemStatusBadgeVariant,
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
    let message = "Failed to save note.";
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
        <p className="whitespace-pre-wrap text-sm text-slate-700">
          {value && value.length > 0 ? (
            value
          ) : (
            <span className="italic text-slate-400">No note</span>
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
            Edit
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
          Cancel
        </Button>
        <Button size="xs" onClick={handleSave} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </div>
  );
}

function buildSourceOptions(
  item: DetailItem,
  stockByCode: Record<string, StockSummary>,
  prInvestigationByCode: Map<string, { item: DetailPRItem; investigationDone: boolean }>
): SourceOption[] {
  const options: SourceOption[] = [];

  const stock = stockByCode[item.productCode];
  if (stock && stock.quantityInStock > 0) {
    options.push({
      value: "STOCK",
      label: `Stock (${stock.quantityInStock} available)`,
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

const PURCHASING_NOTE_MAX = 80;

function truncateNote(s: string | null | undefined): string {
  if (!s || s.trim().length === 0) return "—";
  return s.length > PURCHASING_NOTE_MAX
    ? s.slice(0, PURCHASING_NOTE_MAX) + "…"
    : s;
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
      <div className="mt-2 space-y-1 border-t pt-2">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
          Decision
        </p>
        <div className="flex items-center gap-2 text-xs text-slate-700">
          <span className="text-slate-500">Selling price:</span>
          <strong>{formatDZD(item.sellingPrice)}</strong>
        </div>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="text-left text-xs uppercase tracking-wide text-slate-500">
                Source
              </TableHead>
              <TableHead className="text-left text-xs uppercase tracking-wide text-slate-500">
                Quantity
              </TableHead>
              <TableHead className="text-left text-xs uppercase tracking-wide text-slate-500">
                Unit Price
              </TableHead>
              <TableHead></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {item.allocations.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={4}
                  className="py-2 text-xs italic text-slate-400"
                >
                  No sources allocated.
                </TableCell>
              </TableRow>
            ) : (
              item.allocations.map((a) => {
                const label =
                  a.sourceKind === "STOCK"
                    ? "Stock"
                    : (a.supplierName ?? "Supplier");
                return (
                  <TableRow
                    key={a.id}
                    className="border-b border-muted/30 hover:bg-transparent"
                  >
                    <TableCell className="py-2 text-xs font-medium text-slate-700">
                      {label}
                    </TableCell>
                    <TableCell className="py-2 text-xs text-slate-700">
                      {a.quantity}
                    </TableCell>
                    <TableCell className="py-2 text-xs font-semibold tabular-nums text-slate-700">
                      {formatDZD(a.unitPrice)}
                    </TableCell>
                    <TableCell className="py-2"></TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
        {item.allocations.length > 0 && (
          <>
            <div className="flex gap-6 border-t pt-1 text-xs text-slate-600">
              <span>
                Weighted per-unit:{" "}
                <strong>{formatDZD(roPerUnit)}</strong>
              </span>
              <span>
                Total: <strong>{formatDZD(roTotalPrice)}</strong>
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
                  Profit / unit:{" "}
                  <strong>{formatDZD(roProfit.profitPerUnit)}</strong>
                </span>
                <span>
                  Margin:{" "}
                  <strong>{roProfit.margin.toFixed(1)}%</strong>
                </span>
              </div>
            ) : (
              <div className="flex gap-6 border-t pt-1 text-xs text-slate-400">
                <span>Profit / unit: <strong>—</strong></span>
                <span>Margin: <strong>—</strong></span>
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
    <div className="mt-2 space-y-2 border-t pt-2">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
        Decision
      </p>

      {/* Selling price — autosave on blur; Enter key blurs to trigger save */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="whitespace-nowrap text-xs text-slate-600">
          Selling price (per unit)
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
          className="w-28 rounded border border-slate-200 px-2 py-1 text-right text-xs focus:outline-none focus:ring-1 focus:ring-slate-400 [appearance:textfield] [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none"
          aria-label="Selling price per unit"
          placeholder="0.00"
        />
      </div>

      {/* Allocation rows — unit price is read-only, auto-filled from source */}
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="text-left text-xs uppercase tracking-wide text-slate-500">
              Source
            </TableHead>
            <TableHead className="text-left text-xs uppercase tracking-wide text-slate-500">
              Quantity
            </TableHead>
            <TableHead className="text-left text-xs uppercase tracking-wide text-slate-500">
              Unit Price
            </TableHead>
            <TableHead></TableHead>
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
                  className="min-w-[160px] rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-slate-400"
                >
                  <option value="">— select source —</option>
                  {sourceOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </TableCell>
              <TableCell className="py-2">
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={d.quantity}
                  onChange={(e) => handleQtyChange(d._localId, e.target.value)}
                  className="w-16 rounded border border-slate-200 px-2 py-1 text-right text-xs focus:outline-none focus:ring-1 focus:ring-slate-400"
                  aria-label="Quantity"
                />
              </TableCell>
              <TableCell className="py-2">
                {/* Cost price — read-only, set by source picker */}
                <span className="w-28 text-right text-xs font-semibold tabular-nums text-slate-700">
                  {d.sourceKey ? formatDZD(d.unitPrice || null) : "—"}
                </span>
              </TableCell>
              <TableCell className="py-2">
                <button
                  type="button"
                  onClick={() => removeDraft(d._localId)}
                  className="px-1 text-slate-400 hover:text-red-500"
                  aria-label="Remove allocation row"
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
                    + Add source
                  </Button>
                </span>
              }
            />
            <TooltipContent>
              No sources available — push to Purchasing or wait for stock data.
            </TooltipContent>
          </Tooltip>
        ) : (
          <Button variant="outline" size="xs" onClick={addDraft}>
            + Add source
          </Button>
        )}
      </div>

      {/* Footer: cost numbers, then profit/margin after divider */}
      {drafts.length > 0 && (
        <div className="space-y-1 border-t pt-1 text-xs">
          <div className="flex gap-6 text-slate-600">
            <span>
              Weighted per-unit:{" "}
              <strong>{formatDZD(totals.perUnit)}</strong>
            </span>
            <span>
              Total: <strong>{formatDZD(totals.totalPrice)}</strong>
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
                Profit / unit:{" "}
                <strong>{formatDZD(profitDisplay.profitPerUnit)}</strong>
              </span>
              <span>
                Margin:{" "}
                <strong>{profitDisplay.margin.toFixed(1)}%</strong>
              </span>
            </div>
          ) : (
            <div className="flex gap-6 border-t pt-1 text-slate-400">
              <span>
                Profit / unit: <strong>—</strong>
              </span>
              <span>
                Margin: <strong>—</strong>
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
        let message = "Re-check failed.";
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
      setRecheckError("Network error. Try again.");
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
    quantityNeeded: i.quantityRequested - i.quantityAvailable,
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

  // Column count varies with role — needed for the investigation sub-row colSpan.
  const tableColCount =
    8 + (canMutate ? 1 : 0) + (canSeeInternalNotes ? 1 : 0);

  return (
    <TooltipProvider>
      <div className="space-y-6">
        {/* IMMUTABILITY HEADER */}
        {!isWorking && (
          <div className="rounded-md border border-slate-300 bg-slate-50 px-4 py-2 text-sm text-slate-700">
            This order has been{" "}
            <b>{order.confirmationStatus}</b>
            {order.confirmedAt && (
              <> on {new Date(order.confirmedAt).toLocaleString()}</>
            )}
            {order.confirmedByName && <> by {order.confirmedByName}</>}.
          </div>
        )}

        {/* INVESTIGATION-COMPLETE BANNER */}
        {showInvestigationCompleteBanner && (
          <div className="rounded-md border border-violet-300 bg-violet-50 px-4 py-2 text-sm text-violet-900">
            Investigation complete. Confirm the order or Dismiss it to proceed.
          </div>
        )}

        {/* SECTION 2 — CLIENT INFO CARD */}
        <Card>
          <CardHeader>
            <CardTitle>Client</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm md:grid-cols-2">
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-500">
                  Name
                </dt>
                <dd className="mt-1 text-slate-900">{order.clientName}</dd>
              </div>
              {order.clientEmail && (
                <div>
                  <dt className="text-xs uppercase tracking-wide text-slate-500">
                    Email
                  </dt>
                  <dd className="mt-1 text-slate-900">{order.clientEmail}</dd>
                </div>
              )}
              {order.clientPhone && (
                <div>
                  <dt className="text-xs uppercase tracking-wide text-slate-500">
                    Phone
                  </dt>
                  <dd className="mt-1 text-slate-900">{order.clientPhone}</dd>
                </div>
              )}
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-500">
                  Created by
                </dt>
                <dd className="mt-1 text-slate-900">{order.createdByName}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-500">
                  Created at
                </dt>
                <dd className="mt-1 text-slate-900">
                  {new Date(order.createdAt).toLocaleString()}
                </dd>
              </div>
            </dl>

            {canSeeInternalNotes && (
              <div className="mt-6 space-y-2 border-t pt-4">
                <Label>
                  Internal note (Sales-only — not visible to Purchasing)
                </Label>
                <InlineNoteEditor
                  value={order.salesInternalNote}
                  editable={canEditInternalNotes}
                  ariaLabel="Order sales internal note"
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
              <CardTitle>Note to Purchasing</CardTitle>
              {order.pushFrozenAt && (
                <p className="text-xs text-slate-500">
                  Frozen on {new Date(order.pushFrozenAt).toLocaleString()}
                </p>
              )}
            </CardHeader>
            <CardContent>
              <p className="whitespace-pre-wrap text-sm text-slate-800">
                {order.salesToPurchasingNote}
              </p>
            </CardContent>
          </Card>
        )}

        {/* RE-CHECK STOCK BANNER (above items table) */}
        {changedItems.length > 0 && !bannerDismissed && (
          <div className="flex items-start justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <div>
              <b>Stock has changed since the last check:</b>{" "}
              {changedItems.length} item(s) have new availability. Review the
              items marked &quot;Changed&quot;.
            </div>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setBannerDismissed(true)}
            >
              Dismiss
            </Button>
          </div>
        )}

        {/* SECTION 3 — ITEMS TABLE */}
        <Card>
          <CardHeader>
            <CardTitle>Items ({items.length})</CardTitle>
          </CardHeader>
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  {canMutate && <TableHead className="w-10 pl-4"></TableHead>}
                  <TableHead className={canMutate ? "" : "pl-4"}>
                    Code
                  </TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead className="text-right">Qty Req.</TableHead>
                  <TableHead className="text-right">Qty Avail.</TableHead>
                  <TableHead className="text-right">Unit Price</TableHead>
                  <TableHead className="text-right">Line Total</TableHead>
                  <TableHead>Status</TableHead>
                  {canSeeInternalNotes && (
                    <TableHead>Internal Note</TableHead>
                  )}
                  <TableHead>Purchasing&apos;s Note</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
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
                    <Fragment key={item.id}>
                    <TableRow>
                      {canMutate && (
                        <TableCell className="pl-4">
                          {isPushed ? (
                            <Tooltip>
                              <TooltipTrigger
                                render={
                                  <span className="inline-flex">
                                    <Badge
                                      variant="secondary"
                                      className="bg-slate-100 text-slate-600"
                                    >
                                      Pushed
                                    </Badge>
                                  </span>
                                }
                              >
                                Pushed
                              </TooltipTrigger>
                              <TooltipContent>
                                Pushed{" "}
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
                            <span className="text-slate-300">—</span>
                          )}
                        </TableCell>
                      )}
                      <TableCell
                        className={cn(
                          "font-mono text-xs text-slate-700",
                          !canMutate && "pl-4"
                        )}
                      >
                        {item.productCode}
                      </TableCell>
                      <TableCell className="font-medium">
                        {item.productName}
                      </TableCell>
                      <TableCell className="text-right">
                        {item.quantityRequested}
                      </TableCell>
                      <TableCell className="text-right">
                        {stockNotChecked ? "—" : item.quantityAvailable}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatDZD(item.unitPrice)}
                      </TableCell>
                      <TableCell className="text-right">
                        {lineTotal === null ? "" : formatDZD(lineTotal)}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1">
                          {stockNotChecked ? (
                            <Badge
                              variant="secondary"
                              className="bg-slate-100 text-slate-600"
                            >
                              Pending
                            </Badge>
                          ) : (
                            <Badge
                              variant={itemStyle.variant}
                              className={itemStyle.className}
                            >
                              {itemStyle.label}
                            </Badge>
                          )}
                          {showChanged && (
                            <Badge
                              variant="secondary"
                              className="bg-yellow-100 text-yellow-800"
                            >
                              Changed from {item.previousStatus}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      {canSeeInternalNotes && (
                        <TableCell className="max-w-xs">
                          <InlineNoteEditor
                            value={item.salesInternalNote}
                            editable={canEditInternalNotes}
                            ariaLabel={`Internal note for ${item.productCode}`}
                            endpoint={`/api/orders/${order.id}/items/${item.id}/sales-note`}
                            rows={2}
                          />
                        </TableCell>
                      )}
                      <TableCell className="max-w-xs">
                        {(() => {
                          const note = inv?.item?.purchasingNote;
                          const display = truncateNote(note);
                          const isTruncated =
                            !!note && note.length > PURCHASING_NOTE_MAX;
                          if (display === "—") {
                            return (
                              <span className="text-xs text-slate-400">—</span>
                            );
                          }
                          if (isTruncated) {
                            return (
                              <Tooltip>
                                <TooltipTrigger
                                  render={
                                    <span className="cursor-default text-xs text-slate-700">
                                      {display}
                                    </span>
                                  }
                                />
                                <TooltipContent className="max-w-sm">
                                  {note}
                                </TooltipContent>
                              </Tooltip>
                            );
                          }
                          return (
                            <span className="text-xs text-slate-700">
                              {display}
                            </span>
                          );
                        })()}
                      </TableCell>
                    </TableRow>
                    {isPushed && (
                      <TableRow className="hover:bg-transparent">
                        <TableCell
                          colSpan={tableColCount}
                          className="bg-slate-50/60 px-4 py-2"
                        >
                          {inv?.investigationDone ? (
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                {invFoundStyle && (
                                  <Badge
                                    variant={invFoundStyle.variant}
                                    className={invFoundStyle.className}
                                  >
                                    {invFoundStyle.label}
                                  </Badge>
                                )}
                                {inv.item.purchasingNote && (
                                  <span className="text-xs text-slate-700">
                                    <span className="font-medium text-slate-500">
                                      Purchasing note:
                                    </span>{" "}
                                    {inv.item.purchasingNote}
                                  </span>
                                )}
                              </div>
                              {inv.item.suppliers.length > 0 ? (
                                <div className="space-y-1">
                                  {inv.item.suppliers.map((s) => (
                                    <div
                                      key={s.id}
                                      className="rounded border border-slate-200 bg-white px-3 py-2"
                                    >
                                      <div className="flex flex-wrap items-center justify-between gap-4">
                                        <span className="font-medium text-slate-800">
                                          {s.supplierName}
                                        </span>
                                        <div className="grid grid-cols-3 gap-6">
                                          <div className="flex flex-col items-end">
                                            <span className="text-xs uppercase tracking-wide text-slate-500">
                                              Price
                                            </span>
                                            <span className="text-sm font-semibold text-slate-900">
                                              {formatDZD(s.confirmedPrice)}
                                            </span>
                                          </div>
                                          <div className="flex flex-col items-end">
                                            <span className="text-xs uppercase tracking-wide text-slate-500">
                                              Quantity
                                            </span>
                                            <span className="text-sm font-semibold text-slate-900">
                                              {s.confirmedQuantity} units
                                            </span>
                                          </div>
                                          <div className="flex flex-col items-end">
                                            <span className="text-xs uppercase tracking-wide text-slate-500">
                                              Valid until
                                            </span>
                                            <span className="text-sm font-semibold text-slate-900">
                                              {formatDateISO(s.confirmedPriceValidUntil)}
                                            </span>
                                          </div>
                                        </div>
                                      </div>
                                      {s.supplierNote && (
                                        <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">
                                          {s.supplierNote}
                                        </p>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-xs italic text-slate-400">
                                  No supplier recorded for this item.
                                </p>
                              )}
                            </div>
                          ) : (
                            <p className="text-xs italic text-slate-400">
                              Pushed · awaiting investigation
                            </p>
                          )}
                        </TableCell>
                      </TableRow>
                    )}
                    {/* F5.5 Decision sub-row — all items, all states */}
                    <TableRow className="hover:bg-transparent">
                      <TableCell
                        colSpan={tableColCount}
                        className="bg-slate-50/30 px-4 pb-3"
                      >
                        <DecisionSection
                          orderId={order.id}
                          item={item}
                          isWorking={isWorking}
                          sourceOptions={buildSourceOptions(
                            item,
                            stockByCode,
                            prInvestigationByCode
                          )}
                          onStateChange={handleDecisionStateChange}
                        />
                      </TableCell>
                    </TableRow>
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>

            {/* ORDER TOTALS SUMMARY — rendered from liveTotals (client useMemo),
                which falls back to server-computed values on initial load and
                updates instantly as Sales edits allocations / selling prices. */}
            <div className="flex flex-col items-end gap-1 px-6 pb-4 pt-4 text-xs">
              <div className="flex items-center gap-6">
                <span className="uppercase tracking-wide text-slate-500">
                  Total Cost
                </span>
                <span className="font-semibold tabular-nums text-slate-900">
                  {liveTotals.totalCost !== null
                    ? formatDZD(liveTotals.totalCost)
                    : "—"}
                </span>
              </div>
              <div className="flex items-center gap-6">
                <span className="uppercase tracking-wide text-slate-500">
                  Total Selling
                </span>
                <span className="font-semibold tabular-nums text-slate-900">
                  {liveTotals.totalSelling !== null
                    ? formatDZD(liveTotals.totalSelling)
                    : "—"}
                </span>
              </div>
              <div
                className={cn(
                  "flex items-center gap-6 border-t border-slate-200 pt-1",
                  liveTotals.totalMarginPercent !== null
                    ? liveTotals.totalMarginPercent < 10
                      ? "text-red-600"
                      : "text-green-700"
                    : "text-slate-400"
                )}
              >
                <span className="uppercase tracking-wide">Total Margin</span>
                <span className="font-semibold tabular-nums">
                  {liveTotals.totalMarginPercent !== null
                    ? `${liveTotals.totalMarginPercent.toFixed(1)}%`
                    : "—"}
                </span>
              </div>
              <span className="text-slate-400">
                ({liveTotals.itemsContributing} of {liveTotals.itemsTotal} items)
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
              Push Selected Items to Purchasing
            </Button>
            <span className="text-sm text-slate-600">
              {selectedCount} item{selectedCount === 1 ? "" : "s"} selected
            </span>
            <Button
              variant="outline"
              onClick={handleRecheck}
              disabled={rechecking}
            >
              {rechecking ? "Rechecking…" : "Re-check Stock"}
            </Button>
            {recheckError && (
              <p className="text-xs text-red-600" role="alert">
                {recheckError}
              </p>
            )}
            <Button variant="outline" onClick={() => setEditOpen(true)}>
              Edit Order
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
              {loadingLines ? "Loading…" : "Generate Purchase Voucher"}
            </Button>
            <Button
              variant="outline"
              disabled={loadingLines}
              onClick={() => openDocumentDialog("proforma")}
            >
              {loadingLines ? "Loading…" : "Generate Proforma Invoice"}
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
              Mark as Confirmed by Client
            </Button>
            <Button
              variant="destructive"
              onClick={() => setConfirmModal("DISMISS")}
            >
              Dismiss Order
            </Button>
          </div>
        )}

        {/* PURCHASING ORDER NOTE — per-PR general note from Purchasing, shown once submitted */}
        {investigationDonePR?.purchasingOrderNote && (
          <div className="rounded-md border bg-slate-50 p-3 text-sm">
            <p className="text-xs uppercase tracking-wide text-slate-500">
              Purchasing&apos;s general note
            </p>
            <p className="mt-1 whitespace-pre-wrap text-slate-800">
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
