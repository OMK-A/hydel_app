// PushModal — Sales' "push items to Purchasing" dialog. Collects
// per-item notes + (on first push only) a per-order note. Submit
// hits POST /api/orders/[id]/push-to-purchasing → service freezes the
// notes, creates/updates the PR, and notifies Purchasing.
"use client";

import { useState } from "react";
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export type PushModalItem = {
  id: string;
  productCode: string;
  productName: string;
  quantityNeeded: number;
};

type PushModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderId: string;
  selectedItems: PushModalItem[];
  isFirstPush: boolean;
};

export function PushModal({
  open,
  onOpenChange,
  orderId,
  selectedItems,
  isFirstPush,
}: PushModalProps) {
  const router = useRouter();
  const [perItemNotes, setPerItemNotes] = useState<Record<string, string>>({});
  const [perOrderNote, setPerOrderNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function reset() {
    setPerItemNotes({});
    setPerOrderNote("");
    setError(null);
    setSubmitting(false);
  }

  function handleOpenChange(next: boolean) {
    if (!next) reset();
    onOpenChange(next);
  }

  async function handleSubmit() {
    setError(null);
    setSubmitting(true);

    // Strip empty notes — the API treats absent and "" the same, so don't
    // send blank textarea content as if Sales had typed something.
    const filteredNotes: Record<string, string> = {};
    for (const item of selectedItems) {
      const note = perItemNotes[item.id]?.trim();
      if (note) filteredNotes[item.id] = note;
    }

    const body: {
      itemIds: string[];
      perItemNotes: Record<string, string>;
      perOrderNote?: string;
    } = {
      itemIds: selectedItems.map((i) => i.id),
      perItemNotes: filteredNotes,
    };
    if (isFirstPush && perOrderNote.trim()) {
      body.perOrderNote = perOrderNote.trim();
    }

    const res = await fetch(
      `/api/orders/${orderId}/push-to-purchasing`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    );

    if (res.ok) {
      reset();
      onOpenChange(false);
      router.refresh();
      return;
    }

    let message = "Failed to push items.";
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // keep default message
    }
    setError(message);
    setSubmitting(false);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Push items to Purchasing</DialogTitle>
          <DialogDescription>
            Sales-to-Purchasing notes freeze on submit. Per-item notes describe
            this batch; the order-level note is one-shot — only set on the
            first push.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
          {isFirstPush && (
            <div className="space-y-2 rounded-md border bg-amber-50 p-3">
              <Label htmlFor="perOrderNote">
                Note to Purchasing about this entire order (optional, one-time)
              </Label>
              <Textarea
                id="perOrderNote"
                value={perOrderNote}
                onChange={(e) => setPerOrderNote(e.target.value)}
                placeholder="Context to share with Purchasing for the whole order…"
                rows={3}
              />
            </div>
          )}

          <div className="space-y-3">
            {selectedItems.map((item) => (
              <div
                key={item.id}
                className="space-y-2 rounded-md border bg-slate-50 p-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <div>
                    <span className="font-mono text-xs text-slate-600">
                      {item.productCode}
                    </span>{" "}
                    <span className="font-medium text-slate-900">
                      {item.productName}
                    </span>
                  </div>
                  <span className="text-slate-700">
                    Qty needed: <b>{item.quantityNeeded}</b>
                  </span>
                </div>
                <Label htmlFor={`note-${item.id}`}>
                  Note to Purchasing about this item (optional)
                </Label>
                <Textarea
                  id={`note-${item.id}`}
                  value={perItemNotes[item.id] ?? ""}
                  onChange={(e) =>
                    setPerItemNotes((prev) => ({
                      ...prev,
                      [item.id]: e.target.value,
                    }))
                  }
                  rows={2}
                />
              </div>
            ))}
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
            onClick={() => handleOpenChange(false)}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? "Pushing…" : "Submit"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
