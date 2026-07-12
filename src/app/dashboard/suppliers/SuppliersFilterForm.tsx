// SuppliersFilterForm — client component housing all 7 supplier-list
// filters. Uses router.push so the Server Component page re-runs on
// filter change. Combobox selection pushes immediately (Option A);
// plain selects are batched and pushed on "Apply Filters".
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  PRODUCT_CATEGORIES,
  PRODUCT_SUBCATEGORIES_BY_CATEGORY,
  SUPPLIER_STATUT_OPTIONS,
  SUPPLIER_TYPE_OPTIONS,
  WILAYAS,
} from "@/lib/supplier-constants";
import { SupplierNameCombobox } from "@/components/suppliers/SupplierNameCombobox";

// Flat deduplicated sorted list — cascading deferred per CLAUDE.md.
const ALL_SUBCATEGORIES = Array.from(
  new Set(Object.values(PRODUCT_SUBCATEGORIES_BY_CATEGORY).flat())
).sort();

const ROUTE = "/dashboard/suppliers";

const SELECT_CLASS =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export type SuppliersFilterFormProps = {
  initialSupplierId: string | null;
  initialSupplierName: string;
  initialCategory: string;
  initialSubCategory: string;
  initialWilaya: string;
  initialType: string;
  initialWorked: string;
  initialStatut: string;
};

export function SuppliersFilterForm({
  initialSupplierId,
  initialSupplierName,
  initialCategory,
  initialSubCategory,
  initialWilaya,
  initialType,
  initialWorked,
  initialStatut,
}: SuppliersFilterFormProps) {
  const t = useTranslations("suppliersList");
  const tCatalog = useTranslations("catalog");
  const router = useRouter();

  const [supplierId, setSupplierId] = useState<string | null>(initialSupplierId);
  const [supplierName, setSupplierName] = useState(initialSupplierName);
  const [category, setCategory] = useState(initialCategory);
  const [subCategory, setSubCategory] = useState(initialSubCategory);
  const [wilaya, setWilaya] = useState(initialWilaya);
  const [type, setType] = useState(initialType);
  const [worked, setWorked] = useState(initialWorked);
  const [statut, setStatut] = useState(initialStatut);

  function buildParams(overrideSupplierId?: string | null): URLSearchParams {
    const params = new URLSearchParams();
    const sid = overrideSupplierId !== undefined ? overrideSupplierId : supplierId;
    if (sid) params.set("supplierId", sid);
    if (category) params.set("category", category);
    if (subCategory) params.set("subCategory", subCategory);
    if (wilaya) params.set("wilaya", wilaya);
    if (type) params.set("type", type);
    if (worked) params.set("worked", worked);
    if (statut) params.set("statut", statut);
    return params;
  }

  // Combobox selection — push URL immediately, include current local state.
  function handleComboboxSelect(id: string | null, name: string | null) {
    setSupplierId(id);
    setSupplierName(name ?? "");
    const qs = buildParams(id).toString();
    router.push(qs ? `${ROUTE}?${qs}` : ROUTE);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const qs = buildParams().toString();
    router.push(qs ? `${ROUTE}?${qs}` : ROUTE);
  }

  function handleClear() {
    setSupplierId(null);
    setSupplierName("");
    setCategory("");
    setSubCategory("");
    setWilaya("");
    setType("");
    setWorked("");
    setStatut("");
    router.push(ROUTE);
  }

  const hasFilters =
    Boolean(supplierId) ||
    Boolean(category) ||
    Boolean(subCategory) ||
    Boolean(wilaya) ||
    Boolean(type) ||
    Boolean(worked) ||
    Boolean(statut);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{t("filterTitle")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 gap-4 md:grid-cols-3 lg:grid-cols-4"
        >
          {/* Row 1 — supplier name combobox (wide) + wilaya + type */}
          <div className="flex flex-col gap-1 md:col-span-2">
            <Label htmlFor="f-supplier">{t("supplierNameLabel")}</Label>
            <SupplierNameCombobox
              value={supplierId}
              displayName={supplierName}
              onSelect={handleComboboxSelect}
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="f-wilaya">{t("wilaya")}</Label>
            <select
              id="f-wilaya"
              value={wilaya}
              onChange={(e) => setWilaya(e.target.value)}
              className={SELECT_CLASS}
            >
              <option value="">{t("allWilayas")}</option>
              {WILAYAS.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="f-type">{t("typeLabel")}</Label>
            <select
              id="f-type"
              value={type}
              onChange={(e) => setType(e.target.value)}
              className={SELECT_CLASS}
            >
              <option value="">{t("allTypes")}</option>
              {SUPPLIER_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Row 2 — category + sub-category + worked + statut */}
          <div className="flex flex-col gap-1">
            <Label htmlFor="f-category">{tCatalog("categoryLabel")}</Label>
            <select
              id="f-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={SELECT_CLASS}
            >
              <option value="">{tCatalog("allCategories")}</option>
              {PRODUCT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {/* Sub-category — flat alphabetical; cascading deferred per CLAUDE.md */}
          <div className="flex flex-col gap-1">
            <Label htmlFor="f-subCategory">{tCatalog("subCategoryLabel")}</Label>
            <select
              id="f-subCategory"
              value={subCategory}
              onChange={(e) => setSubCategory(e.target.value)}
              className={SELECT_CLASS}
            >
              <option value="">{tCatalog("allSubCategories")}</option>
              {ALL_SUBCATEGORIES.map((sc) => (
                <option key={sc} value={sc}>
                  {sc}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="f-worked">{t("workedWithLabel")}</Label>
            <select
              id="f-worked"
              value={worked}
              onChange={(e) => setWorked(e.target.value)}
              className={SELECT_CLASS}
            >
              <option value="">{t("all")}</option>
              <option value="yes">{t("yes")}</option>
              <option value="no">{t("no")}</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="f-statut">{t("statusLabel")}</Label>
            <select
              id="f-statut"
              value={statut}
              onChange={(e) => setStatut(e.target.value)}
              className={SELECT_CLASS}
            >
              <option value="">{t("all")}</option>
              {SUPPLIER_STATUT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Action row — spans full grid width */}
          <div className="flex items-end gap-2 md:col-span-3 lg:col-span-4">
            <Button type="submit">{tCatalog("applyFilters")}</Button>
            {hasFilters && (
              <Button type="button" variant="outline" onClick={handleClear}>
                {tCatalog("clearFilters")}
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
