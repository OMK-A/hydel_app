// /dashboard/purchase-requests — Purchasing's active PO execution queue.
// POs are auto-generated when Sales confirms an order that has allocations.
import Link from "next/link";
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
import { buttonVariants } from "@/components/ui/button";
import { formatDateISO } from "@/lib/format";

export default async function PurchaseRequestsListPage() {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const t = await getTranslations("purchaseRequestsList");
  const tOrders = await getTranslations("orders");
  const tList = await getTranslations("listCommon");

  const orders = await prisma.procurementOrder.findMany({
    where: { isCompleted: false },
    orderBy: { createdAt: "desc" },
    include: {
      order: {
        select: { id: true, clientName: true, confirmedAt: true },
      },
      _count: {
        select: { lines: true },
      },
    },
  });

  // Distinct supplier count per PO (SUPPLIER lines only)
  const supplierCounts = await Promise.all(
    orders.map(async (po) => {
      const rows = await prisma.procurementOrderLine.findMany({
        where: { procurementOrderId: po.id, sourceKind: "SUPPLIER" },
        select: { supplierId: true },
        distinct: ["supplierId"],
      });
      return { poId: po.id, count: rows.length };
    })
  );
  const supplierCountMap = new Map(
    supplierCounts.map((s) => [s.poId, s.count])
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">
            {t("title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("description")}
          </p>
        </div>
        <Link
          href="/dashboard/purchase-requests/history"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          {tList("viewHistoryArrow")}
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("activeTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          {orders.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">
              {t("noActiveRequests")}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tOrders("client")}</TableHead>
                  <TableHead>{t("orderConfirmed")}</TableHead>
                  <TableHead className="text-center">{t("lineItems")}</TableHead>
                  <TableHead className="text-center">{t("suppliers")}</TableHead>
                  <TableHead className="text-right">{tList("action")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.map((po) => (
                  <TableRow key={po.id}>
                    <TableCell className="font-medium">
                      {po.order.clientName}
                    </TableCell>
                    <TableCell>{formatDateISO(po.order.confirmedAt)}</TableCell>
                    <TableCell className="text-center">
                      {po._count.lines}
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge variant="secondary">
                        {supplierCountMap.get(po.id) ?? 0}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`/dashboard/purchase-requests/${po.id}`}
                        className={buttonVariants({
                          variant: "outline",
                          size: "sm",
                        })}
                      >
                        {tList("view")}
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
