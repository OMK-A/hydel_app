// PATCH /api/admin/users/[userId] — name + email only. Role and
// password are deliberately NOT editable through this endpoint (per
// CLAUDE.md: roles set at creation; password reset is a future task).
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";

const PatchSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    email: z.string().trim().toLowerCase().email().max(200).optional(),
  })
  .refine(
    (data) => data.name !== undefined || data.email !== undefined,
    { message: "At least one of name or email is required" }
  );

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

  try {
    await prisma.user.update({
      where: { id: userId },
      data: parsed.data,
    });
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
