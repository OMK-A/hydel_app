// /dashboard/orders — Sales' main list (own orders) / Admin's
// firehose (all orders). Filters out closed orders (those live on
// /dashboard/orders/history). Server Component fetching directly
// from Prisma; no separate API endpoint exists for the list.
import Link from "next/link";
import { requireAuth } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { statusBadgeVariant } from "@/lib/order-status";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default async function OrdersListPage() {
  const user = await requireAuth();

  // SALES sees only their own orders; ADMIN sees all. Soft-deleted rows excluded.
  // PURCHASING_TEAM never reaches here through the sidebar but is allowed by middleware,
  // so we treat them like ADMIN-read here (they can see orders, just no write actions).
  const orders = await prisma.clientOrder.findMany({
    where: {
      deletedAt: null,
      confirmationStatus: "WORKING",
      ...(user.role === "SALES" ? { createdById: user.id } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  const canCreate = user.role === "SALES" || user.role === "ADMIN";

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-foreground">Client Orders</h1>
        {canCreate && (
          <Link href="/dashboard/orders/new" className={buttonVariants()}>
            + New Order
          </Link>
        )}
      </div>

      {orders.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-12 text-center">
          <p className="text-muted-foreground">No client orders yet.</p>
          {canCreate && (
            <Link
              href="/dashboard/orders/new"
              className={buttonVariants({ className: "mt-4" })}
            >
              + New Order
            </Link>
          )}
        </div>
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((order) => {
                const style = statusBadgeVariant(order.status);
                return (
                  <TableRow key={order.id}>
                    <TableCell className="font-medium">{order.clientName}</TableCell>
                    <TableCell>
                      <Badge variant={style.variant} className={style.className}>
                        {style.label}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {order.createdAt.toLocaleDateString()}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`/dashboard/orders/${order.id}`}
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
