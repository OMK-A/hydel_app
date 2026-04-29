// /dashboard/purchase-requests/history — terminal-status PRs. Read-
// only; the existing PR detail page renders read-only mode for these
// statuses via TERMINAL_STATUSES guard.
import Link from "next/link";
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

  // Terminal-status PRs only. RESOLVED is the natural completion (Purchasing
  // submitted investigation); CONFIRMED_BY_SALES and DISMISSED_BY_SALES are
  // cascade-closed when Sales confirms or dismisses the parent order.
  const prs = await prisma.purchaseRequest.findMany({
    where: {
      status: { in: ["RESOLVED", "CONFIRMED_BY_SALES", "DISMISSED_BY_SALES"] },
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
        <h1 className="text-2xl font-bold text-slate-900">
          Historique des Purchase Requests
        </h1>
        <p className="text-sm text-slate-500">
          PRs résolues, confirmées par Sales ou rejetées par Sales. Lecture
          seule.
        </p>
      </div>

      {prs.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-white p-12 text-center">
          <p className="text-slate-600">Aucune PR dans l&apos;historique.</p>
        </div>
      ) : (
        <div className="rounded-lg border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order Client</TableHead>
                <TableHead>Created By (Sales)</TableHead>
                <TableHead className="text-right">Items</TableHead>
                <TableHead>PR Status</TableHead>
                <TableHead>Investigation Done At</TableHead>
                <TableHead className="text-right">Actions</TableHead>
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
                    <TableCell className="text-slate-600">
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
                    <TableCell className="text-slate-600">
                      {pr.investigationDoneAt
                        ? pr.investigationDoneAt.toLocaleString()
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`/dashboard/purchase-requests/${pr.id}?from=history`}
                        className="text-sm font-medium text-indigo-600 hover:underline"
                      >
                        View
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
