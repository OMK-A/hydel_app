// /dashboard/market-investigation/[prId] — Investigation detail page. Server
// Component shapes the data, then PRInvestigationClient renders the
// interactive investigation form. readOnly is true when the PR is in
// any terminal state OR the parent order has closed — see
// TERMINAL_STATUSES guard. Back-link is context-aware via ?from=.
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { prStatusBadgeVariant } from "@/lib/order-status";
import { Badge } from "@/components/ui/badge";
import {
  PRInvestigationClient,
  type DetailPR,
  type DetailPRItem,
  type DetailPRItemSupplier,
  type DetailOrderContext,
  type DetailOrderItem,
} from "./PRInvestigationClient";

type PageProps = {
  params: Promise<{ prId: string }>;
  searchParams: Promise<{ from?: string }>;
};

const TERMINAL_STATUSES = new Set([
  "RESOLVED",
  "CONFIRMED_BY_SALES",
  "DISMISSED_BY_SALES",
]);

export default async function PurchaseRequestDetailPage({
  params,
  searchParams,
}: PageProps) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);
  const { prId } = await params;
  const { from } = await searchParams;
  const tCommon = await getTranslations("common");
  const tNav = await getTranslations("nav");
  const tInvestigationHistory = await getTranslations("investigationHistory");
  const backHref =
    from === "history"
      ? "/dashboard/market-investigation/history"
      : from === "notifications"
        ? "/dashboard/notifications"
        : "/dashboard/market-investigation";
  const backLabel = tCommon("backTo", {
    destination:
      from === "history"
        ? tInvestigationHistory("title")
        : from === "notifications"
          ? tNav("notifications")
          : tNav("marketInvestigation"),
  });

  const pr = await prisma.purchaseRequest.findUnique({
    where: { id: prId },
    include: {
      requestedBy: { select: { id: true, name: true } },
      order: {
        include: {
          createdBy: { select: { id: true, name: true } },
          items: {
            orderBy: { productCode: "asc" },
          },
        },
      },
      items: {
        include: {
          suppliers: {
            include: {
              supplier: {
                select: {
                  id: true,
                  name: true,
                  contactEmail: true,
                  contactPhone: true,
                  paymentFlexibilityScore: true,
                  availabilityScore: true,
                  customerServiceScore: true,
                  workedWithBefore: true,
                },
              },
            },
            orderBy: { createdAt: "asc" },
          },
        },
        orderBy: { productCode: "asc" },
      },
    },
  });

  if (!pr) notFound();

  // Read-only when the PR is in any terminal state OR the parent order
  // has closed out from underneath it. Either case means the
  // investigation is no longer the source of truth.
  const isReadOnly =
    TERMINAL_STATUSES.has(pr.status) ||
    pr.order.confirmationStatus !== "WORKING";

  // Build the per-PR-item view model. The order's full items are
  // separately exposed so the client can show the frozen Sales-to-
  // Purchasing per-item note + original ItemStatus alongside the PR
  // item — `OrderItem` and `PurchaseRequestItem` correlate by productCode.
  const orderItemByCode = new Map(
    pr.order.items.map((i) => [i.productCode, i])
  );

  const items: DetailPRItem[] = pr.items.map((it) => {
    const orderItem = orderItemByCode.get(it.productCode);
    const suppliers: DetailPRItemSupplier[] = it.suppliers.map((s) => ({
      id: s.id,
      supplierId: s.supplierId,
      supplierName: s.supplier.name,
      supplierContactEmail: s.supplier.contactEmail,
      supplierContactPhone: s.supplier.contactPhone,
      supplierPaymentFlexibilityScore: s.supplier.paymentFlexibilityScore,
      supplierAvailabilityScore: s.supplier.availabilityScore,
      supplierCustomerServiceScore: s.supplier.customerServiceScore,
      supplierWorkedWithBefore: s.supplier.workedWithBefore,
      confirmedPrice: Number(s.confirmedPrice),
      confirmedQuantity: s.confirmedQuantity,
      confirmedPriceValidUntil: s.confirmedPriceValidUntil?.toISOString() ?? null,
      supplierNote: s.supplierNote,
    }));

    return {
      id: it.id,
      productCode: it.productCode,
      productName: it.productName,
      quantityRequested: orderItem?.quantityRequested ?? it.quantityNeeded,
      quantityNeeded: it.quantityNeeded,
      foundStatus: it.foundStatus,
      purchasingNote: it.purchasingNote,
      // Context that lives on the OrderItem, not on the PR item.
      itemStatus: orderItem?.status ?? null,
      salesToPurchasingNote: orderItem?.salesToPurchasingNote ?? null,
      suppliers,
    };
  });

  const orderItems: DetailOrderItem[] = pr.order.items.map((i) => ({
    id: i.id,
    productCode: i.productCode,
    productName: i.productName,
    quantityRequested: i.quantityRequested,
    status: i.status,
  }));

  const orderContext: DetailOrderContext = {
    id: pr.order.id,
    clientName: pr.order.clientName,
    clientEmail: pr.order.clientEmail,
    clientPhone: pr.order.clientPhone,
    confirmationStatus: pr.order.confirmationStatus,
    createdByName: pr.order.createdBy.name,
    salesToPurchasingNote: pr.order.salesToPurchasingNote,
    pushFrozenAt: pr.order.pushFrozenAt?.toISOString() ?? null,
  };

  const detailPR: DetailPR = {
    id: pr.id,
    status: pr.status,
    purchasingOrderNote: pr.purchasingOrderNote,
    investigationDoneAt: pr.investigationDoneAt?.toISOString() ?? null,
    requestedByName: pr.requestedBy.name,
    createdAt: pr.createdAt.toISOString(),
  };

  const style = prStatusBadgeVariant(pr.status);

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
            Investigation #{pr.id.slice(0, 8)}
          </h1>
          <p className="text-muted-foreground">
            Order for {pr.order.clientName} · created by{" "}
            {pr.order.createdBy.name}
          </p>
        </div>
        <Badge variant={style.variant} className={style.className}>
          {style.label}
        </Badge>
      </div>

      <PRInvestigationClient
        pr={detailPR}
        order={orderContext}
        items={items}
        orderItems={orderItems}
        readOnly={isReadOnly}
      />
    </div>
  );
}
