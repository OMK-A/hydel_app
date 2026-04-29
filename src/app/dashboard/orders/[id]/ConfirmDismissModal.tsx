// ConfirmDismissModal — irreversible confirmation dialog for "Mark as
// Confirmed by Client" or "Dismiss Order". Calls the matching API
// endpoint which cascades to close any open PR.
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

export type ConfirmDismissAction = "CONFIRM" | "DISMISS";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderId: string;
  action: ConfirmDismissAction;
};

export function ConfirmDismissModal({
  open,
  onOpenChange,
  orderId,
  action,
}: Props) {
  const router = useRouter();
  const isConfirm = action === "CONFIRM";
  const title = isConfirm ? "Confirm Order" : "Dismiss Order";
  const targetStatus = isConfirm ? "CONFIRMED_BY_CLIENT" : "DISMISSED";
  const okVariant = isConfirm ? "default" : "destructive";
  const endpointPath = isConfirm
    ? `/api/orders/${orderId}/confirm`
    : `/api/orders/${orderId}/dismiss`;

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset transient state whenever the modal is reopened.
  useEffect(() => {
    if (open) {
      setSubmitting(false);
      setError(null);
    }
  }, [open]);

  async function handleOk() {
    setError(null);
    setSubmitting(true);

    const res = await fetch(endpointPath, { method: "POST" });
    if (res.ok) {
      onOpenChange(false);
      router.refresh();
      return;
    }

    let message = "Failed to update order.";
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
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Are you sure you want to mark this order as {targetStatus}? This
            action cannot be undone. The order will be moved to History and
            become read-only.
          </DialogDescription>
        </DialogHeader>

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
          <Button
            variant={okVariant}
            onClick={handleOk}
            disabled={submitting}
          >
            {submitting ? "Working…" : "OK"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
