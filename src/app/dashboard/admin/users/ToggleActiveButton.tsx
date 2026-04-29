// ToggleActiveButton — small client toggle on each user row.
// Hidden when isSelf && isActive (server enforces this too via 400).
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

type Props = {
  userId: string;
  isActive: boolean;
  /** True when the row corresponds to the logged-in admin. We hide the
   * deactivate option for self; the endpoint enforces this server-side
   * too, but a hidden button is friendlier than a 400 toast. */
  isSelf: boolean;
};

export function ToggleActiveButton({ userId, isActive, isSelf }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (isSelf && isActive) {
    return null;
  }

  async function handleClick() {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(
        `/api/admin/users/${userId}/toggle-active`,
        { method: "POST" }
      );
      if (!res.ok) {
        let message = "Action failed.";
        try {
          const data = (await res.json()) as { error?: string };
          if (data.error) message = data.error;
        } catch {
          // keep default
        }
        setError(message);
        setBusy(false);
        return;
      }
      setBusy(false);
      router.refresh();
    } catch (err) {
      console.error("Toggle active failed:", err);
      setError("Network error.");
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant={isActive ? "destructive" : "outline"}
        size="xs"
        onClick={handleClick}
        disabled={busy}
      >
        {busy ? "…" : isActive ? "Deactivate" : "Reactivate"}
      </Button>
      {error && (
        <span className="text-xs text-red-600" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
