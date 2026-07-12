// /dashboard/purchase-requests/[poId] — PO detail: execution checklist
// grouped by source (STOCK first, then one card per supplier).
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { formatDateISO, formatDZD } from "@/lib/format";
import { MarkCompletedButton } from "./MarkCompletedButton";

interface PageProps {
  params: Promise<{ poId: string }>;
  searchParams: Promise<{ from?: string }>;
}

export default async function PurchaseRequestDetailPage({
  params,
  searchParams,
}: PageProps) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);

  const { poId } = await params;
  const { from } = await searchParams;
  const tCommon = await getTranslations("common");
  const tNav = await getTranslations("nav");
  const tPrHistory = await getTranslations("prHistory");

  const po = await prisma.procurementOrder.findUnique({
    where: { id: poId },
    include: {
      order: {
        select: {
          id: true,
          clientName: true,
          clientEmail: true,
          clientPhone: true,
          confirmedAt: true,
        },
      },
      completedBy: {
        select: { id: true, name: true },
      },
      lines: {
        orderBy: [{ sourceKind: "asc" }, { productCode: "asc" }],
        include: {
          supplier: {
            select: {
              id: true,
              name: true,
              wilaya: true,
              contactPhone: true,
              contactEmail: true,
            },
          },
        },
      },
    },
  });

  if (!po) notFound();

  // Group lines: STOCK first, then one section per supplier.
  type Line = (typeof po.lines)[number];

  const stockLines: Line[] = [];
  const supplierGroups = new Map<
    string,
    {
      displayName: string;
      supplier: Line["supplier"] | null;
      lines: Line[];
    }
  >();

  for (const line of po.lines) {
    if (line.sourceKind === "STOCK") {
      stockLines.push(line);
    } else {
      // Soft-deleted supplier: supplierId still exists as FK but supplier
      // relation may be null if hard-deleted (shouldn't happen — we use
      // soft-delete). Fall back to supplierNameSnapshot as the group key.
      const key =
        line.supplierId ??
        `snapshot:${line.supplierNameSnapshot ?? "unknown"}`;
      const displayName =
        line.supplier?.name ?? line.supplierNameSnapshot ?? "Unknown supplier";
      const existing = supplierGroups.get(key);
      if (existing) {
        existing.lines.push(line);
      } else {
        supplierGroups.set(key, {
          displayName,
          supplier: line.supplier,
          lines: [line],
        });
      }
    }
  }

  // Number arithmetic for display subtotals — Decimal.toNumber() is exact
  // for values in this range (12,2 precision, reasonable order sizes).
  const sumLines = (lines: Line[]) =>
    lines.reduce((acc, l) => acc + Number(l.totalPrice), 0);

  const stockSubtotal = stockLines.length > 0 ? sumLines(stockLines) : null;
  const supplierGroupArr = Array.from(supplierGroups.values());
  const grandTotal = sumLines(po.lines);

  const backHref =
    from === "history"
      ? "/dashboard/purchase-requests/history"
      : "/dashboard/purchase-requests";
  const backLabel = tCommon("backTo", {
    destination:
      from === "history" ? tPrHistory("title") : tNav("purchaseRequests"),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Link
            href={backHref}
            className="text-sm text-muted-foreground hover:underline"
          >
            {backLabel}
          </Link>
          <h1 className="text-2xl font-bold text-foreground">
            Purchase Request
          </h1>
          <p className="text-muted-foreground">
            Order #{po.order.id.slice(-8).toUpperCase()} —{" "}
            {po.order.clientName}
          </p>
        </div>

        {po.isCompleted ? (
          <Badge className="bg-green-100 text-green-900">
            Completed{po.completedAt ? ` on ${formatDateISO(po.completedAt)}` : ""}
            {po.completedBy ? ` by ${po.completedBy.name}` : ""}
          </Badge>
        ) : (
          <MarkCompletedButton poId={po.id} />
        )}
      </div>

      {/* Order context */}
      <Card>
        <CardHeader>
          <CardTitle>Order Context</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-muted-foreground">Client</p>
            <p className="font-medium">{po.order.clientName}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Confirmed</p>
            <p className="font-medium">{formatDateISO(po.order.confirmedAt)}</p>
          </div>
          {po.order.clientEmail && (
            <div>
              <p className="text-muted-foreground">Email</p>
              <p className="font-medium">{po.order.clientEmail}</p>
            </div>
          )}
          {po.order.clientPhone && (
            <div>
              <p className="text-muted-foreground">Phone</p>
              <p className="font-medium">{po.order.clientPhone}</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* STOCK lines — informational, no action needed */}
      {stockLines.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>
              From Stock (Djawahir){" "}
              <Badge variant="outline" className="ml-2">
                Informational
              </Badge>
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              Items drawn from existing inventory — no procurement action
              needed.
            </p>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product code</TableHead>
                  <TableHead>Product name</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  <TableHead className="text-right">Unit price</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stockLines.map((line) => (
                  <TableRow key={line.id}>
                    <TableCell className="font-mono text-xs">
                      {line.productCode}
                    </TableCell>
                    <TableCell>{line.productName}</TableCell>
                    <TableCell className="text-right">{line.quantity}</TableCell>
                    <TableCell className="text-right">
                      {formatDZD(Number(line.unitPrice))}
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      {formatDZD(Number(line.totalPrice))}
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="text-right font-medium text-muted-foreground"
                  >
                    Stock subtotal:
                  </TableCell>
                  <TableCell className="text-right font-bold">
                    {stockSubtotal !== null ? formatDZD(stockSubtotal) : "—"}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Supplier sections */}
      {supplierGroupArr.length > 0 && (
        <div className="space-y-1">
          <h2 className="text-xl font-semibold text-foreground">
            Suppliers to contact
          </h2>
          <p className="text-sm text-muted-foreground">
            Items to procure, grouped by supplier.
          </p>
        </div>
      )}

      {supplierGroupArr.map((group) => {
        const subtotal = sumLines(group.lines);
        return (
          <Card key={group.displayName}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                {group.displayName}
                {group.supplier?.wilaya && (
                  <Badge variant="secondary">{group.supplier.wilaya}</Badge>
                )}
                {!group.supplier && (
                  <Badge variant="destructive">Supplier deleted</Badge>
                )}
              </CardTitle>
              {group.supplier && (
                <div className="flex flex-wrap gap-4 text-sm text-muted-foreground">
                  {group.supplier.contactPhone && (
                    <span>{group.supplier.contactPhone}</span>
                  )}
                  {group.supplier.contactEmail && (
                    <span>{group.supplier.contactEmail}</span>
                  )}
                </div>
              )}
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product code</TableHead>
                    <TableHead>Product name</TableHead>
                    <TableHead className="text-right">Quantity</TableHead>
                    <TableHead className="text-right">Unit price</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {group.lines.map((line) => (
                    <TableRow key={line.id}>
                      <TableCell className="font-mono text-xs">
                        {line.productCode}
                      </TableCell>
                      <TableCell>{line.productName}</TableCell>
                      <TableCell className="text-right">
                        {line.quantity}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatDZD(Number(line.unitPrice))}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {formatDZD(Number(line.totalPrice))}
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="text-right font-medium text-muted-foreground"
                    >
                      Subtotal:
                    </TableCell>
                    <TableCell className="text-right font-bold">
                      {formatDZD(subtotal)}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        );
      })}

      {/* Grand total */}
      <Card>
        <CardContent className="flex items-center justify-between py-4">
          <span className="text-lg font-semibold text-foreground">
            Grand total
          </span>
          <span className="text-2xl font-bold">
            {formatDZD(grandTotal)}
          </span>
        </CardContent>
      </Card>
    </div>
  );
}
