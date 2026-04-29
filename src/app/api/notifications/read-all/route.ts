// POST /api/notifications/read-all — mark every unread notification
// for the CURRENT user as read. updateMany returns the count for the
// UI to display. No body.
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

export async function POST() {
  const user = await requireRole(["SALES", "PURCHASING_TEAM", "ADMIN"]);

  try {
    const result = await prisma.notification.updateMany({
      where: { recipientId: user.id, isRead: false },
      data: { isRead: true },
    });
    return NextResponse.json(
      { ok: true, count: result.count },
      { status: 200 }
    );
  } catch (err) {
    console.error("[POST /api/notifications/read-all] Unexpected error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
