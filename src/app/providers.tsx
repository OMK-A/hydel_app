// Client-side context providers. NextAuth's SessionProvider exposes
// useSession() to any descendant Client Component. Server Components
// read the session via getServerSession(authOptions) instead.
"use client";

import { SessionProvider } from "next-auth/react";

export function Providers({ children }: { children: React.ReactNode }) {
  return <SessionProvider>{children}</SessionProvider>;
}
