import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import {
  itemStatusBadgeVariant,
  statusBadgeVariant,
} from "@/lib/order-status";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { OrderActions } from "./OrderActions";

// Next.js 15: dynamic route params arrive as a Promise and must be awaited.
type PageProps = { params: Promise<{ id: string }> };

export default async function OrderDetailPage({ params }: PageProps) {
  const { id } = await params;
  const user = await requireAuth();

  const order = await prisma.clientOrder.findFirst({
    where: { id, deletedAt: null },
    include: {
      items: true,
      createdBy: { select: { id: true, name: true } },
    },
  });

  // notFound() (404) instead of forbidden (403): we don't want to confirm to a
  // SALES user that another seller's order exists. Same response for missing
  // and inaccessible — no information leak.
  if (!order) notFound();
  if (user.role === "SALES" && order.createdById !== user.id) notFound();

  const orderStyle = statusBadgeVariant(order.status);
  // A fresh DRAFT order has not been stock-checked yet, so showing the
  // schema's default of 0 would falsely imply "checked, none available".
  // We render an em-dash until the first stock check populates real values.
  const stockNotChecked = order.status === "DRAFT";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Link
            href="/dashboard/orders"
            className="text-sm text-slate-500 hover:underline"
          >
            ← Back to orders
          </Link>
          <h1 className="text-2xl font-bold text-slate-900">
            Order #{order.id.slice(0, 8)}
          </h1>
          <p className="text-slate-600">{order.clientName}</p>
        </div>
        <Badge variant={orderStyle.variant} className={orderStyle.className}>
          {orderStyle.label}
        </Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Client</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm md:grid-cols-2">
            <div>
              <dt className="text-xs uppercase tracking-wide text-slate-500">
                Name
              </dt>
              <dd className="mt-1 text-slate-900">{order.clientName}</dd>
            </div>
            {order.clientEmail && (
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-500">
                  Email
                </dt>
                <dd className="mt-1 text-slate-900">{order.clientEmail}</dd>
              </div>
            )}
            {order.clientPhone && (
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-500">
                  Phone
                </dt>
                <dd className="mt-1 text-slate-900">{order.clientPhone}</dd>
              </div>
            )}
            <div>
              <dt className="text-xs uppercase tracking-wide text-slate-500">
                Created by
              </dt>
              <dd className="mt-1 text-slate-900">{order.createdBy.name}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-slate-500">
                Created at
              </dt>
              <dd className="mt-1 text-slate-900">
                {order.createdAt.toLocaleString()}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Items ({order.items.length})</CardTitle>
        </CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Product code</TableHead>
                <TableHead>Product name</TableHead>
                <TableHead className="text-right">Qty requested</TableHead>
                <TableHead className="text-right">Qty available</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {order.items.map((item) => {
                const itemStyle = itemStatusBadgeVariant(item.status);
                return (
                  <TableRow key={item.id}>
                    <TableCell className="pl-4 font-mono text-xs text-slate-700">
                      {item.productCode}
                    </TableCell>
                    <TableCell className="font-medium">
                      {item.productName}
                    </TableCell>
                    <TableCell className="text-right">
                      {item.quantityRequested}
                    </TableCell>
                    <TableCell className="text-right">
                      {stockNotChecked ? "—" : item.quantityAvailable}
                    </TableCell>
                    <TableCell>
                      {stockNotChecked ? (
                        <Badge
                          variant="secondary"
                          className="bg-slate-100 text-slate-600"
                        >
                          Pending
                        </Badge>
                      ) : (
                        <Badge
                          variant={itemStyle.variant}
                          className={itemStyle.className}
                        >
                          {itemStyle.label}
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <OrderActions />
    </div>
  );
}
