// SupplierForm — used for both create and edit. Six sections, each in
// a Card: Identity & scoring · Location · Supplier types · Extended
// contact (with multi-phone editor) · Commercial tracking (date pickers
// + status checkboxes + workedWithBefore) · Brand coverage (12 family
// inputs) · Category coverage (cascading category → sub-category
// picker, displayed as removable chip groups).
//
// On submit: POST /api/suppliers (create) or PATCH /api/suppliers/[id]
// (edit). Array fields use replace-strategy server-side so the form
// just sends the desired state.
"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { SupplierStatut, SupplierTypeKind } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  PRODUCT_CATEGORIES,
  SUPPLIER_BRAND_FAMILIES,
  SUPPLIER_STATUT_OPTIONS,
  SUPPLIER_TYPE_OPTIONS,
  WILAYAS,
  subCategoriesFor,
} from "@/lib/supplier-constants";
import { Trash2Icon, PlusIcon } from "lucide-react";

// ──────────────────────────────────────────────────────────────────────────
// Form value shapes
// ──────────────────────────────────────────────────────────────────────────

export type SupplierFormValues = {
  name: string;
  contactEmail: string;
  contactPhone: string;
  paymentFlexibilityScore: string;
  availabilityScore: string;
  customerServiceScore: string;

  wilaya: string;
  address: string;
  responsable: string;
  website: string;
  facebook: string;
  ouedkniss: string;
  fax: string;
  // ISO-style "YYYY-MM-DD" strings produced by <input type="date">. Empty
  // string means "not set". Stored as DateTime? in the DB.
  dateAppel: string;
  dateMission: string;
  lastComment: string;
  commentHistory: string;
  workedWithBefore: boolean;

  phones: { label: string; number: string }[];
  types: SupplierTypeKind[];
  statuts: SupplierStatut[];
  brandCoverageByFamily: Record<string, string>; // family -> free-text brand list
  categoryCoverage: { category: string; subCategory: string }[];
};

type Props =
  | {
      mode: "create";
      supplierId?: undefined;
      initialValues?: SupplierFormValues;
    }
  | {
      mode: "edit";
      supplierId: string;
      initialValues: SupplierFormValues;
    };

const defaults: SupplierFormValues = {
  name: "",
  contactEmail: "",
  contactPhone: "",
  paymentFlexibilityScore: "2.5",
  availabilityScore: "2.5",
  customerServiceScore: "2.5",
  wilaya: "",
  address: "",
  responsable: "",
  website: "",
  facebook: "",
  ouedkniss: "",
  fax: "",
  dateAppel: "",
  dateMission: "",
  lastComment: "",
  commentHistory: "",
  workedWithBefore: false,
  phones: [],
  types: [],
  statuts: [],
  brandCoverageByFamily: {},
  categoryCoverage: [],
};

// ──────────────────────────────────────────────────────────────────────────
// Component
// ──────────────────────────────────────────────────────────────────────────

export function SupplierForm(props: Props) {
  const router = useRouter();
  const t = useTranslations("supplierForm");
  const tCommon = useTranslations("common");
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

  // ── Phones helpers ───────────────────────────────────────────────────
  function addPhone() {
    setValues((prev) => {
      const nextIndex = prev.phones.length + 1;
      return {
        ...prev,
        phones: [
          ...prev.phones,
          { label: `Mob-${nextIndex}`, number: "" },
        ],
      };
    });
  }
  function updatePhone(
    idx: number,
    patch: Partial<{ label: string; number: string }>
  ) {
    setValues((prev) => ({
      ...prev,
      phones: prev.phones.map((p, i) => (i === idx ? { ...p, ...patch } : p)),
    }));
  }
  function removePhone(idx: number) {
    setValues((prev) => ({
      ...prev,
      phones: prev.phones.filter((_, i) => i !== idx),
    }));
  }

  // ── Types / Statuts toggling ─────────────────────────────────────────
  function toggleType(t: SupplierTypeKind, checked: boolean) {
    setValues((prev) => ({
      ...prev,
      types: checked
        ? [...prev.types, t]
        : prev.types.filter((x) => x !== t),
    }));
  }
  function toggleStatut(s: SupplierStatut, checked: boolean) {
    setValues((prev) => ({
      ...prev,
      statuts: checked
        ? [...prev.statuts, s]
        : prev.statuts.filter((x) => x !== s),
    }));
  }

  // ── Category coverage helpers ────────────────────────────────────────
  const [pickerCategory, setPickerCategory] = useState("");
  const [pickerSubCategory, setPickerSubCategory] = useState("");
  const subCatOptions = useMemo(
    () => subCategoriesFor(pickerCategory),
    [pickerCategory]
  );

  function addCategoryCoverage() {
    if (!pickerCategory || !pickerSubCategory) return;
    setValues((prev) => {
      const exists = prev.categoryCoverage.some(
        (c) =>
          c.category === pickerCategory && c.subCategory === pickerSubCategory
      );
      if (exists) return prev;
      return {
        ...prev,
        categoryCoverage: [
          ...prev.categoryCoverage,
          { category: pickerCategory, subCategory: pickerSubCategory },
        ],
      };
    });
    setPickerSubCategory("");
  }
  function removeCategoryCoverage(category: string, subCategory: string) {
    setValues((prev) => ({
      ...prev,
      categoryCoverage: prev.categoryCoverage.filter(
        (c) => !(c.category === category && c.subCategory === subCategory)
      ),
    }));
  }

  // Group existing coverage by category for the chip display.
  const groupedCoverage = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const c of values.categoryCoverage) {
      const subs = map.get(c.category) ?? [];
      subs.push(c.subCategory);
      map.set(c.category, subs);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [values.categoryCoverage]);

  // ── Submit ───────────────────────────────────────────────────────────
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const name = values.name.trim();
    if (!name) {
      setError(t("nameRequired"));
      return;
    }

    const scores = [
      values.paymentFlexibilityScore,
      values.availabilityScore,
      values.customerServiceScore,
    ].map((s) => Number(s));
    for (const s of scores) {
      if (!Number.isFinite(s) || s < 0 || s > 5) {
        setError(t("scoresInvalid"));
        return;
      }
    }

    // Sanitize array fields: drop blank phones, trim brand coverage, etc.
    const phones = values.phones
      .map((p) => ({ label: p.label.trim(), number: p.number.trim() }))
      .filter((p) => p.label.length > 0 && p.number.length > 0);

    const brandCoverage = Object.entries(values.brandCoverageByFamily)
      .map(([family, brands]) => ({
        family,
        brandNames: brands.trim(),
      }))
      .filter((b) => b.brandNames.length > 0);

    setSubmitting(true);
    const payload: Record<string, unknown> = {
      name,
      contactEmail: values.contactEmail.trim() || null,
      contactPhone: values.contactPhone.trim() || null,
      paymentFlexibilityScore: scores[0],
      availabilityScore: scores[1],
      customerServiceScore: scores[2],

      wilaya: values.wilaya.trim() || null,
      address: values.address.trim() || null,
      responsable: values.responsable.trim() || null,
      website: values.website.trim() || null,
      facebook: values.facebook.trim() || null,
      ouedkniss: values.ouedkniss.trim() || null,
      fax: values.fax.trim() || null,
      dateAppel: values.dateAppel || null,
      dateMission: values.dateMission || null,
      lastComment: values.lastComment.trim() || null,
      commentHistory: values.commentHistory.trim() || null,
      workedWithBefore: values.workedWithBefore,

      phones,
      types: values.types,
      statuts: values.statuts,
      brandCoverage,
      categoryCoverage: values.categoryCoverage,
    };

    const url =
      props.mode === "edit"
        ? `/api/suppliers/${props.supplierId}`
        : "/api/suppliers";
    const method = props.mode === "edit" ? "PATCH" : "POST";

    try {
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

      let message = t("saveFailed");
      try {
        const data = (await res.json()) as { error?: string };
        if (data.error) message = data.error;
      } catch {
        // keep default
      }
      setError(message);
      setSubmitting(false);
    } catch (err) {
      console.error("SupplierForm submit failed:", err);
      setError(t("networkError"));
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* ── Identity & scoring ───────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle>{t("identity.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="name">{t("identity.name")}</Label>
              <Input
                id="name"
                value={values.name}
                onChange={(e) => update("name", e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="contactEmail">{t("identity.contactEmail")}</Label>
              <Input
                id="contactEmail"
                type="email"
                value={values.contactEmail}
                onChange={(e) => update("contactEmail", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="contactPhone">{t("identity.contactPhone")}</Label>
              <Input
                id="contactPhone"
                value={values.contactPhone}
                onChange={(e) => update("contactPhone", e.target.value)}
              />
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            {t("identity.scoreHelperText")}
          </p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="paymentFlexibilityScore">
                {t("identity.paymentFlexibility")}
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
                {t("identity.availability")}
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
                {t("identity.customerService")}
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
        </CardContent>
      </Card>

      {/* ── Location ─────────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle>{t("location.title")}</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="wilaya">{t("location.wilaya")}</Label>
            <select
              id="wilaya"
              value={values.wilaya}
              onChange={(e) => update("wilaya", e.target.value)}
              className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <option value="">{t("location.selectWilayaPlaceholder")}</option>
              {WILAYAS.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="responsable">{t("location.contactPerson")}</Label>
            <Input
              id="responsable"
              value={values.responsable}
              onChange={(e) => update("responsable", e.target.value)}
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="address">{t("location.address")}</Label>
            <Textarea
              id="address"
              rows={2}
              value={values.address}
              onChange={(e) => update("address", e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {/* ── Types ──────────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle>{t("types.title")}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-4">
            {SUPPLIER_TYPE_OPTIONS.map((opt) => {
              const checked = values.types.includes(opt.value);
              return (
                <label
                  key={opt.value}
                  className="flex items-center gap-2 text-sm"
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={(c) => toggleType(opt.value, Boolean(c))}
                  />
                  {opt.label}
                </label>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* ── Extended contact info ────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle>{t("contact.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="fax">{t("contact.fax")}</Label>
              <Input
                id="fax"
                value={values.fax}
                onChange={(e) => update("fax", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="website">{t("contact.website")}</Label>
              <Input
                id="website"
                value={values.website}
                onChange={(e) => update("website", e.target.value)}
                placeholder="https://…"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="facebook">{t("contact.facebook")}</Label>
              <Input
                id="facebook"
                value={values.facebook}
                onChange={(e) => update("facebook", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ouedkniss">{t("contact.ouedkniss")}</Label>
              <Input
                id="ouedkniss"
                value={values.ouedkniss}
                onChange={(e) => update("ouedkniss", e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label>{t("contact.additionalPhones")}</Label>
            <div className="space-y-2">
              {values.phones.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  {t("contact.noAdditionalPhones")}
                </p>
              )}
              {values.phones.map((p, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-2 rounded-md border bg-muted p-2"
                >
                  <div className="col-span-4">
                    <Label className="text-xs">{t("contact.phoneLabel")}</Label>
                    <Input
                      value={p.label}
                      onChange={(e) =>
                        updatePhone(idx, { label: e.target.value })
                      }
                      placeholder={t("contact.phoneLabelPlaceholder")}
                    />
                  </div>
                  <div className="col-span-7">
                    <Label className="text-xs">{t("contact.phoneNumber")}</Label>
                    <Input
                      value={p.number}
                      onChange={(e) =>
                        updatePhone(idx, { number: e.target.value })
                      }
                    />
                  </div>
                  <div className="col-span-1 flex items-end justify-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => removePhone(idx)}
                      aria-label={t("contact.removePhoneAriaLabel")}
                    >
                      <Trash2Icon className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addPhone}
            >
              <PlusIcon className="mr-1 h-4 w-4" />
              {t("contact.addPhone")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* ── Commercial tracking ──────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle>{t("commercial.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="dateAppel">{t("commercial.dateOfCall")}</Label>
              <Input
                id="dateAppel"
                type="date"
                value={values.dateAppel}
                onChange={(e) => update("dateAppel", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dateMission">{t("commercial.dateOfMeeting")}</Label>
              <Input
                id="dateMission"
                type="date"
                value={values.dateMission}
                onChange={(e) => update("dateMission", e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label>{t("commercial.statusFlags")}</Label>
            <div className="flex flex-wrap gap-4">
              {SUPPLIER_STATUT_OPTIONS.map((opt) => {
                const checked = values.statuts.includes(opt.value);
                return (
                  <label
                    key={opt.value}
                    className="flex items-center gap-2 text-sm"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(c) =>
                        toggleStatut(opt.value, Boolean(c))
                      }
                    />
                    {opt.label}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="lastComment">{t("commercial.lastComment")}</Label>
            <Textarea
              id="lastComment"
              rows={3}
              value={values.lastComment}
              onChange={(e) => update("lastComment", e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="commentHistory">{t("commercial.commentHistory")}</Label>
            <Textarea
              id="commentHistory"
              rows={6}
              value={values.commentHistory}
              onChange={(e) => update("commentHistory", e.target.value)}
            />
          </div>

          <label className="flex items-start gap-2 text-sm">
            <Checkbox
              checked={values.workedWithBefore}
              onCheckedChange={(c) =>
                update("workedWithBefore", Boolean(c))
              }
            />
            <span>
              {t("commercial.workedWithBefore")}
              <p className="text-xs text-muted-foreground">
                {t("commercial.workedWithBeforeHelper")}
              </p>
            </span>
          </label>
        </CardContent>
      </Card>

      {/* ── Brand coverage ──────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle>{t("brand.title")}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-3 text-sm text-muted-foreground">
            {t("brand.helperText")}
          </p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {SUPPLIER_BRAND_FAMILIES.map((family) => (
              <div key={family} className="space-y-1">
                <Label htmlFor={`brand-${family}`} className="text-xs">
                  {family}
                </Label>
                <Input
                  id={`brand-${family}`}
                  value={values.brandCoverageByFamily[family] ?? ""}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      brandCoverageByFamily: {
                        ...prev.brandCoverageByFamily,
                        [family]: e.target.value,
                      },
                    }))
                  }
                  placeholder={t("brand.placeholderExample")}
                />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* ── Category coverage ───────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle>{t("category.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {t("category.helperText")}
          </p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="space-y-1 md:col-span-5">
              <Label htmlFor="picker-cat" className="text-xs">
                {t("category.categoryLabel")}
              </Label>
              <select
                id="picker-cat"
                value={pickerCategory}
                onChange={(e) => {
                  setPickerCategory(e.target.value);
                  setPickerSubCategory("");
                }}
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <option value="">{t("category.selectCategoryPlaceholder")}</option>
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1 md:col-span-5">
              <Label htmlFor="picker-sub" className="text-xs">
                {t("category.subCategoryLabel")}
              </Label>
              <select
                id="picker-sub"
                value={pickerSubCategory}
                onChange={(e) => setPickerSubCategory(e.target.value)}
                disabled={!pickerCategory}
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
              >
                <option value="">{t("category.selectSubCategoryPlaceholder")}</option>
                {subCatOptions.map((sc) => (
                  <option key={sc} value={sc}>
                    {sc}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end md:col-span-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addCategoryCoverage}
                disabled={!pickerCategory || !pickerSubCategory}
              >
                <PlusIcon className="mr-1 h-4 w-4" />
                {t("category.addCoverage")}
              </Button>
            </div>
          </div>

          {groupedCoverage.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("category.noCoverageYet")}</p>
          ) : (
            <div className="space-y-2">
              {groupedCoverage.map(([category, subs]) => (
                <div
                  key={category}
                  className="rounded-md border bg-muted p-2"
                >
                  <p className="text-xs font-semibold uppercase text-foreground">
                    {category}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {subs.map((sc) => (
                      <Badge
                        key={sc}
                        variant="secondary"
                        className="bg-card"
                      >
                        <span>{sc}</span>
                        <button
                          type="button"
                          onClick={() => removeCategoryCoverage(category, sc)}
                          aria-label={t("category.removeCoverageAriaLabel", {
                            category,
                            subCategory: sc,
                          })}
                          className="ml-1 text-muted-foreground hover:text-red-600"
                        >
                          ×
                        </button>
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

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
          {tCommon("cancel")}
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting
            ? t("saving")
            : props.mode === "edit"
              ? t("saveChanges")
              : t("createSupplier")}
        </Button>
      </div>
    </form>
  );
}
