// /dashboard/suppliers/products — Product Catalog browse. Picking a
// productCode in the combobox naturally surfaces every supplier
// offering it (sorted by unitPrice asc), with a per-row inline rank
// score using the same weights as SupplierRankingService. The
// duplicated formula is intentional — keeps this page decoupled from
// the service so it can compute scores across MANY products in one
// query without N round-trips.
import Link from "next/link";
import type { Prisma } from "@prisma/client";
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
} from "@/lib/supplier-constants";
import { formatDZD } from "@/lib/format";
import { CatalogProductPicker } from "./CatalogProductPicker";

const scoreFmt = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// Locked weights — same values + ordering as SupplierRankingService.
// Duplicated intentionally per task scope (read-only display, no
// service coupling).
const W_PAYMENT = 0.4;
const W_AVAILABILITY = 0.3;
const W_PRICE = 0.2;
const W_CUSTOMER = 0.1;

/**
 * Same min-max-to-5 mapping as SupplierRankingService.computePriceScore.
 * Duplicated here so the catalog page stays decoupled from the service.
 */
function priceScoreFor(price: number, allPrices: number[]): number {
  if (allPrices.length === 0) return 0;
  const min = Math.min(...allPrices);
  const max = Math.max(...allPrices);
  if (min === max) return 1.0;
  return ((max - price) / (max - min)) * 5;
}

// All sub-categories from every category, flattened + de-duped + sorted.
// Plain HTML can't cascade selects from a Server Component without
// client JS — accept a flat list for v1.
const ALL_SUBCATEGORIES = Array.from(
  new Set(Object.values(PRODUCT_SUBCATEGORIES_BY_CATEGORY).flat())
).sort();

type PageProps = {
  searchParams: Promise<{
    productCode?: string;
    category?: string;
    subCategory?: string;
    supplierId?: string;
  }>;
};

export default async function SupplierProductsCatalogPage({
  searchParams,
}: PageProps) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const sp = await searchParams;

  const productCode = sp.productCode?.trim() ?? "";
  const category =
    sp.category && (PRODUCT_CATEGORIES as readonly string[]).includes(sp.category)
      ? sp.category
      : "";
  const subCategory =
    sp.subCategory && ALL_SUBCATEGORIES.includes(sp.subCategory)
      ? sp.subCategory
      : "";
  const supplierIdFilter = sp.supplierId?.trim() ?? "";

  // If category / sub-category filter is set, narrow to suppliers whose
  // SupplierCategoryCoverage rows include it. (One round-trip; the
  // result is folded into the where clause.)
  let supplierIdInclusion: string[] | null = null;
  if (category || subCategory) {
    const coverageRows = await prisma.supplierCategoryCoverage.findMany({
      where: {
        ...(category ? { category } : {}),
        ...(subCategory ? { subCategory } : {}),
      },
      select: { supplierId: true },
    });
    supplierIdInclusion = Array.from(
      new Set(coverageRows.map((r) => r.supplierId))
    );
    // No supplier covers this filter combo → guarantee zero results.
    if (supplierIdInclusion.length === 0) supplierIdInclusion = ["__none__"];
  }

  const where: Prisma.SupplierProductWhereInput = {
    supplier: { deletedAt: null },
    // Exact match: combobox always returns a real productCode value;
    // the previous OR-contains was for a free-text input that no longer
    // exists.
    ...(productCode ? { productCode } : {}),
    ...(supplierIdFilter ? { supplierId: supplierIdFilter } : {}),
    ...(supplierIdInclusion ? { supplierId: { in: supplierIdInclusion } } : {}),
  };

  const products = await prisma.supplierProduct.findMany({
    where,
    include: {
      supplier: {
        select: {
          id: true,
          name: true,
          wilaya: true,
          workedWithBefore: true,
          paymentFlexibilityScore: true,
          availabilityScore: true,
          customerServiceScore: true,
        },
      },
    },
    orderBy: [{ productCode: "asc" }, { unitPrice: "asc" }],
    take: 500,
  });

  // Group competing prices by productCode for the inline rank score.
  const pricesByCode = new Map<string, number[]>();
  for (const p of products) {
    const code = p.productCode;
    const arr = pricesByCode.get(code) ?? [];
    arr.push(Number(p.unitPrice));
    pricesByCode.set(code, arr);
  }

  // Project to a JSON-safe row shape with the inline score precomputed.
  const rows = products.map((p) => {
    const price = Number(p.unitPrice);
    const ps = priceScoreFor(price, pricesByCode.get(p.productCode) ?? [price]);
    const score =
      W_PAYMENT * p.supplier.paymentFlexibilityScore +
      W_AVAILABILITY * p.supplier.availabilityScore +
      W_PRICE * ps +
      W_CUSTOMER * p.supplier.customerServiceScore;
    return {
      id: p.id,
      productCode: p.productCode,
      productName: p.productName,
      unitPrice: price,
      score,
      supplier: {
        id: p.supplier.id,
        name: p.supplier.name,
        wilaya: p.supplier.wilaya,
        workedWithBefore: p.supplier.workedWithBefore,
      },
    };
  });

  const distinctSupplierCount = new Set(rows.map((r) => r.supplier.id)).size;

  // For the supplier filter dropdown — every active supplier.
  const suppliersForFilter = await prisma.supplier.findMany({
    where: { deletedAt: null },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

  const hasFilters = Boolean(
    productCode || category || subCategory || supplierIdFilter
  );

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-slate-900">Product Catalog</h1>
        <p className="text-sm text-slate-500">
          Browse all products across all suppliers. Pick a product code to
          see suppliers ranked for that product, or filter by category,
          sub-category, or supplier.
        </p>
      </div>

      {/* Product picker — Client Component pushing to ?productCode=…
          while preserving the other filter params. Lives outside the
          GET form below because it navigates on its own. */}
      <div className="rounded-lg border bg-white p-3">
        <p className="mb-2 text-xs text-slate-600">Pick a product</p>
        <CatalogProductPicker
          initialProductCode={productCode || undefined}
        />
      </div>

      {/* Filters — plain GET form, no client state. */}
      <form
        method="get"
        className="flex flex-wrap items-end gap-3 rounded-lg border bg-white p-3"
      >
        {/* Preserve the picked productCode through this form submit so
            applying a category/supplier filter doesn't drop it. */}
        {productCode && (
          <input type="hidden" name="productCode" value={productCode} />
        )}

        <div className="flex flex-col gap-1">
          <label htmlFor="f-cat" className="text-xs text-slate-600">
            Category
          </label>
          <select
            id="f-cat"
            name="category"
            defaultValue={category}
            className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <option value="">All categories</option>
            {PRODUCT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="f-sub" className="text-xs text-slate-600">
            Sub-category
          </label>
          <select
            id="f-sub"
            name="subCategory"
            defaultValue={subCategory}
            className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <option value="">All sub-categories</option>
            {ALL_SUBCATEGORIES.map((sc) => (
              <option key={sc} value={sc}>
                {sc}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="f-sup" className="text-xs text-slate-600">
            Supplier
          </label>
          <select
            id="f-sup"
            name="supplierId"
            defaultValue={supplierIdFilter}
            className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <option value="">All suppliers</option>
            {suppliersForFilter.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <button type="submit" className={buttonVariants({ size: "sm" })}>
          Apply filters
        </button>
        {hasFilters && (
          <Link
            href="/dashboard/suppliers/products"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Clear filters
          </Link>
        )}
      </form>

      <p className="text-sm text-slate-600">
        Showing <b>{rows.length}</b> product{rows.length === 1 ? "" : "s"} from{" "}
        <b>{distinctSupplierCount}</b> supplier
        {distinctSupplierCount === 1 ? "" : "s"}.
        {rows.length === 500 && (
          <span className="ml-1 text-amber-700">
            (capped at 500 — narrow your filters to see more)
          </span>
        )}
      </p>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-white p-12 text-center">
          <p className="text-slate-600">
            {productCode
              ? `No suppliers offer product code ${productCode}.`
              : "No products match these filters. Try clearing them."}
          </p>
        </div>
      ) : (
        <div className="rounded-lg border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product code</TableHead>
                <TableHead>Product name</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead>Wilaya</TableHead>
                <TableHead>Worked?</TableHead>
                <TableHead className="text-right">Unit price</TableHead>
                <TableHead className="text-right">Score</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-mono text-xs">
                    {r.productCode}
                  </TableCell>
                  <TableCell className="font-medium">{r.productName}</TableCell>
                  <TableCell className="text-slate-700">
                    {r.supplier.name}
                  </TableCell>
                  <TableCell className="text-slate-600">
                    {r.supplier.wilaya ?? "—"}
                  </TableCell>
                  <TableCell>
                    {r.supplier.workedWithBefore ? (
                      <Badge
                        variant="secondary"
                        className="bg-emerald-100 text-emerald-800"
                      >
                        Yes
                      </Badge>
                    ) : (
                      <Badge
                        variant="secondary"
                        className="bg-slate-200 text-slate-700"
                      >
                        No
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {formatDZD(r.unitPrice)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {scoreFmt.format(r.score)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Link
                      href={`/dashboard/suppliers/${r.supplier.id}/edit`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm font-medium text-indigo-600 hover:underline"
                    >
                      Open supplier
                    </Link>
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
