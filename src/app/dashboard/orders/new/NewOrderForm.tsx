// NewOrderForm — Sales' order creation form. Dynamic line items via
// the productCombobox (StockSnapshot autocomplete). On submit:
// POST /api/orders → server runs sync + classify, returns { id }, we
// router.push() to the detail page.
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ProductCombobox } from "@/components/orders/ProductCombobox";
import { isValidAlgerianPhone, PHONE_HELP } from "@/lib/phone";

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
  const tOrders = useTranslations("orders");
  const tNew = useTranslations("newOrder");
  const [clientName, setClientName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [items, setItems] = useState<LineItem[]>([emptyLine()]);
  const [errors, setErrors] = useState<ErrorMap>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const phoneInvalid = clientPhone.length > 0 && !isValidAlgerianPhone(clientPhone);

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
      clientPhone,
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
      setGeneralError(data.error ?? tNew("validationFailed"));
    } else {
      setGeneralError(tNew("somethingWentWrong"));
    }
    setIsSubmitting(false);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="space-y-2 md:col-span-3">
          <Label htmlFor="clientName">{tNew("clientName")}</Label>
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
          <Label htmlFor="clientEmail">{tNew("clientEmailOptional")}</Label>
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
          <Label htmlFor="clientPhone">{tNew("clientPhone")}</Label>
          <Input
            id="clientPhone"
            type="tel"
            inputMode="tel"
            value={clientPhone}
            onChange={(e) => setClientPhone(e.target.value)}
            required
          />
          <p className="text-xs text-muted-foreground">{PHONE_HELP}</p>
          {phoneInvalid && (
            <p className="text-sm text-red-600">
              Enter a valid Algerian phone number
            </p>
          )}
          {errors["clientPhone"] && (
            <p className="text-sm text-red-600">{errors["clientPhone"]}</p>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-foreground">{tNew("lineItems")}</h2>
          <Button type="button" variant="outline" size="sm" onClick={addLine}>
            {tNew("addLine")}
          </Button>
        </div>
        {errors["items"] && (
          <p className="text-sm text-red-600">{errors["items"]}</p>
        )}

        <div className="space-y-3">
          {items.map((item, index) => (
            <div
              key={index}
              className="grid grid-cols-12 gap-2 rounded-md border p-3"
            >
              <div className="col-span-12 md:col-span-8">
                <Label className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">
                  {tNew("product")}
                </Label>
                <ProductCombobox
                  value={{
                    productCode: item.productCode,
                    productName: item.productName,
                  }}
                  onChange={(next) => updateItem(index, next)}
                />
                {errors[`items.${index}.productCode`] && (
                  <p className="mt-1 text-xs text-red-600">
                    {errors[`items.${index}.productCode`]}
                  </p>
                )}
                {errors[`items.${index}.productName`] && (
                  <p className="mt-1 text-xs text-red-600">
                    {errors[`items.${index}.productName`]}
                  </p>
                )}
              </div>
              <div className="col-span-6 md:col-span-2">
                <Label
                  htmlFor={`qty-${index}`}
                  className="mb-1 text-xs uppercase tracking-wide text-muted-foreground"
                >
                  {tOrders("qty")}
                </Label>
                <Input
                  id={`qty-${index}`}
                  type="number"
                  min={1}
                  step={1}
                  value={item.quantityRequested}
                  onChange={(e) =>
                    updateItem(index, { quantityRequested: e.target.value })
                  }
                  required
                />
                {errors[`items.${index}.quantityRequested`] && (
                  <p className="mt-1 text-xs text-red-600">
                    {errors[`items.${index}.quantityRequested`]}
                  </p>
                )}
              </div>
              <div className="col-span-6 flex items-end justify-end md:col-span-2">
                {items.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => removeLine(index)}
                  >
                    {tNew("remove")}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {generalError && (
        <p className="text-sm text-red-600" role="alert">
          {generalError}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button type="submit" disabled={isSubmitting || phoneInvalid}>
          {isSubmitting ? tNew("creating") : tNew("createOrder")}
        </Button>
      </div>
    </form>
  );
}
