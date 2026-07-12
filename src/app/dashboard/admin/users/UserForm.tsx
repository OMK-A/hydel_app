// UserForm — shared between create and edit. In edit mode role is a
// select (changeable) and password is optional (blank = keep current).
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { Role } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type UserFormInitialValues = {
  id: string;
  name: string;
  email: string;
  role: Role;
};

type Props =
  | { mode: "create"; initialUser?: undefined }
  | { mode: "edit"; initialUser: UserFormInitialValues };

export function UserForm(props: Props) {
  const router = useRouter();
  const t = useTranslations("userForm");
  const tCommon = useTranslations("common");
  const ROLE_OPTIONS: { value: Role; label: string }[] = [
    { value: "SALES", label: t("roleSales") },
    { value: "PURCHASING_TEAM", label: t("rolePurchasing") },
    { value: "ADMIN", label: t("roleAdmin") },
  ];
  const [name, setName] = useState(props.initialUser?.name ?? "");
  const [email, setEmail] = useState(props.initialUser?.email ?? "");
  const [role, setRole] = useState<Role>(
    props.initialUser?.role ?? "SALES"
  );
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (!trimmedName) {
      setError(t("nameRequired"));
      return;
    }
    if (!trimmedEmail) {
      setError(t("emailRequired"));
      return;
    }
    if (props.mode === "create" && password.length < 8) {
      setError(t("passwordMinLength"));
      return;
    }
    if (props.mode === "edit" && password && password.length < 8) {
      setError(t("newPasswordMinLength"));
      return;
    }

    setSubmitting(true);

    const url =
      props.mode === "edit"
        ? `/api/admin/users/${props.initialUser.id}`
        : "/api/admin/users";
    const method = props.mode === "edit" ? "PATCH" : "POST";
    const body =
      props.mode === "edit"
        ? {
            name: trimmedName,
            email: trimmedEmail,
            role,
            ...(password ? { password } : {}),
          }
        : { name: trimmedName, email: trimmedEmail, role, password };

    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        router.push("/dashboard/admin/users");
        router.refresh();
        return;
      }

      let message = t("saveFailed");
      try {
        const data = (await res.json()) as { error?: string };
        if (data.error) message = data.error;
      } catch {
        // keep default
      }
      setError(message);
      setSubmitting(false);
    } catch (err) {
      console.error("UserForm submit failed:", err);
      setError(t("networkError"));
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="user-name">{t("name")}</Label>
          <Input
            id="user-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={200}
          />
        </div>
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="user-email">{t("email")}</Label>
          <Input
            id="user-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            maxLength={200}
          />
        </div>

        {props.mode === "create" ? (
          <>
            <div className="space-y-2">
              <Label htmlFor="user-role">{t("role")}</Label>
              <select
                id="user-role"
                value={role}
                onChange={(e) => setRole(e.target.value as Role)}
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                {t("roleLockedHelper")}
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-password">{t("password")}</Label>
              <Input
                id="user-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
                maxLength={200}
              />
              <p className="text-xs text-muted-foreground">
                {t("passwordHelperCreate")}
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-2">
              <Label htmlFor="user-role">{t("role")}</Label>
              <select
                id="user-role"
                value={role}
                onChange={(e) => setRole(e.target.value as Role)}
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-password">{t("newPassword")}</Label>
              <Input
                id="user-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={8}
                maxLength={200}
                placeholder={t("newPasswordPlaceholder")}
              />
              <p className="text-xs text-muted-foreground">
                {t("passwordHelperEdit")}
              </p>
            </div>
          </>
        )}
      </div>

      {error && (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => router.push("/dashboard/admin/users")}
          disabled={submitting}
        >
          {tCommon("cancel")}
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting
            ? t("saving")
            : props.mode === "edit"
              ? t("saveChanges")
              : t("createUser")}
        </Button>
      </div>
    </form>
  );
}

