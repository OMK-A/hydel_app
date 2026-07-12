// /dashboard/orders/[id] — order detail Server Component. Fetches the
// order + its items + every PR + each PR's suppliers + the resolved
// unit-price map (OrderPricingService) for commercial-document
// pre-fill. Renders OrderDetailClient with all of that as JSON-safe
// props. Back-link is context-aware via ?from=history|notifications.
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireAuth } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import {
  confirmationBadgeVariant,
  statusBadgeVariant,
} from "@/lib/order-status";
import {
  resolveSellingPricesForOrder,
  resolveOrderTotals,
} from "@/domain/services/OrderPricingService";
import { Badge } from "@/components/ui/badge";
import {
  OrderDetailClient,
  type DetailAllocation,
  type DetailItem,
  type DetailOrder,
  type DetailPR,
} from "./OrderDetailClient";
import type { DocumentInitialLine } from "./CommercialDocumentDialog";

// Next.js 15: dynamic route params and search params arrive as Promises.
type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string }>;
};

export default async function OrderDetailPage({
  params,
  searchParams,
}: PageProps) {
  const { id } = await params;
  const { from } = await searchParams;
  const tCommon = await getTranslations("common");
  const tNav = await getTranslations("nav");
  const tOrderHistory = await getTranslations("orderHistory");
  const backHref =
    from === "history"
      ? "/dashboard/orders/history"
      : from === "notifications"
        ? "/dashboard/notifications"
        : "/dashboard/orders";
  const backLabel = tCommon("backTo", {
    destination:
      from === "history"
        ? tOrderHistory("title")
        : from === "notifications"
          ? tNav("notifications")
          : tNav("orders"),
  });
  const user = await requireAuth();

  const order = await prisma.clientOrder.findFirst({
    where: { id, deletedAt: null },
    include: {
      items: {
        include: {
          allocations: {
            include: { supplier: { select: { id: true, name: true } } },
            orderBy: { createdAt: "asc" },
          },
        },
      },
      createdBy: { select: { id: true, name: true } },
      confirmedBy: { select: { id: true, name: true } },
      purchaseRequests: {
        include: {
          items: {
            include: {
              suppliers: {
                include: {
                  supplier: { select: { id: true, name: true } },
                },
                orderBy: { createdAt: "asc" },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  // notFound() (404) instead of forbidden (403): we don't want to confirm to a
  // SALES user that another seller's order exists. Same response for missing
  // and inaccessible — no information leak.
  if (!order) notFound();
  if (user.role === "SALES" && order.createdById !== user.id) notFound();

  const orderStyle = statusBadgeVariant(order.status);
  const confirmStyle = confirmationBadgeVariant(order.confirmationStatus);

  // Decimal → number happens here. Prisma's Decimal isn't JSON-serializable, so
  // crossing the server/client boundary requires plain primitives.
  const detailOrder: DetailOrder = {
    id: order.id,
    clientName: order.clientName,
    clientEmail: order.clientEmail,
    clientPhone: order.clientPhone,
    status: order.status,
    confirmationStatus: order.confirmationStatus,
    confirmedAt: order.confirmedAt?.toISOString() ?? null,
    confirmedByName: order.confirmedBy?.name ?? null,
    createdById: order.createdById,
    createdByName: order.createdBy.name,
    createdAt: order.createdAt.toISOString(),
    salesInternalNote: order.salesInternalNote,
    salesToPurchasingNote: order.salesToPurchasingNote,
    pushFrozenAt: order.pushFrozenAt?.toISOString() ?? null,
  };

  const detailItems: DetailItem[] = order.items.map((item) => ({
    id: item.id,
    productCode: item.productCode,
    productName: item.productName,
    quantityRequested: item.quantityRequested,
    quantityAvailable: item.quantityAvailable,
    unitPrice: item.unitPrice === null ? null : Number(item.unitPrice),
    status: item.status,
    previousStatus: item.previousStatus,
    salesInternalNote: item.salesInternalNote,
    salesToPurchasingNote: item.salesToPurchasingNote,
    pushedToPurchasingAt: item.pushedToPurchasingAt?.toISOString() ?? null,
    sellingPrice:
      item.sellingPrice === null ? null : Number(item.sellingPrice),
    allocations: item.allocations.map(
      (a): DetailAllocation => ({
        id: a.id,
        sourceKind: a.sourceKind,
        supplierId: a.supplierId,
        supplierName: a.supplier?.name ?? null,
        quantity: a.quantity,
        unitPrice: Number(a.unitPrice),
      })
    ),
  }));

  // Stock snapshot lookup for the Decision section (Sales-side allocation).
  // Fetched per product code so the UI can show current on-hand qty + price.
  const stockSnapshotRows = await prisma.stockSnapshot.findMany({
    where: { productCode: { in: order.items.map((i) => i.productCode) } },
    select: { productCode: true, quantityInStock: true, unitPrice: true },
  });
  const stockByCode: Record<
    string,
    { quantityInStock: number; unitPrice: number | null }
  > = {};
  for (const s of stockSnapshotRows) {
    stockByCode[s.productCode] = {
      quantityInStock: s.quantityInStock,
      unitPrice: s.unitPrice === null ? null : Number(s.unitPrice),
    };
  }

  // Selling-price resolver: sellingPrice → unitPrice → allocation avg →
  // PR-supplier avg → null. Documents quote the client-facing SELLING price,
  // not the internal sourcing cost.
  const [priceMap, rawTotals] = await Promise.all([
    resolveSellingPricesForOrder(order.id),
    resolveOrderTotals(order.id),
  ]);
  const orderTotals = {
    totalCost:
      rawTotals.totalCost !== null ? String(rawTotals.totalCost) : null,
    totalSelling:
      rawTotals.totalSelling !== null ? String(rawTotals.totalSelling) : null,
    totalMarginPercent: rawTotals.totalMarginPercent,
    itemsContributing: rawTotals.itemsContributing,
    itemsTotal: rawTotals.itemsTotal,
  };

  const documentLines: DocumentInitialLine[] = order.items.map((item) => ({
    designation: `${item.productCode} — ${item.productName}`,
    quantite: item.quantityRequested,
    unitPrice: priceMap.get(item.id) ?? null,
  }));

  const detailPRs: DetailPR[] = order.purchaseRequests.map((pr) => ({
    id: pr.id,
    status: pr.status,
    investigationDoneAt: pr.investigationDoneAt?.toISOString() ?? null,
    purchasingOrderNote: pr.purchasingOrderNote,
    items: pr.items.map((it) => ({
      id: it.id,
      productCode: it.productCode,
      productName: it.productName,
      quantityNeeded: it.quantityNeeded,
      foundStatus: it.foundStatus,
      purchasingNote: it.purchasingNote,
      suppliers: it.suppliers.map((s) => ({
        id: s.id,
        supplierId: s.supplierId,
        supplierName: s.supplier.name,
        confirmedPrice: Number(s.confirmedPrice),
        confirmedQuantity: s.confirmedQuantity,
        confirmedPriceValidUntil: s.confirmedPriceValidUntil?.toISOString() ?? null,
        supplierNote: s.supplierNote,
      })),
    })),
  }));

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
            Order #{order.id.slice(0, 8)}
          </h1>
          <p className="text-muted-foreground">{order.clientName}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={orderStyle.variant} className={orderStyle.className}>
            {orderStyle.label}
          </Badge>
          <Badge
            variant={confirmStyle.variant}
            className={confirmStyle.className}
          >
            {confirmStyle.label}
          </Badge>
        </div>
      </div>

      <OrderDetailClient
        order={detailOrder}
        items={detailItems}
        purchaseRequests={detailPRs}
        documentLines={documentLines}
        currentUserId={user.id}
        currentUserRole={user.role}
        stockByCode={stockByCode}
        totals={orderTotals}
      />
    </div>
  );
}
