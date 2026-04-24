import type { Role } from "@prisma/client";
import "next-auth";
import "next-auth/jwt";

/**
 * Module augmentation: extends NextAuth's built-in Session and JWT types
 * to include our custom fields (id, role). Without this, TypeScript
 * doesn't know session.user.role exists.
 */
declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      email: string;
      name: string;
      role: Role;
    };
  }

  interface User {
    id: string;
    email: string;
    name: string;
    role: Role;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    role: Role;
  }
}
