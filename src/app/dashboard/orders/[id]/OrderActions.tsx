"use client";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Phase 3 ships disabled placeholders only. We render spans styled like
// buttons rather than real <button disabled> elements: a disabled button
// has pointer-events: none, which would suppress the tooltip on hover.
const disabledLook = "opacity-50 cursor-not-allowed";

type Variant = "default" | "outline" | "destructive";

function DisabledAction({
  label,
  variant = "default",
}: {
  label: string;
  variant?: Variant;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            role="button"
            aria-disabled="true"
            tabIndex={0}
            className={cn(buttonVariants({ variant }), disabledLook)}
          />
        }
      >
        {label}
      </TooltipTrigger>
      <TooltipContent>Coming next</TooltipContent>
    </Tooltip>
  );
}

export function OrderActions() {
  return (
    <TooltipProvider>
      <div className="flex flex-wrap items-center gap-2">
        <DisabledAction label="Re-check stock" />
        <DisabledAction label="Edit" variant="outline" />
        <DisabledAction label="Delete" variant="destructive" />
      </div>
    </TooltipProvider>
  );
}
