// /dashboard/suppliers — Supplier directory list with V2 filters
// (Wilaya, Type, Worked, Statut). Plain GET form for filters — no
// client state, no JS needed; the URL is the state.
import Link from "next/link";
import type {
  Prisma,
  SupplierStatut,
  SupplierTypeKind,
} from "@prisma/client";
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
  SUPPLIER_STATUT_OPTIONS,
  SUPPLIER_TYPE_OPTIONS,
  WILAYAS,
} from "@/lib/supplier-constants";
import { DeleteSupplierButton } from "./DeleteSupplierButton";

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
  }>;
};

export default async function SuppliersListPage({ searchParams }: PageProps) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const sp = await searchParams;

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

  const hasFilters = Boolean(
    wilayaFilter || typeFilter || statutFilter || workedFilter !== null
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-900">Suppliers</h1>
        <Link
          href="/dashboard/suppliers/new"
          className={buttonVariants()}
        >
          + New Supplier
        </Link>
      </div>

      {/* Filters — plain GET form, no client state. */}
      <form
        method="get"
        className="flex flex-wrap items-end gap-3 rounded-lg border bg-white p-3"
      >
        <div className="flex flex-col gap-1">
          <label htmlFor="f-wilaya" className="text-xs text-slate-600">
            Wilaya
          </label>
          <select
            id="f-wilaya"
            name="wilaya"
            defaultValue={wilayaFilter ?? ""}
            className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <option value="">All wilayas</option>
            {WILAYAS.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="f-type" className="text-xs text-slate-600">
            Type
          </label>
          <select
            id="f-type"
            name="type"
            defaultValue={typeFilter ?? ""}
            className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <option value="">All types</option>
            {SUPPLIER_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="f-worked" className="text-xs text-slate-600">
            Worked with
          </label>
          <select
            id="f-worked"
            name="worked"
            defaultValue={
              workedFilter === true ? "yes" : workedFilter === false ? "no" : ""
            }
            className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <option value="">All</option>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="f-statut" className="text-xs text-slate-600">
            Status
          </label>
          <select
            id="f-statut"
            name="statut"
            defaultValue={statutFilter ?? ""}
            className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <option value="">All</option>
            {SUPPLIER_STATUT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="submit"
          className={buttonVariants({ size: "sm" })}
        >
          Apply filters
        </button>
        {hasFilters && (
          <Link
            href="/dashboard/suppliers"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Clear filters
          </Link>
        )}
      </form>

      {suppliers.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-white p-12 text-center">
          <p className="text-slate-600">
            {hasFilters
              ? "No suppliers match the selected filters."
              : "No suppliers yet."}
          </p>
          {!hasFilters && (
            <Link
              href="/dashboard/suppliers/new"
              className={buttonVariants({ className: "mt-4" })}
            >
              + New Supplier
            </Link>
          )}
        </div>
      ) : (
        <div className="rounded-lg border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Wilaya</TableHead>
                <TableHead>Types</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Scores (P / A / C)</TableHead>
                <TableHead>Worked?</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {suppliers.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  <TableCell className="text-slate-600">
                    {s.wilaya ?? "—"}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {s.types.length === 0 ? (
                        <span className="text-xs text-slate-400">—</span>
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
                        <span className="text-xs text-slate-400">—</span>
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
                  <TableCell className="text-right text-xs text-slate-700">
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
                    <div className="flex items-center justify-end gap-2">
                      <Link
                        href={`/dashboard/suppliers/${s.id}/edit`}
                        className="text-sm font-medium text-indigo-600 hover:underline"
                      >
                        Edit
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
