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
import { useTranslations } from "next-intl";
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
  foundStatusLabelKey,
  itemStatusBadgeVariant,
  itemStatusLabelKey,
} from "@/lib/order-status";
import { formatDZD, formatDateISO } from "@/lib/format";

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
  supplierWorkedWithBefore: boolean;
  confirmedPrice: number;
  confirmedQuantity: number;
  confirmedPriceValidUntil: string | null;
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
  workedWithBefore: boolean;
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
  confirmedPriceValidUntil: string;
  supplierNote: string;
};

type ItemDraft = {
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
          workedWithBefore: s.supplierWorkedWithBefore,
        },
        confirmedPrice: String(s.confirmedPrice),
        confirmedQuantity: String(s.confirmedQuantity),
        confirmedPriceValidUntil: s.confirmedPriceValidUntil
          ? s.confirmedPriceValidUntil.slice(0, 10)
          : "",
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
  const t = useTranslations("common");
  const tInv = useTranslations("investigation");
  const tOrders = useTranslations("orders");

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
        confirmedPriceValidUntil: "",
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
      for (const s of draft.suppliers) {
        const price = Number(s.confirmedPrice);
        if (!Number.isFinite(price) || price <= 0) {
          return tInv("priceMustBePositive", {
            supplierName: s.supplierName,
            productCode: it.productCode,
          });
        }
        const qty = Number(s.confirmedQuantity);
        if (!Number.isInteger(qty) || qty <= 0) {
          return tInv("quantityMustBePositiveInt", {
            supplierName: s.supplierName,
            productCode: it.productCode,
          });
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
          purchaseRequestItemId: it.id,
          purchasingNote:
            draft.purchasingNote.trim() === "" ? null : draft.purchasingNote,
          suppliers: draft.suppliers.map((s) => ({
            supplierId: s.supplierId,
            confirmedPrice: Number(s.confirmedPrice),
            confirmedQuantity: Number(s.confirmedQuantity),
            confirmedPriceValidUntil:
              s.confirmedPriceValidUntil.trim() === ""
                ? null
                : s.confirmedPriceValidUntil,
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
    let message = tInv("submitFailed");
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
    <div className="mx-auto max-w-[1600px] space-y-6 px-6 lg:px-12">
      {/* SECTION A — Order context */}
      <Card>
        <CardHeader>
          <CardTitle>{tInv("orderContext")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm md:grid-cols-2">
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                {tOrders("client")}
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
          </dl>
          {order.salesToPurchasingNote && (
            <div className="rounded-md border border-l-4 border-l-indigo-500 bg-indigo-50/40 p-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                {tInv("noteFromSalesFrozen")}
                {order.pushFrozenAt && (
                  <>
                    {" "}
                    · {new Date(order.pushFrozenAt).toLocaleString()}
                  </>
                )}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">
                {order.salesToPurchasingNote}
              </p>
            </div>
          )}
          {unpushedOrderItems.length > 0 && (
            <details className="rounded-md border bg-muted p-3 text-sm">
              <summary className="cursor-pointer text-xs uppercase tracking-wide text-muted-foreground">
                {tInv("otherItemsOnOrder", {
                  count: unpushedOrderItems.length,
                })}
              </summary>
              <ul className="mt-2 space-y-1">
                {unpushedOrderItems.map((i) => {
                  const itemStyle = itemStatusBadgeVariant(i.status);
                  return (
                    <li
                      key={i.id}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <span className="font-mono text-xs text-muted-foreground">
                        {i.productCode}
                      </span>
                      <span className="text-foreground">{i.productName}</span>
                      <span className="text-xs text-muted-foreground">
                        {tInv("qtyInline")} {i.quantityRequested}
                      </span>
                      <Badge
                        variant={itemStyle.variant}
                        className={itemStyle.className}
                      >
                        {t(itemStatusLabelKey(i.status))}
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
        <div className="rounded-md border bg-muted px-4 py-2 text-sm text-foreground">
          {tInv("prClosedPrefix")} <b>{pr.status}</b>
          {tInv("prClosedSuffix")}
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
      {readOnly ? (
        purchasingOrderNote && (
          <Card>
            <CardHeader>
              <CardTitle>{tInv("purchasingNoteAboutOrder")}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="whitespace-pre-wrap text-sm text-foreground">
                {purchasingOrderNote}
              </p>
            </CardContent>
          </Card>
        )
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{tInv("purchasingNoteAboutOrder")}</CardTitle>
          </CardHeader>
          <CardContent>
            <Textarea
              value={purchasingOrderNote}
              onChange={(e) => setPurchasingOrderNote(e.target.value)}
              rows={3}
              placeholder={tInv("orderNotePlaceholder")}
            />
          </CardContent>
        </Card>
      )}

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
            {submitting ? tInv("submitting") : tInv("submitInvestigation")}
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
            <AlertDialogTitle>{tInv("submitConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tInv("submitConfirmDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmOpen(false)}
              disabled={submitting}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
            >
              {submitting ? tInv("submitting") : tInv("submit")}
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
  const t = useTranslations("common");
  const tInv = useTranslations("investigation");
  const itemStyle = item.itemStatus
    ? itemStatusBadgeVariant(item.itemStatus)
    : null;
  // foundStatus is auto-computed on submit; only display it in read-only mode.
  const fsStyle =
    readOnly && item.foundStatus
      ? foundStatusBadgeVariant(item.foundStatus)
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
              <span className="font-mono text-sm text-muted-foreground">
                {item.productCode}
              </span>{" "}
              <span>{item.productName}</span>
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              {tInv("orderedToSource", {
                ordered: item.quantityRequested,
                toSource: item.quantityNeeded,
              })}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {fsStyle && item.foundStatus && (
              <Badge variant={fsStyle.variant} className={fsStyle.className}>
                {t(foundStatusLabelKey(item.foundStatus))}
              </Badge>
            )}
            {itemStyle && item.itemStatus && (
              <Badge variant={itemStyle.variant} className={itemStyle.className}>
                {t(itemStatusLabelKey(item.itemStatus))}
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {item.salesToPurchasingNote && (
          <div className="rounded-md border border-l-4 border-l-indigo-500 bg-indigo-50/40 p-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              {tInv("noteFromSalesFrozen")}
            </p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">
              {item.salesToPurchasingNote}
            </p>
          </div>
        )}

        {/* purchasingNote — foundStatus is auto-computed on submit */}
        {readOnly ? (
          draft.purchasingNote && (
            <div className="space-y-1">
              <Label>{tInv("noteToSalesPerItem")}</Label>
              <p className="whitespace-pre-wrap text-sm text-foreground">
                {draft.purchasingNote}
              </p>
            </div>
          )
        ) : (
          <div className="space-y-1">
            <Label htmlFor={`pn-${item.id}`}>{tInv("noteToSalesPerItem")}</Label>
            <Textarea
              id={`pn-${item.id}`}
              value={draft.purchasingNote}
              onChange={(e) =>
                onUpdateItem({ purchasingNote: e.target.value })
              }
              rows={2}
              placeholder={tInv("itemNotePlaceholder")}
            />
          </div>
        )}

        {/* Suppliers list */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">
              {tInv("suppliersCount", { count: draft.suppliers.length })}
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
            <p className="rounded-md border border-dashed bg-muted p-3 text-sm italic text-muted-foreground">
              {tInv("noSuppliersAdded")}
              {!readOnly && <> {tInv("useAddSupplierHint")}</>}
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
                  className="rounded-md border bg-muted p-3"
                >
                  {readOnly ? (
                    <div className="grid grid-cols-2 items-center gap-x-4 gap-y-2 text-sm sm:grid-cols-5 sm:gap-x-6">
                      <div className="col-span-2 flex items-center gap-2 sm:col-span-1">
                        <span className="font-medium text-primary">
                          {s.supplierName}
                        </span>
                        <SupplierInfoTooltip
                          supplierName={s.supplierName}
                          metadata={s.metadata}
                        />
                      </div>
                      <div className="text-right">
                        <p className="text-xs uppercase text-accent-foreground">
                          {tInv("unitPriceDZD")}
                        </p>
                        <p className="text-foreground">
                          {formatDZD(Number(s.confirmedPrice))}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs uppercase text-accent-foreground">
                          {tInv("confirmedQty")}
                        </p>
                        <p className="text-foreground">{s.confirmedQuantity}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs uppercase text-accent-foreground">
                          {tInv("priceValidUntil")}
                        </p>
                        <p className="text-foreground">
                          {formatDateISO(s.confirmedPriceValidUntil)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs uppercase text-accent-foreground">
                          {tInv("totalDZD")}
                        </p>
                        <p className="font-semibold text-foreground">
                          {formatDZD(rowTotal)}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-primary">
                          {s.supplierName}
                        </span>
                        <SupplierInfoTooltip
                          supplierName={s.supplierName}
                          metadata={s.metadata}
                        />
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onRemoveSupplier(s.draftKey)}
                        className="text-red-600 hover:bg-red-50 hover:text-red-700"
                      >
                        {tInv("remove")}
                      </Button>
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-12">
                      <div className="space-y-1 md:col-span-3">
                        <Label htmlFor={`p-${s.draftKey}`}>
                          {tInv("unitPriceDZD")}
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
                          className="text-right"
                        />
                      </div>
                      <div className="space-y-1 md:col-span-3">
                        <Label htmlFor={`q-${s.draftKey}`}>
                          {tInv("confirmedQty")}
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
                          className="text-right"
                        />
                      </div>
                      <div className="space-y-1 md:col-span-3">
                        <Label htmlFor={`d-${s.draftKey}`}>
                          {tInv("priceValidUntil")}
                        </Label>
                        <Input
                          id={`d-${s.draftKey}`}
                          type="date"
                          value={s.confirmedPriceValidUntil}
                          onChange={(e) =>
                            onUpdateSupplier(s.draftKey, {
                              confirmedPriceValidUntil: e.target.value,
                            })
                          }
                        />
                      </div>
                      <div className="space-y-1 md:col-span-3">
                        <Label>{tInv("totalDZD")}</Label>
                        <div className="flex h-8 items-center justify-end rounded-lg border border-input bg-muted px-2.5 text-sm font-semibold text-foreground">
                          {formatDZD(rowTotal)}
                        </div>
                      </div>
                    </div>
                    </>
                  )}

                  {readOnly ? (
                    s.supplierNote && (
                      <div className="mt-3 space-y-1">
                        <Label>{tInv("noteAboutSupplier")}</Label>
                        <p className="whitespace-pre-wrap text-sm text-foreground">
                          {s.supplierNote}
                        </p>
                      </div>
                    )
                  ) : (
                    <div className="mt-3 space-y-1">
                      <Label htmlFor={`sn-${s.draftKey}`}>
                        {tInv("noteAboutSupplier")}
                      </Label>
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
                    </div>
                  )}
                </div>
                );
              })}

              <div className="flex items-center justify-end gap-2 border-t pt-2 text-sm">
                <span className="uppercase tracking-wide text-muted-foreground">
                  {tInv("itemSubtotalLabel")}
                </span>
                <span className="text-lg font-semibold text-foreground">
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
  const tInv = useTranslations("investigation");
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={tInv("supplierInfoAriaLabel", { name: supplierName })}
            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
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
              {tInv("scores")}
            </div>
            <div className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
              <span>{tInv("paymentFlexibility")}</span>
              <span className="font-mono font-medium">
                {metadata.paymentFlexibilityScore.toFixed(1)} / 5
              </span>

              <span>{tInv("availability")}</span>
              <span className="font-mono font-medium">
                {metadata.availabilityScore.toFixed(1)} / 5
              </span>

              <span>{tInv("customerService")}</span>
              <span className="font-mono font-medium">
                {metadata.customerServiceScore.toFixed(1)} / 5
              </span>
            </div>
          </div>

          <div className="text-sm">
            <span className="font-medium">{tInv("workedWithBefore")}</span>{' '}
            {metadata.workedWithBefore ? tInv("yes") : tInv("no")}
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
  workedWithBefore: boolean;
  priceDate: string | null;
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
  const tInv = useTranslations("investigation");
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
          throw new Error(tInv("searchFailed", { status: res.status }));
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
            {tInv("addSupplier")}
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
            placeholder={tInv("searchSuppliersPlaceholder")}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            {loading && (
              <div className="px-3 py-2 text-xs text-muted-foreground">
                {tInv("loadingRankedSuppliers")}
              </div>
            )}
            {!loading && error && (
              <div className="px-3 py-2 text-xs text-red-600">{error}</div>
            )}
            {!loading && !error && filtered.length === 0 && (
              <CommandEmpty>
                {results.length === 0
                  ? tInv("noSuppliersOfferProduct")
                  : tInv("allSuppliersAlreadyAdded")}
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
                      workedWithBefore: r.workedWithBefore,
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
                  {formatDZD(r.unitPrice)}
                  {r.priceDate && (
                    <span className="ml-1">
                      {tInv("asOfDate", { date: formatDateISO(r.priceDate) })}
                    </span>
                  )}{" "}
                  · {tInv("scoreLabel", { value: r.rawScore.toFixed(2) })}
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
