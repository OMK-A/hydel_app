/**
 * Next.js middleware — runs at the network perimeter on every matching request,
 * BEFORE any page or API route code executes.
 *
 * Responsibility: authentication only ("are you logged in?").
 * Authorization (role-checking) happens inside pages via src/lib/rbac.ts.
 *
 * This is layer 1 of the defense-in-depth RBAC strategy.
 *
 * DEFENSE: defense-in-depth has two layers — middleware here, plus
 * requireRole() in every page/route that mutates data. A bug in either
 * layer alone won't expose privileged actions.
 *
 * Implementation: NextAuth provides a `withAuth` helper that wraps middleware
 * and automatically redirects unauthenticated requests to the login page
 * configured in authOptions.pages.signIn (which is "/login" in our case).
 */

export { default } from "next-auth/middleware";

/**
 * Path matcher: which URLs this middleware applies to.
 *
 * `/dashboard/:path*` means: /dashboard, /dashboard/orders,
 * /dashboard/anything-deeper, etc. — every page under /dashboard.
 *
 * Public pages (/, /login) are NOT matched, so they're freely accessible.
 */
export const config = {
  matcher: ["/dashboard/:path*"],
};
