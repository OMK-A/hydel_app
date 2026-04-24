import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  console.log("🌱 Seeding database...");

  // Wipe in dependency order — child tables before parents.
  await prisma.purchaseRequestItem.deleteMany();
  await prisma.purchaseRequest.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.stockCheckSession.deleteMany();
  await prisma.proformaInvoice.deleteMany();
  await prisma.commercialProposal.deleteMany();
  await prisma.clientOrder.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.supplierProduct.deleteMany();
  await prisma.supplier.deleteMany();
  await prisma.stockSnapshot.deleteMany();
  await prisma.user.deleteMany();

  const passwordHash = await bcrypt.hash("password123", 10);

  // ---- Users (one per role — 3 total per spec) ----
  await prisma.user.create({
    data: {
      email: "admin@hydel.local",
      name: "Admin User",
      passwordHash,
      role: "ADMIN",
    },
  });

  await prisma.user.create({
    data: {
      email: "sales@hydel.local",
      name: "Sales User",
      passwordHash,
      role: "SALES",
    },
  });

  const purchasing = await prisma.user.create({
    data: {
      email: "purchasing@hydel.local",
      name: "Purchasing User",
      passwordHash,
      role: "PURCHASING_TEAM",
    },
  });

  // ---- Suppliers (all neutral 2.5 defaults — Purchasing edits later) ----
  const supplierA = await prisma.supplier.create({
    data: {
      name: "Hydraulique Algérie SARL",
      contactEmail: "contact@hydraulique-dz.com",
      contactPhone: "+213 21 555 0101",
      createdById: purchasing.id,
      // Scores explicitly omitted to use schema defaults (2.5 each).
    },
  });

  const supplierB = await prisma.supplier.create({
    data: {
      name: "Industrial Components Co.",
      contactEmail: "sales@indcomp.com",
      contactPhone: "+213 21 555 0202",
      createdById: purchasing.id,
    },
  });

  const supplierC = await prisma.supplier.create({
    data: {
      name: "QuickParts Distribution",
      contactEmail: "info@quickparts.dz",
      contactPhone: "+213 21 555 0303",
      createdById: purchasing.id,
    },
  });

  // ---- Supplier products (price differentiation drives the ranking demo) ----
  await prisma.supplierProduct.createMany({
    data: [
      { supplierId: supplierA.id, productCode: "HYD-001", productName: "Hydraulic Pump 5HP",     unitPrice: 45000.00, deliveryTimeDays: 7  },
      { supplierId: supplierB.id, productCode: "HYD-001", productName: "Hydraulic Pump 5HP",     unitPrice: 38000.00, deliveryTimeDays: 14 },
      { supplierId: supplierC.id, productCode: "HYD-001", productName: "Hydraulic Pump 5HP",     unitPrice: 35000.00, deliveryTimeDays: 21 },
      { supplierId: supplierA.id, productCode: "FIT-203", productName: "Brass Fitting 1/2\"",     unitPrice: 1200.00,  deliveryTimeDays: 3  },
      { supplierId: supplierB.id, productCode: "FIT-203", productName: "Brass Fitting 1/2\"",     unitPrice: 1100.00,  deliveryTimeDays: 5  },
      { supplierId: supplierA.id, productCode: "VLV-117", productName: "Pressure Valve 200bar",   unitPrice: 8500.00,  deliveryTimeDays: 10 },
    ],
  });

  // ---- Stock snapshot (simulates a Djawahir CSV import) ----
  await prisma.stockSnapshot.createMany({
    data: [
      { productCode: "HYD-001", productName: "Hydraulic Pump 5HP",     quantityInStock: 2  }, // partial
      { productCode: "FIT-203", productName: "Brass Fitting 1/2\"",     quantityInStock: 50 }, // available
      { productCode: "VLV-117", productName: "Pressure Valve 200bar",   quantityInStock: 0  }, // missing
    ],
  });

  console.log("✅ Seed complete.");
  console.log("");
  console.log("Test accounts (password: password123):");
  console.log("  admin@hydel.local       → ADMIN");
  console.log("  sales@hydel.local       → SALES");
  console.log("  purchasing@hydel.local  → PURCHASING_TEAM");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
