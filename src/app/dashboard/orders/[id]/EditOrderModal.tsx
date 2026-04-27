"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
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
      setError("Order must have at least one item.");
      return;
    }
    for (const item of items) {
      if (!item.productCode.trim() || !item.productName.trim()) {
        setError("Every line must have a product code and name.");
        return;
      }
      const qty = Number(item.quantityRequested);
      if (!Number.isInteger(qty) || qty <= 0) {
        setError("Quantity must be a positive integer.");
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

    let message = "Failed to save changes.";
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
          <DialogTitle>Edit Order</DialogTitle>
          <DialogDescription>
            Edit, add, or remove un-pushed items. Pushed items are frozen and
            shown for context only.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
          {pushedItems.length > 0 && (
            <div className="space-y-2 rounded-md border bg-slate-50 p-3">
              <p className="text-xs uppercase tracking-wide text-slate-500">
                Pushed items (frozen)
              </p>
              {pushedItems.map((p) => (
                <div key={p.id} className="text-sm text-slate-700">
                  <span className="font-mono text-xs">{p.productCode}</span>{" "}
                  <span className="font-medium">{p.productName}</span> · qty{" "}
                  {p.quantityRequested} · pushed{" "}
                  {new Date(p.pushedToPurchasingAt).toLocaleString()}
                </div>
              ))}
              <p className="text-xs italic text-slate-500">
                Pushed items cannot be edited.
              </p>
            </div>
          )}

          <div className="space-y-3">
            {items.map((item, i) => (
              <div
                key={item.id ?? `new-${i}`}
                className="grid grid-cols-12 gap-2 rounded-md border p-3"
              >
                <div className="col-span-3 space-y-1">
                  <Label htmlFor={`code-${i}`}>Product code</Label>
                  <Input
                    id={`code-${i}`}
                    value={item.productCode}
                    onChange={(e) =>
                      updateItem(i, { productCode: e.target.value })
                    }
                  />
                </div>
                <div className="col-span-5 space-y-1">
                  <Label htmlFor={`name-${i}`}>Product name</Label>
                  <Input
                    id={`name-${i}`}
                    value={item.productName}
                    onChange={(e) =>
                      updateItem(i, { productName: e.target.value })
                    }
                  />
                </div>
                <div className="col-span-2 space-y-1">
                  <Label htmlFor={`qty-${i}`}>Qty</Label>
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
                    Remove
                  </Button>
                </div>
                <div className="col-span-12 space-y-1">
                  <Label htmlFor={`note-${i}`}>Internal note</Label>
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
              + Add line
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
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={submitting}>
            {submitting ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
