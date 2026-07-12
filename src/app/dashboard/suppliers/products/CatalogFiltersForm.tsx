// CatalogFiltersForm — client component for the Catalog page's 3
// additional filters: category, sub-category, and supplier.
// Preserves ?productCode= on every router.push so the product combobox
// selection above survives a filter change. Mirrors CatalogProductPicker.
"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  PRODUCT_CATEGORIES,
  PRODUCT_SUBCATEGORIES_BY_CATEGORY,
} from "@/lib/supplier-constants";
import { SupplierNameCombobox } from "@/components/suppliers/SupplierNameCombobox";

const ALL_SUBCATEGORIES = Array.from(
  new Set(Object.values(PRODUCT_SUBCATEGORIES_BY_CATEGORY).flat())
).sort();

const ROUTE = "/dashboard/suppliers/products";

const SELECT_CLASS =
  "h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

type Props = {
  initialCategory: string;
  initialSubCategory: string;
  initialSupplierId: string;
  initialSupplierName: string;
};

export function CatalogFiltersForm({
  initialCategory,
  initialSubCategory,
  initialSupplierId,
  initialSupplierName,
}: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useTranslations("catalog");

  const [category, setCategory] = useState(initialCategory);
  const [subCategory, setSubCategory] = useState(initialSubCategory);
  const [supplierId, setSupplierId] = useState<string | null>(
    initialSupplierId || null
  );
  const [supplierName, setSupplierName] = useState(initialSupplierName);

  // Always preserve ?productCode so the product combobox is not reset.
  function buildParams(overrideSupplierId?: string | null): URLSearchParams {
    const next = new URLSearchParams();
    const productCode = searchParams.get("productCode");
    if (productCode) next.set("productCode", productCode);
    const sid =
      overrideSupplierId !== undefined ? overrideSupplierId : supplierId;
    if (sid) next.set("supplierId", sid);
    if (category) next.set("category", category);
    if (subCategory) next.set("subCategory", subCategory);
    return next;
  }

  // Supplier combobox — push immediately; preserve productCode + other filters.
  function handleSupplierSelect(id: string | null, name: string | null) {
    setSupplierId(id);
    setSupplierName(name ?? "");
    const qs = buildParams(id).toString();
    router.push(qs ? `${ROUTE}?${qs}` : ROUTE);
  }

  function handleApply() {
    const qs = buildParams().toString();
    router.push(qs ? `${ROUTE}?${qs}` : ROUTE);
  }

  function handleClear() {
    setCategory("");
    setSubCategory("");
    setSupplierId(null);
    setSupplierName("");
    // Keep productCode, clear everything else.
    const productCode = searchParams.get("productCode");
    const qs = productCode
      ? `productCode=${encodeURIComponent(productCode)}`
      : "";
    router.push(qs ? `${ROUTE}?${qs}` : ROUTE);
  }

  const hasFilters = Boolean(category || subCategory || supplierId);

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
      <div className="flex flex-col gap-1">
        <Label htmlFor="f-cat">{t("categoryLabel")}</Label>
        <select
          id="f-cat"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className={SELECT_CLASS}
        >
          <option value="">{t("allCategories")}</option>
          {PRODUCT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor="f-sub">{t("subCategoryLabel")}</Label>
        <select
          id="f-sub"
          value={subCategory}
          onChange={(e) => setSubCategory(e.target.value)}
          className={SELECT_CLASS}
        >
          <option value="">{t("allSubCategories")}</option>
          {ALL_SUBCATEGORIES.map((sc) => (
            <option key={sc} value={sc}>
              {sc}
            </option>
          ))}
        </select>
      </div>

      <div className="flex min-w-52 flex-col gap-1">
        <Label>{t("supplier")}</Label>
        <SupplierNameCombobox
          value={supplierId}
          displayName={supplierName}
          onSelect={handleSupplierSelect}
        />
      </div>

      <div className="flex items-end gap-2">
        <Button type="button" size="sm" onClick={handleApply}>
          {t("applyFilters")}
        </Button>
        {hasFilters && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleClear}
          >
            {t("clearFilters")}
          </Button>
        )}
      </div>
    </div>
  );
}
