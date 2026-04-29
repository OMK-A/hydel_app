/**
 * NotificationService — Façade (GoF) over Notification persistence.
 *
 * Why this exists:
 *   Multiple call sites (stock check, purchasing confirmation, admin actions)
 *   need to enqueue notifications. Routing every caller through this service
 *   gives us one place to evolve persistence (batching, fan-out to email,
 *   websocket push, etc.) without touching the callers — Protected Variations.
 *
 * Layer: domain service. Depends on Prisma only — no Next.js, no React.
 *
 * STUDY-LATER: notifyRole uses Promise.all of N inserts. Fine for the
 * tens-of-users case; switch to createManyAndReturn if user counts grow
 * into the hundreds.
 */

import { prisma } from "@/lib/prisma";
import type {
  Notification,
  NotificationType,
  Role,
} from "@prisma/client";

export type NotificationPayload = {
  type: NotificationType;
  message: string;
  linkUrl?: string;
};

export const NotificationService = {
  async notifyUser(
    userId: string,
    payload: NotificationPayload,
  ): Promise<Notification> {
    // Existence check before insert: a foreign-key error from Postgres would
    // surface as a generic P2003 — a domain-level message is more useful.
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new Error(`Cannot notify nonexistent user: ${userId}`);
    }

    return prisma.notification.create({
      data: {
        recipientId: userId,
        type: payload.type,
        message: payload.message,
        linkUrl: payload.linkUrl ?? null,
        // isRead relies on schema default (false).
      },
    });
  },

  async notifyRole(
    role: Role,
    payload: NotificationPayload,
  ): Promise<Notification[]> {
    const recipients = await prisma.user.findMany({
      where: { role, isActive: true },
      select: { id: true },
    });

    // Empty role is a valid runtime state (e.g. all PURCHASING_TEAM users
    // deactivated). Caller's flow should not break — return an empty array.
    if (recipients.length === 0) return [];

    // Promise.all of individual creates rather than createMany: the app
    // serves a small business (handful of users per role), so per-row
    // overhead is negligible and we keep the typed Notification[] return.
    // Switch to createManyAndReturn if user counts ever grow into the hundreds.
    return Promise.all(
      recipients.map((recipient) =>
        prisma.notification.create({
          data: {
            recipientId: recipient.id,
            type: payload.type,
            message: payload.message,
            linkUrl: payload.linkUrl ?? null,
          },
        }),
      ),
    );
  },
};
