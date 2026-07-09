// EditOrderModal — Sales' line-item editor. Pushed items shown
// read-only at the top; un-pushed items are fully editable below.
// Sends the FULL desired state of un-pushed items to
// PATCH /api/orders/[id]/items, which triggers re-classification of
// just those rows.
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ProductCombobox } from "@/components/orders/ProductCombobox";

export type EditableItem = {
  id?: string;
  productCode: string;
  productName: string;
  quantityRequested: string;
  salesInternalNote: string;
};

export type PushedItemSummary = {
  id: string;
  productCode: string;
  productName: string;
  quantityRequested: number;
  pushedToPurchasingAt: string;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderId: string;
  initialUnpushedItems: EditableItem[];
  pushedItems: PushedItemSummary[];
};

const emptyRow = (): EditableItem => ({
  productCode: "",
  productName: "",
  quantityRequested: "",
  salesInternalNote: "",
});

export function EditOrderModal({
  open,
  onOpenChange,
  orderId,
  initialUnpushedItems,
  pushedItems,
}: Props) {
  const router = useRouter();
  const t = useTranslations("common");
  const tm = useTranslations("orderModals.edit");
  const [items, setItems] = useState<EditableItem[]>(initialUnpushedItems);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Reset local edits when the modal is reopened so a cancelled session
  // doesn't bleed into the next one.
  useEffect(() => {
    if (open) {
      setItems(initialUnpushedItems);
      setError(null);
      setSubmitting(false);
    }
  }, [open, initialUnpushedItems]);

  function updateItem(index: number, patch: Partial<EditableItem>) {
    setItems((prev) =>
      prev.map((row, i) => (i === index ? { ...row, ...patch } : row))
    );
  }

  function removeItem(index: number) {
    setItems((prev) => prev.filter((_, i) => i !== index));
  }

  function addItem() {
    setItems((prev) => [...prev, emptyRow()]);
  }

  async function handleSave() {
    setError(null);

    // Client-side guard — server enforces too. Empty order is illegal.
    if (items.length + pushedItems.length === 0) {
      setError(tm("atLeastOneItem"));
      return;
    }
    for (const item of items) {
      if (!item.productCode.trim() || !item.productName.trim()) {
        setError(tm("lineNeedsCodeAndName"));
        return;
      }
      const qty = Number(item.quantityRequested);
      if (!Number.isInteger(qty) || qty <= 0) {
        setError(tm("quantityMustBePositive"));
        return;
      }
    }

    setSubmitting(true);
    const payload = {
      items: items.map((it) => ({
        ...(it.id ? { id: it.id } : {}),
        productCode: it.productCode.trim(),
        productName: it.productName.trim(),
        quantityRequested: Number(it.quantityRequested),
        salesInternalNote:
          it.salesInternalNote.trim() === ""
            ? null
            : it.salesInternalNote.trim(),
      })),
    };

    const res = await fetch(`/api/orders/${orderId}/items`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      onOpenChange(false);
      router.refresh();
      return;
    }

    let message = tm("saveFailed");
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // keep default
    }
    setError(message);
    setSubmitting(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{tm("title")}</DialogTitle>
          <DialogDescription>
            {tm("description")}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
          {pushedItems.length > 0 && (
            <div className="space-y-2 rounded-md border bg-muted p-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                {tm("pushedItemsFrozen")}
              </p>
              {pushedItems.map((p) => (
                <div key={p.id} className="text-sm text-foreground">
                  <span className="font-mono text-xs">{p.productCode}</span>{" "}
                  <span className="font-medium">{p.productName}</span> ·{" "}
                  {tm("qtyInline")}{" "}
                  {p.quantityRequested} · {tm("pushedInline")}{" "}
                  {new Date(p.pushedToPurchasingAt).toLocaleString()}
                </div>
              ))}
              <p className="text-xs italic text-muted-foreground">
                {tm("pushedItemsCannotBeEdited")}
              </p>
            </div>
          )}

          <div className="space-y-3">
            {items.map((item, i) => (
              <div
                key={item.id ?? `new-${i}`}
                className="grid grid-cols-12 gap-2 rounded-md border p-3"
              >
                <div className="col-span-8 space-y-1">
                  <Label>{tm("product")}</Label>
                  <ProductCombobox
                    value={{
                      productCode: item.productCode,
                      productName: item.productName,
                    }}
                    onChange={(next) => updateItem(i, next)}
                  />
                </div>
                <div className="col-span-2 space-y-1">
                  <Label htmlFor={`qty-${i}`}>{tm("qty")}</Label>
                  <Input
                    id={`qty-${i}`}
                    type="number"
                    min={1}
                    step={1}
                    value={item.quantityRequested}
                    onChange={(e) =>
                      updateItem(i, { quantityRequested: e.target.value })
                    }
                  />
                </div>
                <div className="col-span-2 flex items-end justify-end">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => removeItem(i)}
                  >
                    {tm("remove")}
                  </Button>
                </div>
                <div className="col-span-12 space-y-1">
                  <Label htmlFor={`note-${i}`}>{tm("internalNote")}</Label>
                  <Textarea
                    id={`note-${i}`}
                    rows={2}
                    value={item.salesInternalNote}
                    onChange={(e) =>
                      updateItem(i, { salesInternalNote: e.target.value })
                    }
                  />
                </div>
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={addItem}>
              {tm("addLine")}
            </Button>
          </div>
        </div>

        {error && (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            {t("cancel")}
          </Button>
          <Button onClick={handleSave} disabled={submitting}>
            {submitting ? tm("saving") : t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
