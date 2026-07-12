// CatalogProductPicker — the Catalog page's combobox + Clear button.
// Distinct from the Sales-side ProductCombobox: this one searches
// SupplierProduct, deduped by productCode, so V2 imported codes are
// reachable. Preserves all other URL params on pick/clear (so e.g.
// active category filter survives a product change).
"use client";

// Searches SupplierProduct via /api/supplier-products/search.
// Distinct by productCode — picking a code in the dropdown surfaces
// all suppliers offering it in the table below.

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  SupplierProductCombobox,
  type SupplierProductComboboxValue,
} from "@/components/SupplierProductCombobox";

type Props = {
  /** Pre-fill the combobox from the current ?productCode= search param. */
  initialProductCode?: string;
};

const ROUTE = "/dashboard/suppliers/products";

export function CatalogProductPicker({ initialProductCode }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useTranslations("catalog");
  const [value, setValue] = useState<SupplierProductComboboxValue>({
    productCode: initialProductCode ?? "",
    productName: "",
  });

  function pushWithProductCode(code: string | null) {
    // Preserve every existing query param so that the user's category /
    // sub-category / supplier filters survive a product pick or clear.
    const next = new URLSearchParams(searchParams);
    if (code === null) {
      next.delete("productCode");
    } else {
      next.set("productCode", code);
    }
    const qs = next.toString();
    router.push(qs.length > 0 ? `${ROUTE}?${qs}` : ROUTE);
  }

  function handleChange(picked: SupplierProductComboboxValue) {
    setValue(picked);
    const code = picked.productCode.trim();
    if (code.length === 0) {
      pushWithProductCode(null);
      return;
    }
    pushWithProductCode(code);
  }

  function handleClear() {
    setValue({ productCode: "", productName: "" });
    pushWithProductCode(null);
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <div className="w-full max-w-xl flex-1">
          <SupplierProductCombobox value={value} onChange={handleChange} />
        </div>
        {initialProductCode && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleClear}
          >
            {t("clearButton")}
          </Button>
        )}
      </div>
      {initialProductCode && (
        <p className="text-xs text-muted-foreground">
          {t("currentlyViewing")}{" "}
          <span className="font-mono">{initialProductCode}</span>
        </p>
      )}
    </div>
  );
}
