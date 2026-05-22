"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

interface MarkCompletedButtonProps {
  poId: string;
}

export function MarkCompletedButton({ poId }: MarkCompletedButtonProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleOpenChange(next: boolean) {
    // Don't let the user dismiss the dialog mid-request.
    if (busy && !next) return;
    setOpen(next);
    if (!next) setError(null);
  }

  async function handleConfirm() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/procurement-orders/${poId}/complete`, {
      method: "POST",
    });
    if (res.ok) {
      setBusy(false);
      setOpen(false);
      // Refresh the Server Component so the badge replaces the button
      // and the PO drops out of the active list on back-navigation.
      router.refresh();
      return;
    }
    let message = "Could not mark as completed.";
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // keep default
    }
    setError(message);
    setBusy(false);
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogTrigger
        render={<Button variant="default">Mark as Completed</Button>}
      />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Mark this purchase request as completed?
          </AlertDialogTitle>
          <AlertDialogDescription>
            This will move the request to history. It cannot be re-opened.
            Mark it as completed only after all listed items have actually been
            procured.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="default"
            onClick={handleConfirm}
            disabled={busy}
          >
            {busy ? "Marking…" : "Mark as Completed"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
