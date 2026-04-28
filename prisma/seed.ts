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
  const admin = await prisma.user.create({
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

  await prisma.user.create({
    data: {
      email: "purchasing@hydel.local",
      name: "Purchasing User",
      passwordHash,
      role: "PURCHASING_TEAM",
    },
  });

  // ---- Suppliers + their product catalogues (D1 ranking demo) ----
  // Idempotency guard: if any supplier already exists (e.g., the wipe
  // block above was edited or a partial seed already ran), don't try to
  // re-insert. The deleteMany at the top normally clears this on a fresh
  // run; this check is defense-in-depth for non-fresh runs.
  const existingSuppliers = await prisma.supplier.count();
  let supplierCount = 0;
  let productCount = 0;
  if (existingSuppliers > 0) {
    console.log(
      `ℹ️  Skipping supplier seed — ${existingSuppliers} supplier(s) already in DB.`
    );
  } else {
    // Five suppliers with deliberately varied scores. Combined with the
    // overlapping price tables below, this produces a non-trivial ranking
    // for each productCode.
    const suppliersToSeed = [
      {
        name: "Hydraulique Pro Algérie",
        contactEmail: "contact@hydraupro.dz",
        paymentFlexibilityScore: 4.5,
        availabilityScore: 4.0,
        customerServiceScore: 4.5,
        products: [
          {
            productCode: "MAN-GLY-100",
            productName: "Manomètre glycérine 0-100bar 63mm",
            unitPrice: "1500.00",
          },
          {
            productCode: "VRN-DBL-002",
            productName: "Vérin double effet 80/45x500",
            unitPrice: "49500.00",
          },
          {
            productCode: "PMP-PIS-002",
            productName: "Pompe à pistons radiaux 80cc",
            unitPrice: "215000.00",
          },
        ],
      },
      {
        name: "Sarl ProMécanique",
        contactEmail: "ventes@promecanique.dz",
        paymentFlexibilityScore: 3.0,
        availabilityScore: 4.5,
        customerServiceScore: 3.5,
        products: [
          {
            productCode: "MAN-GLY-100",
            productName: "Manomètre glycérine 0-100bar 63mm",
            unitPrice: "1380.00",
          },
          {
            productCode: "VRN-DBL-002",
            productName: "Vérin double effet 80/45x500",
            unitPrice: "47800.00",
          },
          {
            productCode: "ZZZ-CUSTOM-01",
            productName: "Joint personnalisé carbone 50mm",
            unitPrice: "8500.00",
          },
        ],
      },
      {
        name: "Industries Boumerdès",
        contactEmail: "commercial@indus-bdes.dz",
        paymentFlexibilityScore: 5.0,
        availabilityScore: 3.5,
        customerServiceScore: 4.0,
        products: [
          {
            productCode: "MAN-GLY-100",
            productName: "Manomètre glycérine 0-100bar 63mm",
            unitPrice: "1620.00",
          },
          {
            productCode: "VRN-DBL-002",
            productName: "Vérin double effet 80/45x500",
            unitPrice: "51000.00",
          },
          {
            productCode: "PMP-PIS-002",
            productName: "Pompe à pistons radiaux 80cc",
            unitPrice: "208000.00",
          },
        ],
      },
      {
        name: "Comptoir Hydraulique Oran",
        contactEmail: "info@compt-oran.dz",
        paymentFlexibilityScore: 2.5,
        availabilityScore: 4.0,
        customerServiceScore: 4.0,
        products: [
          {
            productCode: "MAN-GLY-100",
            productName: "Manomètre glycérine 0-100bar 63mm",
            unitPrice: "1450.00",
          },
        ],
      },
      {
        name: "EuroParts DZ",
        contactEmail: "orders@europarts.dz",
        paymentFlexibilityScore: 3.5,
        availabilityScore: 5.0,
        customerServiceScore: 2.5,
        products: [
          {
            productCode: "VRN-DBL-002",
            productName: "Vérin double effet 80/45x500",
            unitPrice: "46500.00",
          },
          {
            productCode: "PMP-PIS-002",
            productName: "Pompe à pistons radiaux 80cc",
            unitPrice: "222000.00",
          },
          {
            productCode: "ZZZ-CUSTOM-01",
            productName: "Joint personnalisé carbone 50mm",
            unitPrice: "9200.00",
          },
        ],
      },
    ];

    for (const s of suppliersToSeed) {
      await prisma.supplier.create({
        data: {
          name: s.name,
          contactEmail: s.contactEmail,
          paymentFlexibilityScore: s.paymentFlexibilityScore,
          availabilityScore: s.availabilityScore,
          customerServiceScore: s.customerServiceScore,
          createdById: admin.id,
          products: {
            create: s.products.map((p) => ({
              productCode: p.productCode,
              productName: p.productName,
              unitPrice: p.unitPrice,
              // deliveryTimeDays defaults to 7 in the schema.
            })),
          },
        },
      });
      supplierCount += 1;
      productCount += s.products.length;
    }
  }


  console.log("✅ Seed complete.");
  console.log(`   Seeded ${supplierCount} suppliers with ${productCount} products.`);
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
