// /dashboard/purchase-requests/history — completed POs. Read-only.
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
import { buttonVariants } from "@/components/ui/button";
import { formatDateISO } from "@/lib/format";

export default async function PurchaseRequestsHistoryPage() {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const t = await getTranslations("prHistory");
  const tOrders = await getTranslations("orders");
  const tList = await getTranslations("listCommon");

  const orders = await prisma.procurementOrder.findMany({
    where: { isCompleted: true },
    orderBy: { completedAt: "desc" },
    include: {
      order: {
        select: { clientName: true },
      },
      completedBy: {
        select: { name: true },
      },
      _count: {
        select: { lines: true },
      },
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-foreground">
            {t("title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("description")}
          </p>
        </div>
        <Link
          href="/dashboard/purchase-requests"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          {t("backToActive")}
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("completed")}</CardTitle>
        </CardHeader>
        <CardContent>
          {orders.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">
              {t("noCompletedRequests")}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tOrders("client")}</TableHead>
                  <TableHead>{t("completed")}</TableHead>
                  <TableHead>{t("completedBy")}</TableHead>
                  <TableHead className="text-center">{t("lines")}</TableHead>
                  <TableHead className="text-right">{tList("action")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.map((po) => (
                  <TableRow key={po.id}>
                    <TableCell className="font-medium">
                      {po.order.clientName}
                    </TableCell>
                    <TableCell>{formatDateISO(po.completedAt)}</TableCell>
                    <TableCell>{po.completedBy?.name ?? "—"}</TableCell>
                    <TableCell className="text-center">
                      {po._count.lines}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`/dashboard/purchase-requests/${po.id}?from=history`}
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
