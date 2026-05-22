"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export function ReopenOrderButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleReopen() {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/reopen`, {
        method: "POST",
      });

      if (!res.ok) {
        let message = "Failed to reopen order.";
        try {
          const data = (await res.json()) as { error?: string };
          if (data.error) message = data.error;
        } catch {
          // keep default
        }
        alert(message);
        setLoading(false);
        return;
      }

      setOpen(false);
      router.push("/dashboard/orders");
      router.refresh();
    } catch {
      alert("Network error.");
      setLoading(false);
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!loading) setOpen(next);
      }}
    >
      <AlertDialogTrigger
        render={
          <Button variant="outline" size="sm">
            <RotateCcw className="mr-1 size-3.5" />
            Reopen
          </Button>
        }
      />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Reopen this order?</AlertDialogTitle>
          <AlertDialogDescription>
            The order will revert to WORKING state and reappear in the active
            orders list. Any purchase requests that were automatically closed
            when this order was confirmed or dismissed will revert to
            IN_PROGRESS.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>Cancel</AlertDialogCancel>
          <Button onClick={handleReopen} disabled={loading}>
            {loading ? "Reopening…" : "Reopen order"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
