// CommercialDocumentDialog — single dialog for both Bon d'Achat and
// Pro-forma generation. The same form, the same line editor, the same
// company/client sections. The only differences:
//   - title text ("Bon d'Achat" vs "Facture Pro-forma")
//   - Validity section is hidden for Bon d'Achat (purchase commitment
//     has no expiry); shown for Pro-forma
// On submit: POST /api/orders/[id]/commercial-document → server returns
// a PDF blob → we trigger an a.click() download.
"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2Icon, PlusIcon } from "lucide-react";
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
import { formatDZD } from "@/lib/format";
import type { HydelCompany } from "@/lib/hydel-company";

export type DocumentLineDraft = {
  id: string;
  designation: string;
  quantite: string;
  unitPrice: string;
};

export type DocumentInitialLine = {
  designation: string;
  quantite: number;
  unitPrice: number | null;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderId: string;
  documentType: "proposal" | "proforma";
  initialClient: { name: string; phone: string | null; email: string | null };
  initialLines: DocumentInitialLine[];
  initialCompany: HydelCompany;
  initialValidityDays?: number;
};

let nextLineId = 0;
function makeLineId() {
  nextLineId += 1;
  return `l${nextLineId}_${Math.random().toString(36).slice(2, 8)}`;
}

function addDays(d: Date, days: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + days);
  return out;
}

function formatDateFR(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}

export function CommercialDocumentDialog({
  open,
  onOpenChange,
  orderId,
  documentType,
  initialClient,
  initialLines,
  initialCompany,
  initialValidityDays = 7,
}: Props) {
  const router = useRouter();

  const titleText =
    documentType === "proposal" ? "Purchase Voucher" : "Proforma Invoice";

  const [clientName, setClientName] = useState(initialClient.name);
  const [clientPhone, setClientPhone] = useState(initialClient.phone ?? "");
  const [clientEmail, setClientEmail] = useState(initialClient.email ?? "");

  const [companyName, setCompanyName] = useState(initialCompany.name);
  const [companyAddress, setCompanyAddress] = useState(initialCompany.address);
  const [companyPhone, setCompanyPhone] = useState(initialCompany.phone);
  const [companyFax, setCompanyFax] = useState(initialCompany.fax);
  const [companyMobile, setCompanyMobile] = useState(initialCompany.mobile);
  const [companyEmail, setCompanyEmail] = useState(initialCompany.email);

  const [lines, setLines] = useState<DocumentLineDraft[]>(() =>
    initialLines.map((l) => ({
      id: makeLineId(),
      designation: l.designation,
      quantite: String(l.quantite),
      unitPrice: l.unitPrice === null ? "" : String(l.unitPrice),
    }))
  );

  const [validityDays, setValidityDays] = useState(String(initialValidityDays));
  const [notes, setNotes] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validUntilLabel = useMemo(() => {
    const days = Number(validityDays);
    if (!Number.isFinite(days) || days <= 0) return "—";
    return formatDateFR(addDays(new Date(), Math.floor(days)));
  }, [validityDays]);

  const grandTotal = useMemo(() => {
    let total = 0;
    for (const l of lines) {
      const q = Number(l.quantite);
      const p = Number(l.unitPrice);
      if (Number.isFinite(q) && Number.isFinite(p)) {
        total += q * p;
      }
    }
    return total;
  }, [lines]);

  function updateLine(id: string, patch: Partial<DocumentLineDraft>) {
    setLines((prev) =>
      prev.map((l) => (l.id === id ? { ...l, ...patch } : l))
    );
  }

  function removeLine(id: string) {
    setLines((prev) => prev.filter((l) => l.id !== id));
  }

  function addLine() {
    setLines((prev) => [
      ...prev,
      { id: makeLineId(), designation: "", quantite: "1", unitPrice: "" },
    ]);
  }

  function reset() {
    setClientName(initialClient.name);
    setClientPhone(initialClient.phone ?? "");
    setClientEmail(initialClient.email ?? "");
    setCompanyName(initialCompany.name);
    setCompanyAddress(initialCompany.address);
    setCompanyPhone(initialCompany.phone);
    setCompanyFax(initialCompany.fax);
    setCompanyMobile(initialCompany.mobile);
    setCompanyEmail(initialCompany.email);
    setLines(
      initialLines.map((l) => ({
        id: makeLineId(),
        designation: l.designation,
        quantite: String(l.quantite),
        unitPrice: l.unitPrice === null ? "" : String(l.unitPrice),
      }))
    );
    setValidityDays(String(initialValidityDays));
    setNotes("");
    setError(null);
    setSubmitting(false);
  }

  function handleOpenChange(next: boolean) {
    if (!next && submitting) return;
    if (!next) reset();
    onOpenChange(next);
  }

  async function handleSubmit() {
    setError(null);

    if (!clientName.trim()) {
      setError("Client name is required.");
      return;
    }
    if (lines.length === 0) {
      setError("At least one line is required.");
      return;
    }
    // Bon d'Achat is a purchase commitment, not a time-bound offer —
    // its payload omits validityDays entirely. Pro-forma still requires
    // a positive integer.
    let days: number | null = null;
    if (documentType === "proforma") {
      const parsed = Number(validityDays);
      if (
        !Number.isFinite(parsed) ||
        parsed <= 0 ||
        !Number.isInteger(parsed)
      ) {
        setError("Validity must be a positive integer number of days.");
        return;
      }
      days = parsed;
    }

    const payloadLines: Array<{
      designation: string;
      quantite: number;
      unitPrice: number | null;
    }> = [];
    for (const l of lines) {
      const designation = l.designation.trim();
      if (!designation) {
        setError("Each line must have a description.");
        return;
      }
      const q = Number(l.quantite);
      if (!Number.isFinite(q) || q <= 0 || !Number.isInteger(q)) {
        setError(`Invalid quantity for "${designation}".`);
        return;
      }
      let unitPrice: number | null = null;
      if (l.unitPrice.trim() !== "") {
        const p = Number(l.unitPrice);
        if (!Number.isFinite(p) || p < 0) {
          setError(`Invalid unit price for "${designation}".`);
          return;
        }
        unitPrice = p;
      }
      payloadLines.push({ designation, quantite: q, unitPrice });
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        documentType,
        client: {
          name: clientName.trim(),
          phone: clientPhone.trim() || null,
          email: clientEmail.trim() || null,
        },
        company: {
          name: companyName.trim(),
          address: companyAddress.trim(),
          phone: companyPhone.trim(),
          fax: companyFax.trim(),
          mobile: companyMobile.trim(),
          email: companyEmail.trim(),
        },
        lines: payloadLines,
        notes: notes.trim() ? notes.trim() : null,
      };
      if (days !== null) payload.validityDays = days;

      const res = await fetch(
        `/api/orders/${orderId}/commercial-document`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );

      if (!res.ok) {
        let message = "Document generation failed.";
        try {
          const data = (await res.json()) as { error?: string };
          if (data.error) message = data.error;
        } catch {
          // keep default message
        }
        setError(message);
        setSubmitting(false);
        return;
      }

      const dispo = res.headers.get("Content-Disposition") ?? "";
      const match = /filename="([^"]+)"/.exec(dispo);
      const filename = match ? match[1] : `${documentType}.pdf`;

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setSubmitting(false);
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      console.error("Commercial document generation failed:", err);
      setError("Network error. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Generate {titleText}</DialogTitle>
          <DialogDescription>
            HT only — no VAT or TTC. Values are pre-filled; you can edit
            them before generating.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[70vh] space-y-6 overflow-y-auto pr-1">
          {/* CLIENT */}
          <section className="space-y-3 rounded-md border p-3">
            <h3 className="text-sm font-semibold text-slate-800">
              Client
            </h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="space-y-1 md:col-span-1">
                <Label htmlFor="cd-client-name">Name</Label>
                <Input
                  id="cd-client-name"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                />
              </div>
              <div className="space-y-1 md:col-span-1">
                <Label htmlFor="cd-client-phone">Phone</Label>
                <Input
                  id="cd-client-phone"
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                />
              </div>
              <div className="space-y-1 md:col-span-1">
                <Label htmlFor="cd-client-email">Email</Label>
                <Input
                  id="cd-client-email"
                  value={clientEmail}
                  onChange={(e) => setClientEmail(e.target.value)}
                />
              </div>
            </div>
          </section>

          {/* COMPANY */}
          <section className="space-y-3 rounded-md border p-3">
            <h3 className="text-sm font-semibold text-slate-800">
              Company (HYDEL)
            </h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="cd-co-name">Name</Label>
                <Input
                  id="cd-co-name"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                />
              </div>
              <div className="space-y-1 md:col-span-2">
                <Label htmlFor="cd-co-address">Address</Label>
                <Textarea
                  id="cd-co-address"
                  rows={2}
                  value={companyAddress}
                  onChange={(e) => setCompanyAddress(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cd-co-phone">Phone</Label>
                <Input
                  id="cd-co-phone"
                  value={companyPhone}
                  onChange={(e) => setCompanyPhone(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cd-co-fax">Fax</Label>
                <Input
                  id="cd-co-fax"
                  value={companyFax}
                  onChange={(e) => setCompanyFax(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cd-co-mobile">Mobile</Label>
                <Input
                  id="cd-co-mobile"
                  value={companyMobile}
                  onChange={(e) => setCompanyMobile(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cd-co-email">Email</Label>
                <Input
                  id="cd-co-email"
                  value={companyEmail}
                  onChange={(e) => setCompanyEmail(e.target.value)}
                />
              </div>
            </div>
          </section>

          {/* LINES */}
          <section className="space-y-3 rounded-md border p-3">
            <h3 className="text-sm font-semibold text-slate-800">
              Document Lines
            </h3>
            <div className="space-y-2">
              {lines.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No lines. Add one below.
                </p>
              )}
              {lines.map((l) => {
                const q = Number(l.quantite);
                const p = Number(l.unitPrice);
                const lineTotal =
                  Number.isFinite(q) && Number.isFinite(p) && l.unitPrice !== ""
                    ? q * p
                    : null;
                return (
                  <div
                    key={l.id}
                    className="grid grid-cols-12 gap-2 rounded-md border bg-slate-50 p-2"
                  >
                    <div className="col-span-12 md:col-span-5">
                      <Label className="text-xs">Description</Label>
                      <Input
                        value={l.designation}
                        onChange={(e) =>
                          updateLine(l.id, { designation: e.target.value })
                        }
                      />
                    </div>
                    <div className="col-span-3 md:col-span-2">
                      <Label className="text-xs">Quantity</Label>
                      <Input
                        type="number"
                        step={1}
                        min={1}
                        value={l.quantite}
                        onChange={(e) =>
                          updateLine(l.id, { quantite: e.target.value })
                        }
                      />
                    </div>
                    <div className="col-span-4 md:col-span-2">
                      <Label className="text-xs">Unit Price (HT)</Label>
                      <Input
                        type="number"
                        step={0.01}
                        min={0}
                        value={l.unitPrice}
                        onChange={(e) =>
                          updateLine(l.id, { unitPrice: e.target.value })
                        }
                      />
                    </div>
                    <div className="col-span-4 md:col-span-2">
                      <Label className="text-xs">Line Total (HT)</Label>
                      <div className="flex h-8 items-center rounded-lg border border-input bg-slate-100 px-2.5 text-sm font-semibold text-slate-800">
                        {lineTotal === null ? "—" : formatDZD(lineTotal)}
                      </div>
                    </div>
                    <div className="col-span-1 flex items-end justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => removeLine(l.id)}
                        aria-label="Remove line"
                      >
                        <Trash2Icon className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-between">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addLine}
              >
                <PlusIcon className="mr-1 h-4 w-4" />
                Add line
              </Button>
              <div className="text-sm">
                <span className="text-muted-foreground">Total (HT): </span>
                <span className="font-semibold">{formatDZD(grandTotal)}</span>
              </div>
            </div>
          </section>

          {/* VALIDITY — Pro-forma only. Bon d'Achat is a purchase
              commitment, not a time-bound offer, so it has no expiry. */}
          {documentType === "proforma" && (
            <section className="space-y-3 rounded-md border p-3">
              <h3 className="text-sm font-semibold text-slate-800">
                Validity
              </h3>
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label htmlFor="cd-validity">Valid for (days)</Label>
                  <Input
                    id="cd-validity"
                    type="number"
                    step={1}
                    min={1}
                    className="w-32"
                    value={validityDays}
                    onChange={(e) => setValidityDays(e.target.value)}
                  />
                </div>
                <div className="text-sm text-muted-foreground">
                  Expires on: <b>{validUntilLabel}</b>
                </div>
              </div>
            </section>
          )}

          {/* NOTES */}
          <section className="space-y-3 rounded-md border p-3">
            <h3 className="text-sm font-semibold text-slate-800">
              Notes (optional)
            </h3>
            <Textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notes printed at the bottom of the document…"
            />
          </section>

          {error && (
            <p className="text-sm text-red-600" role="alert">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? "Generating…" : "Generate and download"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
