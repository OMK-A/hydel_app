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

import { useMemo, useState } from "react";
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
import { formatDZD } from "@/lib/format";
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
};

export type DetailPRItemSupplier = {
  id: string;
  supplierId: string;
  supplierName: string;
  confirmedPrice: number;
  confirmedQuantity: number;
  confirmedDeliveryDays: number | null;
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

type Props = {
  order: DetailOrder;
  items: DetailItem[];
  purchaseRequests: DetailPR[];
  documentLines: DocumentInitialLine[];
  currentUserId: string;
  currentUserRole: Role;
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

export function OrderDetailClient({
  order,
  items,
  purchaseRequests,
  documentLines,
  currentUserId,
  currentUserRole,
}: Props) {
  const isWorking = order.confirmationStatus === "WORKING";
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
  const canConfirmOrDismiss = isWorking && (isAdmin || isCreator);
  const showInvestigationCompleteBanner = isWorking && isInvestigationLocked;
  const canSeeInternalNotes =
    currentUserRole === "SALES" || currentUserRole === "ADMIN";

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
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const selectedItems = useMemo(
    () =>
      items.filter(
        (i) =>
          selected[i.id] &&
          i.pushedToPurchasingAt === null &&
          i.status !== "AVAILABLE"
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
  const hasPushedItems = items.some((i) => i.pushedToPurchasingAt !== null);

  const pushModalItems: PushModalItem[] = selectedItems.map((i) => ({
    id: i.id,
    productCode: i.productCode,
    productName: i.productName,
    quantityNeeded: i.quantityRequested - i.quantityAvailable,
  }));

  // Lookup helper for showing investigation results next to the right item.
  // Include items that either have a foundStatus or any supplier entries —
  // covers both "investigated, found nothing" and "investigated, found N
  // suppliers" cases.
  const prItemByCode = useMemo(() => {
    const map = new Map<string, DetailPRItem>();
    for (const pr of purchaseRequests) {
      if (pr.status !== "RESOLVED") continue;
      for (const it of pr.items) {
        if (it.foundStatus !== null || it.suppliers.length > 0) {
          map.set(it.productCode, it);
        }
      }
    }
    return map;
  }, [purchaseRequests]);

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
                  editable={canMutate}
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
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => {
                  const itemStyle = itemStatusBadgeVariant(item.status);
                  const isPushed = item.pushedToPurchasingAt !== null;
                  const isSelectable =
                    !isPushed &&
                    item.status !== "AVAILABLE" &&
                    !stockNotChecked;
                  const lineTotal =
                    item.unitPrice !== null && item.status === "AVAILABLE"
                      ? item.unitPrice * item.quantityRequested
                      : null;
                  const showChanged =
                    item.previousStatus !== null &&
                    item.previousStatus !== item.status;

                  return (
                    <TableRow key={item.id}>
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
                            editable={canMutate}
                            ariaLabel={`Internal note for ${item.productCode}`}
                            endpoint={`/api/orders/${order.id}/items/${item.id}/sales-note`}
                            rows={2}
                          />
                        </TableCell>
                      )}
                      <TableCell>
                        {isPushed && item.salesToPurchasingNote && (
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <span
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-700"
                                  aria-label="View frozen Sales-to-Purchasing note"
                                >
                                  i
                                </span>
                              }
                            />
                            <TooltipContent>
                              {item.salesToPurchasingNote}
                            </TooltipContent>
                          </Tooltip>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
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
              onClick={() => setDocumentDialog("proposal")}
            >
              Générer Bon d&apos;Achat
            </Button>
            <Button
              variant="outline"
              onClick={() => setDocumentDialog("proforma")}
            >
              Générer Facture Pro-forma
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

        {/* SECTION 7 — INVESTIGATION RESULTS */}
        {investigationDonePR && (
          <Card>
            <CardHeader>
              <CardTitle>Purchasing Investigation Results</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {investigationDonePR.purchasingOrderNote && (
                <div className="rounded-md border bg-slate-50 p-3">
                  <p className="text-xs uppercase tracking-wide text-slate-500">
                    Note from Purchasing about the order
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">
                    {investigationDonePR.purchasingOrderNote}
                  </p>
                </div>
              )}
              <div className="space-y-3">
                {items
                  .filter((i) => prItemByCode.has(i.productCode))
                  .map((i) => {
                    const pr = prItemByCode.get(i.productCode)!;
                    const fs = pr.foundStatus
                      ? foundStatusBadgeVariant(pr.foundStatus)
                      : null;
                    return (
                      <div
                        key={pr.id}
                        className="rounded-md border p-3 text-sm"
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div>
                            <span className="font-mono text-xs text-slate-600">
                              {i.productCode}
                            </span>{" "}
                            <span className="font-medium">{i.productName}</span>
                          </div>
                          {fs && (
                            <Badge
                              variant={fs.variant}
                              className={fs.className}
                            >
                              {fs.label}
                            </Badge>
                          )}
                        </div>
                        {pr.suppliers.length > 0 && (
                          <ul className="mt-3 space-y-2">
                            {pr.suppliers.map((s) => (
                              <li
                                key={s.id}
                                className="rounded-md border border-slate-200 bg-slate-50 p-2"
                              >
                                <div className="flex flex-wrap items-baseline justify-between gap-2">
                                  <span className="font-medium text-slate-800">
                                    {s.supplierName}
                                  </span>
                                  <span className="text-xs text-slate-500">
                                    {formatDZD(s.confirmedPrice)} ·{" "}
                                    qty {s.confirmedQuantity}
                                    {s.confirmedDeliveryDays !== null && (
                                      <>
                                        {" "}· {s.confirmedDeliveryDays}d
                                      </>
                                    )}
                                  </span>
                                </div>
                                {s.supplierNote && (
                                  <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">
                                    {s.supplierNote}
                                  </p>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                        {pr.purchasingNote && (
                          <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
                            {pr.purchasingNote}
                          </p>
                        )}
                      </div>
                    );
                  })}
              </div>
            </CardContent>
          </Card>
        )}

        {!investigationDonePR && hasPushedItems && (
          <p className="text-sm text-slate-500">
            Awaiting Purchasing investigation.
          </p>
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
            initialLines={documentLines}
            initialCompany={HYDEL_COMPANY}
          />
        )}
      </div>
    </TooltipProvider>
  );
}
