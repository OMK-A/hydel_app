// /dashboard/orders/new — order creation page. Just hosts the
// NewOrderForm Client Component; the heavy lifting (POST /api/orders,
// item rows, ProductCombobox) lives there.
import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/rbac";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NewOrderForm } from "./NewOrderForm";

export default async function NewOrderPage() {
  await requireRole(["SALES", "ADMIN"]);
  const t = await getTranslations("newOrder");

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{t("pageTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <NewOrderForm />
        </CardContent>
      </Card>
    </div>
  );
}
