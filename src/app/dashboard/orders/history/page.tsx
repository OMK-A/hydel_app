// /dashboard/orders/history — closed-orders archive. SALES sees own,
// ADMIN sees all. Read-only; clicking through to the detail page
// loads it in immutable mode (banner + locked controls).
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireAuth } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import {
  confirmationBadgeVariant,
  statusBadgeVariant,
} from "@/lib/order-status";
import { Badge } from "@/components/ui/badge";
import { ReopenOrderButton } from "@/components/orders/ReopenOrderButton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default async function OrdersHistoryPage() {
  const user = await requireAuth();
  const t = await getTranslations("orderHistory");
  const tOrders = await getTranslations("orders");
  const tList = await getTranslations("listCommon");

  // Closed orders only — CONFIRMED_BY_CLIENT or DISMISSED. SALES sees their
  // own; ADMIN sees all. PURCHASING_TEAM is allowed by middleware but the
  // sidebar doesn't show this link to them.
  const orders = await prisma.clientOrder.findMany({
    where: {
      deletedAt: null,
      confirmationStatus: { in: ["CONFIRMED_BY_CLIENT", "DISMISSED"] },
      ...(user.role === "SALES" ? { createdById: user.id } : {}),
    },
    // confirmedAt is what the user actually cares about for closed orders;
    // createdAt acts as a stable tiebreaker for any rare null/duplicate cases.
    orderBy: [{ confirmedAt: "desc" }, { createdAt: "desc" }],
    take: 50,
  });

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-foreground">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("description")}
        </p>
      </div>

      {orders.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-12 text-center">
          <p className="text-muted-foreground">{t("noOrdersYet")}</p>
        </div>
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tOrders("client")}</TableHead>
                <TableHead>{t("workflowStatus")}</TableHead>
                <TableHead>{t("confirmationStatus")}</TableHead>
                <TableHead>{t("confirmedAt")}</TableHead>
                <TableHead>{tList("createdAt")}</TableHead>
                <TableHead className="text-right">{tList("actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((order) => {
                const workflow = statusBadgeVariant(order.status);
                const confirmation = confirmationBadgeVariant(
                  order.confirmationStatus
                );
                return (
                  <TableRow key={order.id}>
                    <TableCell className="font-medium">
                      {order.clientName}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={workflow.variant}
                        className={workflow.className}
                      >
                        {workflow.label}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={confirmation.variant}
                        className={confirmation.className}
                      >
                        {confirmation.label}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {order.confirmedAt
                        ? order.confirmedAt.toLocaleDateString()
                        : "—"}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {order.createdAt.toLocaleDateString()}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        {user.role === "ADMIN" && (
                          <ReopenOrderButton orderId={order.id} />
                        )}
                        <Link
                          href={`/dashboard/orders/${order.id}?from=history`}
                          className="text-sm font-medium text-indigo-600 hover:underline"
                        >
                          {tList("view")}
                        </Link>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
