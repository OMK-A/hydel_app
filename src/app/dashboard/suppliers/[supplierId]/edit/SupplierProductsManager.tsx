"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ProductCombobox } from "@/components/orders/ProductCombobox";

export type SupplierProductRow = {
  id: string;
  productCode: string;
  productName: string;
  unitPrice: number;
  deliveryTimeDays: number;
};

type DraftRow = {
  productCode: string;
  productName: string;
  unitPrice: string;
  deliveryTimeDays: string;
};

const emptyDraft = (): DraftRow => ({
  productCode: "",
  productName: "",
  unitPrice: "",
  deliveryTimeDays: "7",
});

const daFormatter = new Intl.NumberFormat("fr-DZ", {
  style: "currency",
  currency: "DZD",
  maximumFractionDigits: 2,
});

type Props = {
  supplierId: string;
  initialProducts: SupplierProductRow[];
};

function validateDraft(d: DraftRow): string | null {
  if (!d.productCode.trim() || !d.productName.trim()) {
    return "Product code and name are required.";
  }
  const price = Number(d.unitPrice);
  if (!Number.isFinite(price) || price <= 0) {
    return "Unit price must be a positive number.";
  }
  const days = Number(d.deliveryTimeDays);
  if (!Number.isInteger(days) || days <= 0) {
    return "Delivery days must be a positive integer.";
  }
  return null;
}

function toPayload(d: DraftRow) {
  return {
    productCode: d.productCode.trim(),
    productName: d.productName.trim(),
    unitPrice: Number(d.unitPrice),
    deliveryTimeDays: Number(d.deliveryTimeDays),
  };
}

export function SupplierProductsManager({ supplierId, initialProducts }: Props) {
  const router = useRouter();
  const [products, setProducts] =
    useState<SupplierProductRow[]>(initialProducts);

  // Editing one row at a time keeps state simple and prevents the user
  // from drifting between half-saved drafts of multiple rows.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<DraftRow>(emptyDraft());
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [adding, setAdding] = useState(false);
  const [addDraft, setAddDraft] = useState<DraftRow>(emptyDraft());
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  function startEdit(row: SupplierProductRow) {
    setEditingId(row.id);
    setEditDraft({
      productCode: row.productCode,
      productName: row.productName,
      unitPrice: String(row.unitPrice),
      deliveryTimeDays: String(row.deliveryTimeDays),
    });
    setEditError(null);
  }

  function cancelEdit() {
    setEditingId(null);
    setEditDraft(emptyDraft());
    setEditError(null);
  }

  async function saveEdit(productId: string) {
    const validation = validateDraft(editDraft);
    if (validation) {
      setEditError(validation);
      return;
    }
    setEditError(null);
    setEditBusy(true);

    const res = await fetch(
      `/api/suppliers/${supplierId}/products/${productId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toPayload(editDraft)),
      }
    );

    if (res.ok) {
      const updated = (await res.json()) as SupplierProductRow;
      setProducts((prev) =>
        prev.map((p) => (p.id === productId ? updated : p))
      );
      setEditingId(null);
      setEditBusy(false);
      router.refresh();
      return;
    }

    let message = "Save failed.";
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // keep default
    }
    setEditError(message);
    setEditBusy(false);
  }

  async function saveNew() {
    const validation = validateDraft(addDraft);
    if (validation) {
      setAddError(validation);
      return;
    }
    setAddError(null);
    setAddBusy(true);

    const res = await fetch(`/api/suppliers/${supplierId}/products`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(toPayload(addDraft)),
    });

    if (res.ok) {
      const created = (await res.json()) as SupplierProductRow;
      setProducts((prev) =>
        [...prev, created].sort((a, b) =>
          a.productCode.localeCompare(b.productCode)
        )
      );
      setAdding(false);
      setAddDraft(emptyDraft());
      setAddBusy(false);
      router.refresh();
      return;
    }

    let message = "Add failed.";
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // keep default
    }
    setAddError(message);
    setAddBusy(false);
  }

  function cancelAdd() {
    setAdding(false);
    setAddDraft(emptyDraft());
    setAddError(null);
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Products this supplier offers
          </h2>
          <p className="text-sm text-slate-500">
            Used by the ranking algorithm (price criterion).
          </p>
        </div>
      </div>

      <div className="rounded-lg border bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product Code</TableHead>
              <TableHead>Product Name</TableHead>
              <TableHead className="text-right">Unit Price (DA)</TableHead>
              <TableHead className="text-right">Delivery (days)</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {products.length === 0 && !adding && (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="py-6 text-center italic text-slate-500"
                >
                  No products yet.
                </TableCell>
              </TableRow>
            )}

            {products.map((row) => {
              const isEditing = editingId === row.id;

              if (!isEditing) {
                return (
                  <TableRow key={row.id}>
                    <TableCell className="font-mono text-xs text-slate-700">
                      {row.productCode}
                    </TableCell>
                    <TableCell className="font-medium">
                      {row.productName}
                    </TableCell>
                    <TableCell className="text-right">
                      {daFormatter.format(row.unitPrice)}
                    </TableCell>
                    <TableCell className="text-right">
                      {row.deliveryTimeDays}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => startEdit(row)}
                          disabled={editingId !== null || adding}
                        >
                          Edit
                        </Button>
                        <DeleteProductDialog
                          supplierId={supplierId}
                          productId={row.id}
                          productCode={row.productCode}
                          onDeleted={() => {
                            setProducts((prev) =>
                              prev.filter((p) => p.id !== row.id)
                            );
                            router.refresh();
                          }}
                          disabled={editingId !== null || adding}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                );
              }

              return (
                <TableRow key={row.id} className="bg-slate-50">
                  <TableCell colSpan={5} className="py-3">
                    <DraftFields
                      draft={editDraft}
                      onChange={setEditDraft}
                      idPrefix={`edit-${row.id}`}
                    />
                    {editError && (
                      <p
                        className="mt-2 text-sm text-red-600"
                        role="alert"
                      >
                        {editError}
                      </p>
                    )}
                    <div className="mt-3 flex justify-end gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={cancelEdit}
                        disabled={editBusy}
                      >
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => saveEdit(row.id)}
                        disabled={editBusy}
                      >
                        {editBusy ? "Saving…" : "Save"}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}

            {adding && (
              <TableRow className="bg-slate-50">
                <TableCell colSpan={5} className="py-3">
                  <DraftFields
                    draft={addDraft}
                    onChange={setAddDraft}
                    idPrefix="add"
                  />
                  {addError && (
                    <p className="mt-2 text-sm text-red-600" role="alert">
                      {addError}
                    </p>
                  )}
                  <div className="mt-3 flex justify-end gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={cancelAdd}
                      disabled={addBusy}
                    >
                      Cancel
                    </Button>
                    <Button size="sm" onClick={saveNew} disabled={addBusy}>
                      {addBusy ? "Saving…" : "Save"}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {!adding && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setAddDraft(emptyDraft());
            setAddError(null);
            setAdding(true);
          }}
          disabled={editingId !== null}
        >
          + Add product
        </Button>
      )}
    </section>
  );
}

function DraftFields({
  draft,
  onChange,
  idPrefix,
}: {
  draft: DraftRow;
  onChange: (next: DraftRow) => void;
  idPrefix: string;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
      <div className="space-y-1 md:col-span-7">
        <Label>Product</Label>
        <ProductCombobox
          value={{
            productCode: draft.productCode,
            productName: draft.productName,
          }}
          onChange={(next) =>
            onChange({
              ...draft,
              productCode: next.productCode,
              productName: next.productName,
            })
          }
        />
      </div>
      <div className="space-y-1 md:col-span-3">
        <Label htmlFor={`${idPrefix}-price`}>Unit price (DA)</Label>
        <Input
          id={`${idPrefix}-price`}
          type="number"
          step={0.01}
          min={0}
          value={draft.unitPrice}
          onChange={(e) => onChange({ ...draft, unitPrice: e.target.value })}
        />
      </div>
      <div className="space-y-1 md:col-span-2">
        <Label htmlFor={`${idPrefix}-days`}>Delivery (days)</Label>
        <Input
          id={`${idPrefix}-days`}
          type="number"
          step={1}
          min={1}
          value={draft.deliveryTimeDays}
          onChange={(e) =>
            onChange({ ...draft, deliveryTimeDays: e.target.value })
          }
        />
      </div>
    </div>
  );
}

function DeleteProductDialog({
  supplierId,
  productId,
  productCode,
  onDeleted,
  disabled,
}: {
  supplierId: string;
  productId: string;
  productCode: string;
  onDeleted: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleOpenChange(next: boolean) {
    if (busy && !next) return;
    setOpen(next);
    if (!next) setError(null);
  }

  async function handleDelete() {
    setError(null);
    setBusy(true);
    const res = await fetch(
      `/api/suppliers/${supplierId}/products/${productId}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      setBusy(false);
      setOpen(false);
      onDeleted();
      return;
    }
    let message = "Delete failed.";
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // keep default
    }
    setError(message);
    setBusy(false);
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogTrigger
        disabled={disabled}
        render={
          <Button
            variant="ghost"
            size="sm"
            className="text-red-600 hover:bg-red-50 hover:text-red-700"
            disabled={disabled}
          />
        }
      >
        Delete
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this product?</AlertDialogTitle>
          <AlertDialogDescription>
            This will remove &quot;{productCode}&quot; from this supplier&apos;s
            offerings.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleDelete}
            disabled={busy}
          >
            {busy ? "Deleting…" : "Delete"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
