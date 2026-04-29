// POST /api/admin/users/[userId]/toggle-active — flip isActive.
// DEFENSE: self-deactivation is rejected — would otherwise leave the
// org without an active admin if this is the only ADMIN. Reactivating
// self is harmless and allowed.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";

export async function POST(
  _req: Request,
  ctx: { params: Promise<{ userId: string }> }
) {
  const admin = await requireRole(["ADMIN"]);
  const { userId } = await ctx.params;

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, isActive: true },
  });
  if (!target) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  // Self-deactivation lockout: an admin disabling their own account
  // would lose access mid-session and risk leaving the org with no
  // active admin. Reactivating self is harmless, so only block the
  // deactivate direction.
  if (target.id === admin.id && target.isActive) {
    return NextResponse.json(
      { error: "Cannot deactivate your own account" },
      { status: 400 }
    );
  }

  try {
    const updated = await prisma.user.update({
      where: { id: userId },
      data: { isActive: !target.isActive },
      select: { isActive: true },
    });
    return NextResponse.json(
      { ok: true, isActive: updated.isActive },
      { status: 200 }
    );
  } catch (err) {
    console.error(
      `[POST /api/admin/users/${userId}/toggle-active] Unexpected error:`,
      err
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
