// POST /api/notifications/[notificationId]/read — mark a single
// notification as read.
// DEFENSE: ownership check. 403 unless the recipient is the current
// user — even Admin can't mark someone else's notification read
// (the admin view UI hides the button for this reason; the endpoint
// enforces it server-side too).
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

export async function POST(
  _req: Request,
  ctx: { params: Promise<{ notificationId: string }> }
) {
  const user = await requireRole(["SALES", "PURCHASING_TEAM", "ADMIN"]);
  const { notificationId } = await ctx.params;

  const n = await prisma.notification.findUnique({
    where: { id: notificationId },
    select: { id: true, recipientId: true, isRead: true },
  });
  if (!n) {
    return NextResponse.json(
      { error: "Notification not found" },
      { status: 404 }
    );
  }
  if (n.recipientId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Idempotent: re-marking an already-read notification is a no-op,
  // not an error.
  if (n.isRead) return NextResponse.json({ ok: true }, { status: 200 });

  try {
    await prisma.notification.update({
      where: { id: notificationId },
      data: { isRead: true },
    });
    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (err) {
    console.error(
      `[POST /api/notifications/${notificationId}/read] Unexpected error:`,
      err
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
