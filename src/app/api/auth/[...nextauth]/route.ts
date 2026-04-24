import NextAuth from "next-auth";
import { authOptions } from "@/lib/auth";

// The catch-all route NextAuth uses for all its endpoints:
// /api/auth/signin, /api/auth/signout, /api/auth/session, /api/auth/csrf, etc.
const handler = NextAuth(authOptions);
export { handler as GET, handler as POST };
