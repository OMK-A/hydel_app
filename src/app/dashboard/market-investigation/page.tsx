// /dashboard/market-investigation — Purchasing's working board. Open
// investigations (PENDING/IN_PROGRESS) on top, recently RESOLVED ones below for
// short-term reference. Cascade-closed ones (CONFIRMED_BY_SALES /
// DISMISSED_BY_SALES) live on the History page instead.
import Link from "next/link";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { prStatusBadgeVariant } from "@/lib/order-status";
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

export default async function PurchaseRequestsListPage() {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);

  // Working board: PENDING / IN_PROGRESS still need work; RESOLVED stays
  // visible (read-only) until the parent order closes — Purchasing wants
  // a paper trail of recently submitted investigations. Cascade-closed
  // PRs (CONFIRMED_BY_SALES / DISMISSED_BY_SALES) move to the history
  // page when E2 ships.
  const prs = await prisma.purchaseRequest.findMany({
    where: {
      status: { in: ["PENDING", "IN_PROGRESS", "RESOLVED"] },
      order: { confirmationStatus: "WORKING" },
    },
    include: {
      order: {
        select: {
          id: true,
          clientName: true,
          createdBy: { select: { id: true, name: true } },
        },
      },
      _count: { select: { items: true } },
    },
    take: 100,
  });

  // Sort: open PRs first (oldest createdAt — work queue), then RESOLVED
  // PRs newest-first (most recently submitted at top of the submitted
  // bucket).
  const openBucket = prs
    .filter((pr) => pr.status === "PENDING" || pr.status === "IN_PROGRESS")
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const resolvedBucket = prs
    .filter((pr) => pr.status === "RESOLVED")
    .sort((a, b) => {
      const aT = a.investigationDoneAt?.getTime() ?? 0;
      const bT = b.investigationDoneAt?.getTime() ?? 0;
      return bT - aT;
    });
  const sortedPRs = [...openBucket, ...resolvedBucket].slice(0, 50);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">
            Market Investigation
          </h1>
          <p className="text-sm text-muted-foreground">
            Open investigations (top), plus recently submitted investigations
            (read-only).
          </p>
        </div>
        <Link
          href="/dashboard/market-investigation/history"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Voir l&apos;historique →
        </Link>
      </div>

      {sortedPRs.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-12 text-center">
          <p className="text-muted-foreground">
            No investigations on the board. New ones appear here when Sales
            pushes items.
          </p>
        </div>
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order Client</TableHead>
                <TableHead>Created By (Sales)</TableHead>
                <TableHead className="text-right">Items</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Created At</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sortedPRs.map((pr) => {
                const style = prStatusBadgeVariant(pr.status);
                return (
                  <TableRow key={pr.id}>
                    <TableCell className="font-medium">
                      {pr.order.clientName}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {pr.order.createdBy.name}
                    </TableCell>
                    <TableCell className="text-right">
                      {pr._count.items}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={style.variant}
                        className={style.className}
                      >
                        {style.label}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {pr.createdAt.toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`/dashboard/market-investigation/${pr.id}`}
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
