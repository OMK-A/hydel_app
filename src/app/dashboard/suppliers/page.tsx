// /dashboard/suppliers — Supplier directory list with 7 filters.
// Server Component: reads searchParams, runs Prisma query, renders table.
// Filter UI lives in SuppliersFilterForm (Client Component) which uses
// router.push so this page re-runs without a full navigation.
import Link from "next/link";
import type {
  Prisma,
  SupplierStatut,
  SupplierTypeKind,
} from "@prisma/client";
import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  PRODUCT_CATEGORIES,
  PRODUCT_SUBCATEGORIES_BY_CATEGORY,
  SUPPLIER_STATUT_OPTIONS,
  SUPPLIER_TYPE_OPTIONS,
  WILAYAS,
} from "@/lib/supplier-constants";
import { DeleteSupplierButton } from "./DeleteSupplierButton";
import { SuppliersFilterForm } from "./SuppliersFilterForm";

const scoreFmt = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const SUPPLIER_TYPE_VALUES: SupplierTypeKind[] = [
  "IMPORTATEUR",
  "FABRICANT",
  "DISTRIBUTEUR",
  "REVENDEUR",
];
const SUPPLIER_STATUT_VALUES: SupplierStatut[] = [
  "INTERESSANT",
  "A_RAPPELER",
  "A_VISITER",
  "DEJA_AVANCE",
];

function pickType(raw: string | undefined): SupplierTypeKind | null {
  if (!raw) return null;
  return (SUPPLIER_TYPE_VALUES as string[]).includes(raw)
    ? (raw as SupplierTypeKind)
    : null;
}

function pickStatut(raw: string | undefined): SupplierStatut | null {
  if (!raw) return null;
  return (SUPPLIER_STATUT_VALUES as string[]).includes(raw)
    ? (raw as SupplierStatut)
    : null;
}

type PageProps = {
  searchParams: Promise<{
    wilaya?: string;
    type?: string;
    worked?: string;
    statut?: string;
    supplierId?: string;
    category?: string;
    subCategory?: string;
  }>;
};

export default async function SuppliersListPage({ searchParams }: PageProps) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const t = await getTranslations("suppliersList");
  const tNav = await getTranslations("nav");
  const tCommon = await getTranslations("common");
  const tOrders = await getTranslations("orders");
  const tList = await getTranslations("listCommon");
  const sp = await searchParams;

  const ALL_SUBCATEGORIES = Array.from(
    new Set(Object.values(PRODUCT_SUBCATEGORIES_BY_CATEGORY).flat())
  ).sort();

  const supplierIdFilter = sp.supplierId?.trim() || null;
  const categoryFilter =
    sp.category && (PRODUCT_CATEGORIES as readonly string[]).includes(sp.category)
      ? sp.category
      : null;
  const subCategoryFilter =
    sp.subCategory && ALL_SUBCATEGORIES.includes(sp.subCategory)
      ? sp.subCategory
      : null;
  const wilayaFilter =
    sp.wilaya && (WILAYAS as readonly string[]).includes(sp.wilaya)
      ? sp.wilaya
      : null;
  const typeFilter = pickType(sp.type);
  const statutFilter = pickStatut(sp.statut);
  const workedFilter =
    sp.worked === "yes" ? true : sp.worked === "no" ? false : null;

  const where: Prisma.SupplierWhereInput = {
    deletedAt: null,
    ...(supplierIdFilter ? { id: supplierIdFilter } : {}),
    ...(categoryFilter && !subCategoryFilter
      ? { categoryCoverage: { some: { category: categoryFilter } } }
      : {}),
    ...(categoryFilter && subCategoryFilter
      ? { categoryCoverage: { some: { category: categoryFilter, subCategory: subCategoryFilter } } }
      : {}),
    ...(wilayaFilter ? { wilaya: wilayaFilter } : {}),
    ...(workedFilter !== null ? { workedWithBefore: workedFilter } : {}),
    ...(typeFilter ? { types: { some: { type: typeFilter } } } : {}),
    ...(statutFilter ? { statuts: { some: { statut: statutFilter } } } : {}),
  };

  const suppliers = await prisma.supplier.findMany({
    where,
    orderBy: { name: "asc" },
    take: 200,
    include: {
      createdBy: { select: { id: true, name: true } },
      types: { select: { type: true } },
      statuts: { select: { statut: true } },
    },
  });

  // Used to pre-fill the combobox trigger on initial load when supplierId
  // is already in the URL. The matching supplier is already in results.
  const supplierNameForCombobox =
    supplierIdFilter
      ? (suppliers.find((s) => s.id === supplierIdFilter)?.name ?? "")
      : "";

  const hasFilters = Boolean(
    supplierIdFilter ||
      categoryFilter ||
      subCategoryFilter ||
      wilayaFilter ||
      typeFilter ||
      statutFilter ||
      workedFilter !== null
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-foreground">{tNav("suppliers")}</h1>
        <Link
          href="/dashboard/suppliers/new"
          className={buttonVariants()}
        >
          {t("newSupplier")}
        </Link>
      </div>

      <SuppliersFilterForm
        initialSupplierId={supplierIdFilter}
        initialSupplierName={supplierNameForCombobox}
        initialCategory={categoryFilter ?? ""}
        initialSubCategory={subCategoryFilter ?? ""}
        initialWilaya={wilayaFilter ?? ""}
        initialType={typeFilter ?? ""}
        initialWorked={
          workedFilter === true ? "yes" : workedFilter === false ? "no" : ""
        }
        initialStatut={statutFilter ?? ""}
      />

      {suppliers.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-12 text-center">
          <p className="text-muted-foreground">
            {hasFilters
              ? t("noMatchFilters")
              : t("noSuppliersYet")}
          </p>
          {!hasFilters && (
            <Link
              href="/dashboard/suppliers/new"
              className={buttonVariants({ className: "mt-4" })}
            >
              {t("newSupplier")}
            </Link>
          )}
        </div>
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tOrders("name")}</TableHead>
                <TableHead>{t("wilaya")}</TableHead>
                <TableHead>{t("types")}</TableHead>
                <TableHead>{tList("status")}</TableHead>
                <TableHead className="text-right">{t("scoresPAC")}</TableHead>
                <TableHead>{t("worked")}</TableHead>
                <TableHead className="text-right">{tList("actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {suppliers.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {s.wilaya ?? "—"}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {s.types.length === 0 ? (
                        <span className="text-xs text-muted-foreground">—</span>
                      ) : (
                        s.types.map((t) => (
                          <Badge
                            key={t.type}
                            variant="secondary"
                            className="bg-blue-100 text-blue-800"
                          >
                            {SUPPLIER_TYPE_OPTIONS.find(
                              (o) => o.value === t.type
                            )?.label ?? t.type}
                          </Badge>
                        ))
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {s.statuts.length === 0 ? (
                        <span className="text-xs text-muted-foreground">—</span>
                      ) : (
                        s.statuts.map((st) => (
                          <Badge
                            key={st.statut}
                            variant="secondary"
                            className="bg-amber-100 text-amber-800"
                          >
                            {SUPPLIER_STATUT_OPTIONS.find(
                              (o) => o.value === st.statut
                            )?.label ?? st.statut}
                          </Badge>
                        ))
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right text-xs text-foreground">
                    {scoreFmt.format(s.paymentFlexibilityScore)} /{" "}
                    {scoreFmt.format(s.availabilityScore)} /{" "}
                    {scoreFmt.format(s.customerServiceScore)}
                  </TableCell>
                  <TableCell>
                    {s.workedWithBefore ? (
                      <Badge
                        variant="secondary"
                        className="bg-emerald-100 text-emerald-800"
                      >
                        {t("yes")}
                      </Badge>
                    ) : (
                      <Badge
                        variant="secondary"
                        className="bg-slate-200 text-slate-700"
                      >
                        {t("no")}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <Link
                        href={`/dashboard/suppliers/${s.id}/edit`}
                        className="text-sm font-medium text-indigo-600 hover:underline"
                      >
                        {tCommon("edit")}
                      </Link>
                      <DeleteSupplierButton
                        supplierId={s.id}
                        supplierName={s.name}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
