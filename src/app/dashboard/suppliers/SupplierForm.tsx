"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type SupplierFormValues = {
  name: string;
  contactEmail: string;
  contactPhone: string;
  paymentFlexibilityScore: string;
  availabilityScore: string;
  customerServiceScore: string;
};

type Props =
  | { mode: "create"; supplierId?: undefined; initialValues?: SupplierFormValues }
  | { mode: "edit"; supplierId: string; initialValues: SupplierFormValues };

const defaults: SupplierFormValues = {
  name: "",
  contactEmail: "",
  contactPhone: "",
  paymentFlexibilityScore: "2.5",
  availabilityScore: "2.5",
  customerServiceScore: "2.5",
};

export function SupplierForm(props: Props) {
  const router = useRouter();
  const [values, setValues] = useState<SupplierFormValues>(
    props.initialValues ?? defaults
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function update<K extends keyof SupplierFormValues>(
    key: K,
    value: SupplierFormValues[K]
  ) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const name = values.name.trim();
    if (!name) {
      setError("Name is required.");
      return;
    }

    const scores = [
      values.paymentFlexibilityScore,
      values.availabilityScore,
      values.customerServiceScore,
    ].map((s) => Number(s));
    for (const s of scores) {
      if (!Number.isFinite(s) || s < 0 || s > 5) {
        setError("Scores must be numbers between 0 and 5.");
        return;
      }
    }

    setSubmitting(true);
    const payload = {
      name,
      contactEmail: values.contactEmail.trim() || null,
      contactPhone: values.contactPhone.trim() || null,
      paymentFlexibilityScore: scores[0],
      availabilityScore: scores[1],
      customerServiceScore: scores[2],
    };

    const url =
      props.mode === "edit"
        ? `/api/suppliers/${props.supplierId}`
        : "/api/suppliers";
    const method = props.mode === "edit" ? "PATCH" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      router.push("/dashboard/suppliers");
      router.refresh();
      return;
    }

    let message = "Save failed.";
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
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="name">Name *</Label>
          <Input
            id="name"
            value={values.name}
            onChange={(e) => update("name", e.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="contactEmail">Contact email</Label>
          <Input
            id="contactEmail"
            type="email"
            value={values.contactEmail}
            onChange={(e) => update("contactEmail", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="contactPhone">Contact phone</Label>
          <Input
            id="contactPhone"
            value={values.contactPhone}
            onChange={(e) => update("contactPhone", e.target.value)}
          />
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">
          Ranking criteria scores
        </h2>
        <p className="text-sm text-slate-500">
          Each score is on a 0–5 scale (0.1 step). Defaults are 2.5 (neutral).
        </p>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="paymentFlexibilityScore">
              Payment flexibility (w₁ = 0.40)
            </Label>
            <Input
              id="paymentFlexibilityScore"
              type="number"
              step={0.1}
              min={0}
              max={5}
              value={values.paymentFlexibilityScore}
              onChange={(e) =>
                update("paymentFlexibilityScore", e.target.value)
              }
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="availabilityScore">
              Product availability (w₂ = 0.30)
            </Label>
            <Input
              id="availabilityScore"
              type="number"
              step={0.1}
              min={0}
              max={5}
              value={values.availabilityScore}
              onChange={(e) => update("availabilityScore", e.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="customerServiceScore">
              Customer service (w₄ = 0.10)
            </Label>
            <Input
              id="customerServiceScore"
              type="number"
              step={0.1}
              min={0}
              max={5}
              value={values.customerServiceScore}
              onChange={(e) =>
                update("customerServiceScore", e.target.value)
              }
              required
            />
          </div>
        </div>
      </div>

      {error && (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => router.push("/dashboard/suppliers")}
          disabled={submitting}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting
            ? "Saving…"
            : props.mode === "edit"
              ? "Save changes"
              : "Create supplier"}
        </Button>
      </div>
    </form>
  );
}
