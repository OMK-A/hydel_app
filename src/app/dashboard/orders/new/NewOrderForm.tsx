"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type LineItem = {
  productCode: string;
  productName: string;
  quantityRequested: string; // string in form state; parsed to int on submit
};

const emptyLine = (): LineItem => ({
  productCode: "",
  productName: "",
  quantityRequested: "",
});

// zod issue paths look like ["items", 0, "productCode"] — we flatten them
// to a single string key for fast lookup when rendering inline errors.
type ZodIssue = { path: (string | number)[]; message: string };
type ErrorMap = Record<string, string>;

function buildErrorMap(issues: ZodIssue[]): ErrorMap {
  const map: ErrorMap = {};
  for (const issue of issues) {
    map[issue.path.join(".")] = issue.message;
  }
  return map;
}

export function NewOrderForm() {
  const router = useRouter();
  const [clientName, setClientName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [items, setItems] = useState<LineItem[]>([emptyLine()]);
  const [errors, setErrors] = useState<ErrorMap>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function updateItem(index: number, patch: Partial<LineItem>) {
    setItems((prev) =>
      prev.map((row, i) => (i === index ? { ...row, ...patch } : row))
    );
  }

  function addLine() {
    setItems((prev) => [...prev, emptyLine()]);
  }

  function removeLine(index: number) {
    setItems((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setGeneralError(null);
    setIsSubmitting(true);

    const payload = {
      clientName,
      clientEmail: clientEmail || undefined,
      clientPhone: clientPhone || undefined,
      items: items.map((item) => ({
        productCode: item.productCode,
        productName: item.productName,
        quantityRequested: Number(item.quantityRequested),
      })),
    };

    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (res.status === 201) {
      const { id } = (await res.json()) as { id: string };
      router.push(`/dashboard/orders/${id}`);
      router.refresh();
      return;
    }

    if (res.status === 400) {
      const data = (await res.json()) as {
        error?: string;
        issues?: ZodIssue[];
      };
      setErrors(data.issues ? buildErrorMap(data.issues) : {});
      setGeneralError(data.error ?? "Validation failed");
    } else {
      setGeneralError("Something went wrong. Please try again.");
    }
    setIsSubmitting(false);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="space-y-2 md:col-span-3">
          <Label htmlFor="clientName">Client name *</Label>
          <Input
            id="clientName"
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            required
          />
          {errors["clientName"] && (
            <p className="text-sm text-red-600">{errors["clientName"]}</p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="clientEmail">Email</Label>
          <Input
            id="clientEmail"
            type="email"
            value={clientEmail}
            onChange={(e) => setClientEmail(e.target.value)}
          />
          {errors["clientEmail"] && (
            <p className="text-sm text-red-600">{errors["clientEmail"]}</p>
          )}
        </div>
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="clientPhone">Phone</Label>
          <Input
            id="clientPhone"
            value={clientPhone}
            onChange={(e) => setClientPhone(e.target.value)}
          />
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">Line items</h2>
          <Button type="button" variant="outline" size="sm" onClick={addLine}>
            + Add line
          </Button>
        </div>
        {errors["items"] && (
          <p className="text-sm text-red-600">{errors["items"]}</p>
        )}

        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-3 py-2 font-medium">Product code</th>
                <th className="px-3 py-2 font-medium">Product name</th>
                <th className="px-3 py-2 font-medium">Qty</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => (
                <tr key={index} className="border-t">
                  <td className="px-3 py-2 align-top">
                    <Input
                      value={item.productCode}
                      onChange={(e) =>
                        updateItem(index, { productCode: e.target.value })
                      }
                      required
                    />
                    {errors[`items.${index}.productCode`] && (
                      <p className="mt-1 text-xs text-red-600">
                        {errors[`items.${index}.productCode`]}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-2 align-top">
                    <Input
                      value={item.productName}
                      onChange={(e) =>
                        updateItem(index, { productName: e.target.value })
                      }
                      required
                    />
                    {errors[`items.${index}.productName`] && (
                      <p className="mt-1 text-xs text-red-600">
                        {errors[`items.${index}.productName`]}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-2 align-top">
                    <Input
                      type="number"
                      min={1}
                      step={1}
                      value={item.quantityRequested}
                      onChange={(e) =>
                        updateItem(index, { quantityRequested: e.target.value })
                      }
                      required
                      className="w-24"
                    />
                    {errors[`items.${index}.quantityRequested`] && (
                      <p className="mt-1 text-xs text-red-600">
                        {errors[`items.${index}.quantityRequested`]}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-2 align-top">
                    {items.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => removeLine(index)}
                      >
                        Remove
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {generalError && (
        <p className="text-sm text-red-600" role="alert">
          {generalError}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Creating..." : "Create order"}
        </Button>
      </div>
    </form>
  );
}
