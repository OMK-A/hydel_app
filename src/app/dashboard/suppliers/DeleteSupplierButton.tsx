// DeleteSupplierButton — soft-delete a supplier. Wraps an AlertDialog
// for confirmation. The endpoint sets deletedAt; historical PRs and
// products keep their FK link.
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

type Props = {
  supplierId: string;
  supplierName: string;
};

export function DeleteSupplierButton({ supplierId, supplierName }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleOpenChange(next: boolean) {
    // Don't let the user dismiss the dialog mid-request — keeps the
    // loading state coherent and prevents a stuck "Deleting…" button
    // re-appearing on the next open.
    if (busy && !next) return;
    setOpen(next);
    if (!next) setError(null);
  }

  async function handleDelete() {
    setError(null);
    setBusy(true);
    const res = await fetch(`/api/suppliers/${supplierId}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setBusy(false);
      setOpen(false);
      router.refresh();
      return;
    }
    let message = "Delete failed.";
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
        render={
          <Button
            variant="ghost"
            size="sm"
            className="text-red-600 hover:bg-red-50 hover:text-red-700"
          />
        }
      >
        Delete
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete supplier?</AlertDialogTitle>
          <AlertDialogDescription>
            This will hide &quot;{supplierName}&quot; from the suppliers list.
            The supplier&apos;s history (e.g., past investigations) is
            preserved. This action is reversible by an admin.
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
            variant="destructive"
            onClick={handleDelete}
            disabled={busy}
          >
            {busy ? "Deleting…" : "Delete"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
