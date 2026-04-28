import Link from "next/link";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { buttonVariants } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DeleteSupplierButton } from "./DeleteSupplierButton";

const scoreFmt = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export default async function SuppliersListPage() {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);

  const suppliers = await prisma.supplier.findMany({
    where: { deletedAt: null },
    orderBy: { name: "asc" },
    include: { createdBy: { select: { id: true, name: true } } },
  });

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

      {suppliers.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-white p-12 text-center">
          <p className="text-slate-600">No suppliers yet.</p>
          <Link
            href="/dashboard/suppliers/new"
            className={buttonVariants({ className: "mt-4" })}
          >
            + New Supplier
          </Link>
        </div>
      ) : (
        <div className="rounded-lg border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Contact Email</TableHead>
                <TableHead>Contact Phone</TableHead>
                <TableHead className="text-right">Payment Flex</TableHead>
                <TableHead className="text-right">Availability</TableHead>
                <TableHead className="text-right">Customer Service</TableHead>
                <TableHead>Created By</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {suppliers.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  <TableCell className="text-slate-600">
                    {s.contactEmail ?? "—"}
                  </TableCell>
                  <TableCell className="text-slate-600">
                    {s.contactPhone ?? "—"}
                  </TableCell>
                  <TableCell className="text-right">
                    {scoreFmt.format(s.paymentFlexibilityScore)}
                  </TableCell>
                  <TableCell className="text-right">
                    {scoreFmt.format(s.availabilityScore)}
                  </TableCell>
                  <TableCell className="text-right">
                    {scoreFmt.format(s.customerServiceScore)}
                  </TableCell>
                  <TableCell className="text-slate-600">
                    {s.createdBy.name}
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
