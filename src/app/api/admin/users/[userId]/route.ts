// PATCH /api/admin/users/[userId] — name, email, role, optional password.
import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";

const ROLES = ["SALES", "PURCHASING_TEAM", "ADMIN"] as const;

const PatchSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  email: z.string().trim().toLowerCase().email().max(200).optional(),
  role: z.enum(ROLES),
  password: z.string().min(8).max(200).optional(),
});

export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ userId: string }> }
) {
  await requireRole(["ADMIN"]);
  const { userId } = await ctx.params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true },
  });
  if (!target) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  // Email uniqueness check excludes the current user — re-saving the
  // same email shouldn't trip the unique constraint.
  if (parsed.data.email && parsed.data.email !== target.email) {
    const collision = await prisma.user.findUnique({
      where: { email: parsed.data.email },
      select: { id: true },
    });
    if (collision && collision.id !== userId) {
      return NextResponse.json(
        { error: "An account with that email already exists." },
        { status: 400 }
      );
    }
  }

  const { password, name, email, role } = parsed.data;
  const updateData: Prisma.UserUpdateInput = { role };
  if (name !== undefined) updateData.name = name;
  if (email !== undefined) updateData.email = email;
  if (password) updateData.passwordHash = await bcrypt.hash(password, 10);

  try {
    await prisma.user.update({ where: { id: userId }, data: updateData });
    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (err) {
    console.error(
      `[PATCH /api/admin/users/${userId}] Unexpected error:`,
      err
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
