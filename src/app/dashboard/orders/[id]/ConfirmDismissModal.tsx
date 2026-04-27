"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

export type ConfirmDismissAction = "CONFIRM" | "DISMISS";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  action: ConfirmDismissAction;
};

export function ConfirmDismissModal({ open, onOpenChange, action }: Props) {
  const isConfirm = action === "CONFIRM";
  const title = isConfirm ? "Confirm Order" : "Dismiss Order";
  const targetStatus = isConfirm ? "CONFIRMED_BY_CLIENT" : "DISMISSED";
  // Visual styling matches the verb: green for confirm, red for dismiss.
  const okVariant = isConfirm ? "default" : "destructive";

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

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger
                render={
                  <span
                    role="button"
                    aria-disabled="true"
                    tabIndex={0}
                    className={cn(
                      buttonVariants({ variant: okVariant }),
                      "opacity-50 cursor-not-allowed"
                    )}
                  />
                }
              >
                OK
              </TooltipTrigger>
              <TooltipContent>Coming next — R7</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
