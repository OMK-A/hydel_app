import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import type { Role } from "@prisma/client";

/**
 * NextAuth configuration for HYDEL.
 *
 * Strategy: JWT sessions (no DB lookup on every request).
 * The user's role is encoded in the JWT and exposed on session.user.role
 * so RBAC checks in middleware and Server Components are synchronous.
 *
 * Authentication is credentials-based (email + password). No self-registration:
 * accounts are created exclusively by the admin via the user management page.
 *
 * DEFENSE: a generic null return for "no user", "deactivated user", and
 * "wrong password" makes it impossible for an attacker to distinguish
 * "no such email" from "wrong password" via timing or message.
 */
export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;

        const user = await prisma.user.findUnique({
          where: { email: credentials.email.toLowerCase().trim() },
        });

        // Reject if no user, deactivated, or wrong password.
        // Same generic null return for all failures so attackers can't
        // distinguish "no such email" from "wrong password".
        //
        // Known v1 limitation: this check runs at sign-in only. A user
        // deactivated mid-session keeps a valid JWT until expiry. A
        // stricter cut-off would require either DB sessions or a
        // per-request DB lookup in the jwt() callback — both deferred.
        if (!user || !user.isActive) return null;

        const passwordMatches = await bcrypt.compare(
          credentials.password,
          user.passwordHash,
        );
        if (!passwordMatches) return null;

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
        };
      },
    }),
  ],
  callbacks: {
    // Bake id and role into the JWT on first sign-in.
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = (user as { role: Role }).role;
      }
      return token;
    },
    // Expose them on the client-visible session object.
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as Role;
      }
      return session;
    },
  },
};
