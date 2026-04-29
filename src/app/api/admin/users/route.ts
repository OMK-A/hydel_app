// POST /api/admin/users — ADMIN-only user creation.
// DEFENSE: passwords are bcrypt-hashed at cost 10, never round-tripped.
// Email uniqueness checked explicitly so the response is a friendly
// 400 instead of a generic 500 on the unique-constraint violation.
import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";

const BCRYPT_COST = 10;

const CreateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().toLowerCase().email().max(200),
  role: z.enum(["SALES", "PURCHASING_TEAM", "ADMIN"]),
  password: z.string().min(8).max(200),
});

export async function POST(req: Request) {
  await requireRole(["ADMIN"]);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = CreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }
  const { name, email, role, password } = parsed.data;

  // Friendly 400 for the common case of duplicate email — Postgres'
  // unique-constraint violation would surface as a generic 500 otherwise.
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return NextResponse.json(
      { error: "An account with that email already exists." },
      { status: 400 }
    );
  }

  try {
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    const created = await prisma.user.create({
      data: { name, email, role, passwordHash, isActive: true },
      select: { id: true },
    });
    return NextResponse.json({ id: created.id }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/admin/users] Unexpected error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
