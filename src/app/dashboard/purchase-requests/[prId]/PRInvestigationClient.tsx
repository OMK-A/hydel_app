// PRInvestigationClient — Purchasing's investigation form. The bulk
// of feature 3 (Procurement Investigation) lives here. Big file,
// roughly four sections:
//   - Header + per-order salesToPurchasingNote (read-only)
//   - Per-item form: foundStatus + per-item note + N suppliers, each
//     with confirmedPrice/Qty/DeliveryDays + per-supplier note
//   - "+ Add supplier" picker (SupplierPicker — calls
//     /api/suppliers/rank, renders top-N ranked suppliers)
//   - Submit confirmation modal → POST /api/purchase-requests/[id]/submit
// readOnly is true for terminal PR statuses or non-WORKING orders.
//
// STUDY-LATER: 1100+ lines deserves a split. Defer post-defense.
"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type {
  ItemFoundStatus,
  ItemStatus,
  OrderConfirmationStatus,
  PurchaseRequestStatus,
} from "@prisma/client";
import { ChevronsUpDownIcon, InfoIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { formatDZD } from "@/lib/format";
import { cn } from "@/lib/utils";

// ──────────────────────────────────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────────────────────────────────

export type DetailPRItemSupplier = {
  id: string;
  supplierId: string;
  supplierName: string;
  supplierContactEmail: string | null;
  supplierContactPhone: string | null;
  supplierPaymentFlexibilityScore: number;
  supplierAvailabilityScore: number;
  supplierCustomerServiceScore: number;
  confirmedPrice: number;
  confirmedQuantity: number;
  confirmedDeliveryDays: number | null;
  supplierNote: string | null;
};

export type DetailPRItem = {
  id: string;
  productCode: string;
  productName: string;
  quantityRequested: number;
  quantityNeeded: number;
  foundStatus: ItemFoundStatus | null;
  purchasingNote: string | null;
  itemStatus: ItemStatus | null;
  salesToPurchasingNote: string | null;
  suppliers: DetailPRItemSupplier[];
};

export type DetailOrderItem = {
  id: string;
  productCode: string;
  productName: string;
  quantityRequested: number;
  status: ItemStatus;
};

export type DetailOrderContext = {
  id: string;
  clientName: string;
  clientEmail: string | null;
  clientPhone: string | null;
  confirmationStatus: OrderConfirmationStatus;
  createdByName: string;
  salesToPurchasingNote: string | null;
  pushFrozenAt: string | null;
};

export type DetailPR = {
  id: string;
  status: PurchaseRequestStatus;
  purchasingOrderNote: string | null;
  investigationDoneAt: string | null;
  requestedByName: string;
  createdAt: string;
};

type Props = {
  pr: DetailPR;
  order: DetailOrderContext;
  items: DetailPRItem[];
  orderItems: DetailOrderItem[];
  readOnly: boolean;
};

// ──────────────────────────────────────────────────────────────────────────
// Local draft state shapes (strings for controlled inputs)
// ──────────────────────────────────────────────────────────────────────────

type SupplierMetadata = {
  contactEmail: string | null;
  contactPhone: string | null;
  paymentFlexibilityScore: number;
  availabilityScore: number;
  customerServiceScore: number;
};

type SupplierDraft = {
  // Local-only stable id to key the React list; the real id is assigned
  // server-side on submit.
  draftKey: string;
  supplierId: string;
  supplierName: string;
  // Static metadata about the supplier — display-only (used by the "i"
  // tooltip). Captured at pick time so we don't need to refetch on render.
  metadata: SupplierMetadata;
  confirmedPrice: string;
  confirmedQuantity: string;
  confirmedDeliveryDays: string;
  supplierNote: string;
};

type ItemDraft = {
  foundStatus: "" | ItemFoundStatus;
  purchasingNote: string;
  suppliers: SupplierDraft[];
};

function makeDraftKey() {
  return `s_${Math.random().toString(36).slice(2, 10)}_${Date.now()}`;
}

function initialItemDrafts(items: DetailPRItem[]): Record<string, ItemDraft> {
  const out: Record<string, ItemDraft> = {};
  for (const it of items) {
    out[it.id] = {
      foundStatus: it.foundStatus ?? "",
      purchasingNote: it.purchasingNote ?? "",
      suppliers: it.suppliers.map((s) => ({
        draftKey: s.id,
        supplierId: s.supplierId,
        supplierName: s.supplierName,
        metadata: {
          contactEmail: s.supplierContactEmail,
          contactPhone: s.supplierContactPhone,
          paymentFlexibilityScore: s.supplierPaymentFlexibilityScore,
          availabilityScore: s.supplierAvailabilityScore,
          customerServiceScore: s.supplierCustomerServiceScore,
        },
        confirmedPrice: String(s.confirmedPrice),
        confirmedQuantity: String(s.confirmedQuantity),
        confirmedDeliveryDays:
          s.confirmedDeliveryDays === null
            ? ""
            : String(s.confirmedDeliveryDays),
        supplierNote: s.supplierNote ?? "",
      })),
    };
  }
  return out;
}

// ──────────────────────────────────────────────────────────────────────────
// Component
// ──────────────────────────────────────────────────────────────────────────

export function PRInvestigationClient({
  pr,
  order,
  items,
  orderItems,
  readOnly,
}: Props) {
  const router = useRouter();

  const [purchasingOrderNote, setPurchasingOrderNote] = useState(
    pr.purchasingOrderNote ?? ""
  );
  const [itemDrafts, setItemDrafts] = useState<Record<string, ItemDraft>>(() =>
    initialItemDrafts(items)
  );

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // OrderItems that were NOT pushed (so not on the PR) — surface them as
  // read-only context so Purchasing can see the rest of the order.
  const unpushedOrderItems = useMemo(() => {
    const pushedCodes = new Set(items.map((i) => i.productCode));
    return orderItems.filter((o) => !pushedCodes.has(o.productCode));
  }, [items, orderItems]);

  function updateItem(itemId: string, patch: Partial<ItemDraft>) {
    setItemDrafts((prev) => ({
      ...prev,
      [itemId]: { ...prev[itemId], ...patch },
    }));
  }

  function addSupplier(itemId: string, picked: PickedSupplier) {
    setItemDrafts((prev) => {
      const item = prev[itemId];
      // Don't allow the same supplier twice on the same item — duplicates
      // would just race to be the most expensive offer.
      if (item.suppliers.some((s) => s.supplierId === picked.supplierId)) {
        return prev;
      }
      const newSupplier: SupplierDraft = {
        draftKey: makeDraftKey(),
        supplierId: picked.supplierId,
        supplierName: picked.supplierName,
        metadata: picked.metadata,
        confirmedPrice: String(picked.unitPrice),
        confirmedQuantity: "",
        // Delivery days deliberately left empty — Purchasing should
        // confirm the actual delivery commitment per investigation,
        // not rely on the catalog's nominal value.
        confirmedDeliveryDays: "",
        supplierNote: "",
      };
      return {
        ...prev,
        [itemId]: { ...item, suppliers: [...item.suppliers, newSupplier] },
      };
    });
  }

  function updateSupplier(
    itemId: string,
    draftKey: string,
    patch: Partial<SupplierDraft>
  ) {
    setItemDrafts((prev) => ({
      ...prev,
      [itemId]: {
        ...prev[itemId],
        suppliers: prev[itemId].suppliers.map((s) =>
          s.draftKey === draftKey ? { ...s, ...patch } : s
        ),
      },
    }));
  }

  function removeSupplier(itemId: string, draftKey: string) {
    setItemDrafts((prev) => ({
      ...prev,
      [itemId]: {
        ...prev[itemId],
        suppliers: prev[itemId].suppliers.filter((s) => s.draftKey !== draftKey),
      },
    }));
  }

  function validate(): string | null {
    for (const it of items) {
      const draft = itemDrafts[it.id];
      if (draft.foundStatus === "") {
        return `Set a found status for ${it.productCode}.`;
      }
      for (const s of draft.suppliers) {
        const price = Number(s.confirmedPrice);
        if (!Number.isFinite(price) || price <= 0) {
          return `Supplier "${s.supplierName}" on ${it.productCode}: price must be a positive number.`;
        }
        const qty = Number(s.confirmedQuantity);
        if (!Number.isInteger(qty) || qty <= 0) {
          return `Supplier "${s.supplierName}" on ${it.productCode}: quantity must be a positive integer.`;
        }
        if (s.confirmedDeliveryDays.trim() !== "") {
          const days = Number(s.confirmedDeliveryDays);
          if (!Number.isInteger(days) || days <= 0) {
            return `Supplier "${s.supplierName}" on ${it.productCode}: delivery days must be a positive integer (or empty).`;
          }
        }
      }
    }
    return null;
  }

  function buildPayload() {
    return {
      purchasingOrderNote:
        purchasingOrderNote.trim() === "" ? null : purchasingOrderNote,
      items: items.map((it) => {
        const draft = itemDrafts[it.id];
        return {
          itemId: it.id,
          foundStatus:
            draft.foundStatus === "" ? null : (draft.foundStatus as ItemFoundStatus),
          purchasingNote:
            draft.purchasingNote.trim() === "" ? null : draft.purchasingNote,
          suppliers: draft.suppliers.map((s) => ({
            supplierId: s.supplierId,
            confirmedPrice: Number(s.confirmedPrice),
            confirmedQuantity: Number(s.confirmedQuantity),
            confirmedDeliveryDays:
              s.confirmedDeliveryDays.trim() === ""
                ? null
                : Number(s.confirmedDeliveryDays),
            supplierNote:
              s.supplierNote.trim() === "" ? null : s.supplierNote,
          })),
        };
      }),
    };
  }

  async function handleSubmit() {
    const validationError = validate();
    if (validationError) {
      setSubmitError(validationError);
      setConfirmOpen(false);
      return;
    }
    setSubmitError(null);
    setSubmitting(true);
    const res = await fetch(
      `/api/purchase-requests/${pr.id}/submit`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload()),
      }
    );
    if (res.ok) {
      setSubmitting(false);
      setConfirmOpen(false);
      router.refresh();
      return;
    }
    let message = "Submit failed.";
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // keep default
    }
    setSubmitError(message);
    setSubmitting(false);
    setConfirmOpen(false);
  }

  return (
    <TooltipProvider>
    <div className="space-y-6">
      {/* SECTION A — Order context */}
      <Card>
        <CardHeader>
          <CardTitle>Order context</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm md:grid-cols-2">
            <div>
              <dt className="text-xs uppercase tracking-wide text-slate-500">
                Client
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
          </dl>
          {order.salesToPurchasingNote && (
            <div className="rounded-md border border-l-4 border-l-indigo-500 bg-indigo-50/40 p-3">
              <p className="text-xs uppercase tracking-wide text-slate-500">
                Note from Sales (frozen)
                {order.pushFrozenAt && (
                  <>
                    {" "}
                    · {new Date(order.pushFrozenAt).toLocaleString()}
                  </>
                )}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">
                {order.salesToPurchasingNote}
              </p>
            </div>
          )}
          {unpushedOrderItems.length > 0 && (
            <details className="rounded-md border bg-slate-50 p-3 text-sm">
              <summary className="cursor-pointer text-xs uppercase tracking-wide text-slate-500">
                Other items on the order ({unpushedOrderItems.length} not
                pushed)
              </summary>
              <ul className="mt-2 space-y-1">
                {unpushedOrderItems.map((i) => {
                  const itemStyle = itemStatusBadgeVariant(i.status);
                  return (
                    <li
                      key={i.id}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <span className="font-mono text-xs text-slate-600">
                        {i.productCode}
                      </span>
                      <span className="text-slate-800">{i.productName}</span>
                      <span className="text-xs text-slate-500">
                        qty {i.quantityRequested}
                      </span>
                      <Badge
                        variant={itemStyle.variant}
                        className={itemStyle.className}
                      >
                        {itemStyle.label}
                      </Badge>
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </CardContent>
      </Card>

      {/* READ-ONLY BANNER */}
      {readOnly && (
        <div className="rounded-md border border-slate-300 bg-slate-50 px-4 py-2 text-sm text-slate-700">
          This PR is closed (status: <b>{pr.status}</b>). Read-only.
        </div>
      )}

      {/* SECTION B — Per-item investigation cards */}
      <div className="space-y-4">
        {items.map((it) => (
          <ItemCard
            key={it.id}
            item={it}
            draft={itemDrafts[it.id]}
            onUpdateItem={(patch) => updateItem(it.id, patch)}
            onAddSupplier={(picked) => addSupplier(it.id, picked)}
            onUpdateSupplier={(draftKey, patch) =>
              updateSupplier(it.id, draftKey, patch)
            }
            onRemoveSupplier={(draftKey) => removeSupplier(it.id, draftKey)}
            readOnly={readOnly}
          />
        ))}
      </div>

      {/* SECTION C — Per-PR purchasing note */}
      <Card>
        <CardHeader>
          <CardTitle>Purchasing note about the order</CardTitle>
        </CardHeader>
        <CardContent>
          {readOnly ? (
            <p className="whitespace-pre-wrap text-sm text-slate-800">
              {purchasingOrderNote || (
                <span className="italic text-slate-400">No note</span>
              )}
            </p>
          ) : (
            <Textarea
              value={purchasingOrderNote}
              onChange={(e) => setPurchasingOrderNote(e.target.value)}
              rows={3}
              placeholder="Optional summary back to Sales about the whole order…"
            />
          )}
        </CardContent>
      </Card>

      {/* SECTION D — Submit */}
      {!readOnly && (
        <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-4">
          {submitError && (
            <p className="text-sm text-red-600" role="alert">
              {submitError}
            </p>
          )}
          <Button
            onClick={() => setConfirmOpen(true)}
            disabled={submitting}
          >
            {submitting ? "Submitting…" : "Submit Investigation"}
          </Button>
        </div>
      )}

      {/* CONFIRM SUBMIT MODAL */}
      <AlertDialog
        open={confirmOpen}
        onOpenChange={(next) => {
          if (submitting && !next) return;
          setConfirmOpen(next);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Submit investigation?</AlertDialogTitle>
            <AlertDialogDescription>
              Once submitted, the PR closes (status RESOLVED), all entries
              freeze, and Sales is notified. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmOpen(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
            >
              {submitting ? "Submitting…" : "Submit"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
    </TooltipProvider>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Per-item card
// ──────────────────────────────────────────────────────────────────────────

function ItemCard({
  item,
  draft,
  onUpdateItem,
  onAddSupplier,
  onUpdateSupplier,
  onRemoveSupplier,
  readOnly,
}: {
  item: DetailPRItem;
  draft: ItemDraft;
  onUpdateItem: (patch: Partial<ItemDraft>) => void;
  onAddSupplier: (picked: PickedSupplier) => void;
  onUpdateSupplier: (draftKey: string, patch: Partial<SupplierDraft>) => void;
  onRemoveSupplier: (draftKey: string) => void;
  readOnly: boolean;
}) {
  const itemStyle = item.itemStatus
    ? itemStatusBadgeVariant(item.itemStatus)
    : null;
  const fsStyle =
    draft.foundStatus !== ""
      ? foundStatusBadgeVariant(draft.foundStatus as ItemFoundStatus)
      : null;

  // Per-item subtotal across all suppliers, computed live from the
  // current draft. Read-only mode receives the same numbers because
  // the draft is initialized from the persisted values.
  const itemSubtotal = draft.suppliers.reduce((sum, s) => {
    const price = Number(s.confirmedPrice);
    const qty = Number(s.confirmedQuantity);
    if (!Number.isFinite(price) || !Number.isFinite(qty)) return sum;
    return sum + price * qty;
  }, 0);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-xl font-semibold">
              <span className="font-mono text-sm text-slate-500">
                {item.productCode}
              </span>{" "}
              <span>{item.productName}</span>
            </CardTitle>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="rounded-md bg-slate-100 px-2 py-1 text-slate-700">
                Total ordered:{" "}
                <span className="font-semibold text-slate-900">
                  {item.quantityRequested}
                </span>
              </span>
              <span className="rounded-md bg-amber-100 px-2 py-1 text-amber-900">
                To source:{" "}
                <span className="font-semibold">{item.quantityNeeded}</span>
              </span>
            </div>
          </div>
          {itemStyle && (
            <Badge variant={itemStyle.variant} className={itemStyle.className}>
              {itemStyle.label}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {item.salesToPurchasingNote && (
          <div className="rounded-md border border-l-4 border-l-indigo-500 bg-indigo-50/40 p-3">
            <p className="text-xs uppercase tracking-wide text-slate-500">
              Note from Sales (frozen)
            </p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">
              {item.salesToPurchasingNote}
            </p>
          </div>
        )}

        {/* foundStatus + purchasingNote */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor={`fs-${item.id}`}>Found status *</Label>
            {readOnly ? (
              <div>
                {fsStyle ? (
                  <Badge variant={fsStyle.variant} className={fsStyle.className}>
                    {fsStyle.label}
                  </Badge>
                ) : (
                  <span className="italic text-slate-400">—</span>
                )}
              </div>
            ) : (
              <select
                id={`fs-${item.id}`}
                value={draft.foundStatus}
                onChange={(e) =>
                  onUpdateItem({
                    foundStatus: e.target.value as ItemDraft["foundStatus"],
                  })
                }
                className={cn(
                  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm outline-none",
                  "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                )}
              >
                <option value="">— pick one —</option>
                <option value="FOUND">Found</option>
                <option value="NOT_FOUND">Not found</option>
                <option value="PARTIAL">Partial</option>
              </select>
            )}
          </div>
          <div className="space-y-1 md:col-span-2">
            <Label htmlFor={`pn-${item.id}`}>Note to Sales (per item)</Label>
            {readOnly ? (
              <p className="whitespace-pre-wrap text-sm text-slate-800">
                {draft.purchasingNote || (
                  <span className="italic text-slate-400">No note</span>
                )}
              </p>
            ) : (
              <Textarea
                id={`pn-${item.id}`}
                value={draft.purchasingNote}
                onChange={(e) =>
                  onUpdateItem({ purchasingNote: e.target.value })
                }
                rows={2}
                placeholder="Optional context Sales should know…"
              />
            )}
          </div>
        </div>

        {/* Suppliers list */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-800">
              Suppliers ({draft.suppliers.length})
            </h3>
            {!readOnly && (
              <SupplierPicker
                productCode={item.productCode}
                excludedSupplierIds={draft.suppliers.map((s) => s.supplierId)}
                onPick={onAddSupplier}
              />
            )}
          </div>

          {draft.suppliers.length === 0 ? (
            <p className="rounded-md border border-dashed bg-slate-50 p-3 text-sm italic text-slate-500">
              No suppliers added.
              {!readOnly && (
                <> Use &quot;+ Add supplier&quot; to record an offer.</>
              )}
            </p>
          ) : (
            <div className="space-y-3">
              {draft.suppliers.map((s) => {
                const rowPrice = Number(s.confirmedPrice);
                const rowQty = Number(s.confirmedQuantity);
                const rowTotal =
                  Number.isFinite(rowPrice) && Number.isFinite(rowQty)
                    ? rowPrice * rowQty
                    : 0;
                return (
                <div
                  key={s.draftKey}
                  className="rounded-md border bg-slate-50 p-3"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-slate-800">
                        {s.supplierName}
                      </span>
                      <SupplierInfoTooltip
                        supplierName={s.supplierName}
                        metadata={s.metadata}
                      />
                    </div>
                    {!readOnly && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onRemoveSupplier(s.draftKey)}
                        className="text-red-600 hover:bg-red-50 hover:text-red-700"
                      >
                        Remove
                      </Button>
                    )}
                  </div>

                  {readOnly ? (
                    <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-sm md:grid-cols-4">
                      <div>
                        <dt className="text-xs uppercase text-slate-500">
                          Unit price (DZD)
                        </dt>
                        <dd>{formatDZD(Number(s.confirmedPrice))}</dd>
                      </div>
                      <div>
                        <dt className="text-xs uppercase text-slate-500">
                          Confirmed qty
                        </dt>
                        <dd>{s.confirmedQuantity}</dd>
                      </div>
                      <div>
                        <dt className="text-xs uppercase text-slate-500">
                          Delivery (days)
                        </dt>
                        <dd>{s.confirmedDeliveryDays || "—"}</dd>
                      </div>
                      <div>
                        <dt className="text-xs uppercase text-slate-500">
                          Total (DZD)
                        </dt>
                        <dd className="font-semibold">
                          {formatDZD(rowTotal)}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-12">
                      <div className="space-y-1 md:col-span-3">
                        <Label htmlFor={`p-${s.draftKey}`}>
                          Unit price (DZD)
                        </Label>
                        <Input
                          id={`p-${s.draftKey}`}
                          type="number"
                          step={0.01}
                          min={0}
                          value={s.confirmedPrice}
                          onChange={(e) =>
                            onUpdateSupplier(s.draftKey, {
                              confirmedPrice: e.target.value,
                            })
                          }
                        />
                      </div>
                      <div className="space-y-1 md:col-span-3">
                        <Label htmlFor={`q-${s.draftKey}`}>
                          Confirmed qty
                        </Label>
                        <Input
                          id={`q-${s.draftKey}`}
                          type="number"
                          step={1}
                          min={1}
                          value={s.confirmedQuantity}
                          onChange={(e) =>
                            onUpdateSupplier(s.draftKey, {
                              confirmedQuantity: e.target.value,
                            })
                          }
                        />
                      </div>
                      <div className="space-y-1 md:col-span-3">
                        <Label htmlFor={`d-${s.draftKey}`}>
                          Delivery (days)
                        </Label>
                        <Input
                          id={`d-${s.draftKey}`}
                          type="number"
                          step={1}
                          min={1}
                          value={s.confirmedDeliveryDays}
                          onChange={(e) =>
                            onUpdateSupplier(s.draftKey, {
                              confirmedDeliveryDays: e.target.value,
                            })
                          }
                          placeholder="optional"
                        />
                      </div>
                      <div className="space-y-1 md:col-span-3">
                        <Label>Total (DZD)</Label>
                        <div className="flex h-8 items-center rounded-lg border border-input bg-slate-100 px-2.5 text-sm font-semibold text-slate-800">
                          {formatDZD(rowTotal)}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="mt-3 space-y-1">
                    <Label htmlFor={`sn-${s.draftKey}`}>
                      Note about this supplier
                    </Label>
                    {readOnly ? (
                      <p className="whitespace-pre-wrap text-sm text-slate-800">
                        {s.supplierNote || (
                          <span className="italic text-slate-400">No note</span>
                        )}
                      </p>
                    ) : (
                      <Textarea
                        id={`sn-${s.draftKey}`}
                        rows={2}
                        value={s.supplierNote}
                        onChange={(e) =>
                          onUpdateSupplier(s.draftKey, {
                            supplierNote: e.target.value,
                          })
                        }
                      />
                    )}
                  </div>
                </div>
                );
              })}

              <div className="flex items-center justify-end gap-2 border-t pt-2 text-sm">
                <span className="uppercase tracking-wide text-slate-500">
                  Item subtotal:
                </span>
                <span className="text-base font-semibold text-slate-900">
                  {formatDZD(itemSubtotal)}
                </span>
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Supplier "i" popover — shows scores + contact info
// ──────────────────────────────────────────────────────────────────────────

function SupplierInfoTooltip({
  supplierName,
  metadata,
}: {
  supplierName: string;
  metadata: SupplierMetadata;
}) {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={`Supplier info for ${supplierName}`}
            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200 hover:text-slate-700"
          >
            <InfoIcon className="size-4" />
          </button>
        }
      />
      <PopoverContent className="w-72 text-sm" side="top" align="start">
        <div className="space-y-2">
          <div className="text-base font-semibold">{supplierName}</div>

          {(metadata.contactEmail || metadata.contactPhone) && (
            <div className="space-y-1 border-b pb-2 text-muted-foreground">
              {metadata.contactEmail && (
                <div className="break-all">📧 {metadata.contactEmail}</div>
              )}
              {metadata.contactPhone && <div>📞 {metadata.contactPhone}</div>}
            </div>
          )}

          <div className="space-y-1">
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Scores
            </div>
            <div className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
              <span>Payment flexibility</span>
              <span className="font-mono font-medium">
                {metadata.paymentFlexibilityScore.toFixed(1)} / 5
              </span>

              <span>Availability</span>
              <span className="font-mono font-medium">
                {metadata.availabilityScore.toFixed(1)} / 5
              </span>

              <span>Customer service</span>
              <span className="font-mono font-medium">
                {metadata.customerServiceScore.toFixed(1)} / 5
              </span>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Supplier picker (uses /api/suppliers/rank)
// ──────────────────────────────────────────────────────────────────────────

type RankedSupplier = {
  supplierId: string;
  supplierName: string;
  supplierContactEmail: string | null;
  supplierContactPhone: string | null;
  supplierProductId: string;
  productCode: string;
  productName: string;
  unitPrice: number;
  deliveryTimeDays: number;
  paymentFlexibilityScore: number;
  availabilityScore: number;
  customerServiceScore: number;
  rawScore: number;
  rank: number;
};

type PickedSupplier = {
  supplierId: string;
  supplierName: string;
  unitPrice: number;
  metadata: SupplierMetadata;
};

function SupplierPicker({
  productCode,
  excludedSupplierIds,
  onPick,
}: {
  productCode: string;
  excludedSupplierIds: string[];
  onPick: (picked: PickedSupplier) => void;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<RankedSupplier[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Fetch on open. The ranking is keyed to productCode and weights are
  // stable, so re-opening doesn't need a refetch within a session — but
  // we refetch each open to pick up edits to the supplier table during
  // a long investigation.
  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError(null);
    fetch(
      `/api/suppliers/rank?productCode=${encodeURIComponent(productCode)}`
    )
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Search failed (${res.status})`);
        }
        return (await res.json()) as RankedSupplier[];
      })
      .then((data) => {
        setResults(data);
        setLoading(false);
      })
      .catch((err: Error) => {
        setError(err.message);
        setResults([]);
        setLoading(false);
      });
  }, [open, productCode]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const eligible = results.filter(
      (r) => !excludedSupplierIds.includes(r.supplierId)
    );
    if (q.length === 0) return eligible;
    return eligible.filter((r) => r.supplierName.toLowerCase().includes(q));
  }, [results, excludedSupplierIds, query]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button variant="outline" size="sm">
            <ChevronsUpDownIcon className="mr-1 size-3.5" />
            + Add supplier
          </Button>
        }
      />
      <PopoverContent
        align="end"
        sideOffset={4}
        className="w-[28rem] p-0"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Search suppliers offering this product…"
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            {loading && (
              <div className="px-3 py-2 text-xs text-muted-foreground">
                Loading ranked suppliers…
              </div>
            )}
            {!loading && error && (
              <div className="px-3 py-2 text-xs text-red-600">{error}</div>
            )}
            {!loading && !error && filtered.length === 0 && (
              <CommandEmpty>
                {results.length === 0
                  ? "No suppliers offer this product yet."
                  : "All ranked suppliers already added."}
              </CommandEmpty>
            )}
            {filtered.map((r) => (
              <CommandItem
                key={r.supplierId}
                value={r.supplierId}
                onSelect={() => {
                  onPick({
                    supplierId: r.supplierId,
                    supplierName: r.supplierName,
                    unitPrice: r.unitPrice,
                    metadata: {
                      contactEmail: r.supplierContactEmail,
                      contactPhone: r.supplierContactPhone,
                      paymentFlexibilityScore: r.paymentFlexibilityScore,
                      availabilityScore: r.availabilityScore,
                      customerServiceScore: r.customerServiceScore,
                    },
                  });
                  setOpen(false);
                  setQuery("");
                }}
                className="flex items-center justify-between gap-3"
              >
                <span className="truncate">
                  <span className="font-mono text-xs text-muted-foreground">
                    #{r.rank}
                  </span>{" "}
                  — <span>{r.supplierName}</span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatDZD(r.unitPrice)} · score{" "}
                  {r.rawScore.toFixed(2)}
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
