/**
 * DEFENSE: RBAC layer 2. Middleware (layer 1) only checks "logged in?";
 * this file checks "allowed HERE?". Every privileged page or API
 * mutation calls requireRole(...) which redirects/throws on mismatch.
 *
 * RBAC (Role-Based Access Control) helpers.
 *
 * This file is the single source of truth for "is the user allowed to do X?"
 * checks throughout the app. Pages and API routes import from here instead
 * of duplicating session/role logic everywhere.
 *
 * Two layers of protection in this app:
 *   1. src/middleware.ts — perimeter guard (authentication: are you logged in?)
 *   2. This file — fine-grained checks (authorization: are you allowed HERE?)
 *
 * Mapped to GRASP patterns:
 *   - Pure Fabrication: this file exists for software design, not domain reality
 *   - Indirection: shields call sites from NextAuth internals
 *   - High Cohesion: all role-checking logic concentrated in one place
 *   - Protected Variations: if auth strategy changes, only this file changes
 */

import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import type { Role } from "@prisma/client";

/**
 * Returns the currently logged-in user, or null if no one is.
 * Wraps NextAuth's getServerSession so callers don't need to know
 * about authOptions or the session object's shape.
 */
export async function getCurrentUser() {
  const session = await getServerSession(authOptions);
  return session?.user ?? null;
}

/**
 * Returns the current user, or redirects to /login if not logged in.
 * Use this in Server Components and Route Handlers where authentication
 * is mandatory. The redirect() call short-circuits, so the return type
 * is non-nullable — callers don't need to null-check.
 */
export async function requireAuth() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/**
 * Returns the current user IF they have one of the allowed roles.
 * Otherwise: redirects to /login if not authenticated, or to /dashboard
 * if authenticated but lacks the required role.
 *
 * Usage example inside a Server Component:
 *   const user = await requireRole(["ADMIN"]);
 *   // From here on, TypeScript knows user is non-null AND has role ADMIN.
 *
 * @param allowedRoles - the roles permitted to access the calling page/route
 */
export async function requireRole(allowedRoles: Role[]) {
  const user = await requireAuth(); // handles the not-logged-in case
  if (!allowedRoles.includes(user.role)) {
    // Authenticated but unauthorized — send back to dashboard home.
    // We don't throw 403 because in a UI flow, redirect is friendlier
    // than an error page. API routes that need a true 403 should use
    // their own check via getCurrentUser().
    redirect("/dashboard");
  }
  return user;
}