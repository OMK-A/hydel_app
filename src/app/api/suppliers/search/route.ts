// GET /api/suppliers/search?q=… — Supplier name autocomplete.
// Searches Supplier.name accent-insensitively via Postgres unaccent +
// ILIKE. Returns { id, name } pairs only. PURCHASING_TEAM + ADMIN.
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";

type SearchRow = {
  id: string;
  name: string;
};

export async function GET(req: NextRequest) {
  await requireRole(["PURCHASING_TEAM", "ADMIN"]);

  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";

  if (q.length < 2) {
    return NextResponse.json([], { status: 200 });
  }

  const pattern = `%${q}%`;
  const rows = await prisma.$queryRaw<SearchRow[]>`
    SELECT id, name
    FROM "Supplier"
    WHERE
      "deletedAt" IS NULL AND
      unaccent(LOWER(name)) LIKE unaccent(LOWER(${pattern}))
    ORDER BY name
    LIMIT 20
  `;

  return NextResponse.json(rows, { status: 200 });
}
