// /dashboard/market-investigation/history — terminal-status investigations. Read-
// only; the detail page renders read-only mode for these
// statuses via TERMINAL_STATUSES guard.
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import {
  confirmationBadgeVariant,
  prStatusBadgeVariant,
} from "@/lib/order-status";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default async function PurchaseRequestsHistoryPage() {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const t = await getTranslations("investigationHistory");
  const tList = await getTranslations("listCommon");

  // Only PRs auto-closed by Sales actions. RESOLVED means Purchasing finished
  // investigating but the order is still active — those stay in the main PR
  // list until Sales confirms/dismisses.
  const prs = await prisma.purchaseRequest.findMany({
    where: {
      status: { in: ["CONFIRMED_BY_SALES", "DISMISSED_BY_SALES"] },
    },
    include: {
      requestedBy: { select: { id: true, name: true } },
      order: {
        select: {
          id: true,
          clientName: true,
          confirmationStatus: true,
          createdBy: { select: { id: true, name: true } },
        },
      },
      _count: { select: { items: true } },
    },
    orderBy: { investigationDoneAt: "desc" },
    take: 100,
  });

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-foreground">
          {t("title")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("description")}
        </p>
      </div>

      {prs.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-12 text-center">
          <p className="text-muted-foreground">{t("noInvestigations")}</p>
        </div>
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tList("orderClient")}</TableHead>
                <TableHead>{tList("createdBySales")}</TableHead>
                <TableHead className="text-right">{tList("items")}</TableHead>
                <TableHead>{t("prStatus")}</TableHead>
                <TableHead>{t("investigationDoneAt")}</TableHead>
                <TableHead className="text-right">{tList("actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {prs.map((pr) => {
                const prStyle = prStatusBadgeVariant(pr.status);
                const orderStyle = confirmationBadgeVariant(
                  pr.order.confirmationStatus
                );
                return (
                  <TableRow key={pr.id}>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">
                          {pr.order.clientName}
                        </span>
                        <Badge
                          variant={orderStyle.variant}
                          className={orderStyle.className}
                        >
                          {orderStyle.label}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {pr.order.createdBy.name}
                    </TableCell>
                    <TableCell className="text-right">
                      {pr._count.items}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={prStyle.variant}
                        className={prStyle.className}
                      >
                        {prStyle.label}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {pr.investigationDoneAt
                        ? pr.investigationDoneAt.toLocaleString()
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`/dashboard/market-investigation/${pr.id}?from=history`}
                        className="text-sm font-medium text-indigo-600 hover:underline"
                      >
                        {tList("view")}
                      </Link>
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
