/**
 * Generates an expanded djawahir-export.csv with 100-150 French hydraulics
 * products across multiple categories. Overwrites the existing CSV.
 *
 * Product codes use the same PREFIX-TYPE-SIZE pattern as the hand-authored
 * industrial rows (PMP-, VLV-, etc.). New prefixes don't overlap with the
 * originals so running both seed scripts against the same DB is safe.
 *
 * Usage:
 *   npx tsx scripts/generate-expanded-djawahir-csv.ts
 */

import * as fs from "fs/promises";
import * as path from "path";

type Template = {
  prefix: string;
  name: string;
  sizes: (string | number)[];
  qtyRange: [number, number];
  priceRange: [number, number];
};

const templates: Template[] = [
  // Vannes (Valves)
  {
    prefix: "VAN-PVC",
    name: "Vanne PVC Ø{size}mm",
    sizes: [20, 25, 32, 40, 50, 63, 75, 90, 110],
    qtyRange: [10, 80],
    priceRange: [700, 3500],
  },
  {
    prefix: "VAN-LAI",
    name: "Vanne Laiton Ø{size}mm",
    sizes: [15, 20, 25, 32, 40, 50],
    qtyRange: [15, 60],
    priceRange: [1200, 4500],
  },
  {
    prefix: "VAN-ACR",
    name: "Vanne Acier Ø{size}mm",
    sizes: [50, 63, 75, 90, 110, 125],
    qtyRange: [5, 40],
    priceRange: [3500, 12000],
  },

  // Raccords (Fittings)
  {
    prefix: "RAC-PVC",
    name: "Raccord PVC Ø{size}mm",
    sizes: [20, 25, 32, 40, 50, 63],
    qtyRange: [30, 120],
    priceRange: [180, 850],
  },
  {
    prefix: "RAC-LAI",
    name: "Raccord Laiton {size}",
    sizes: ["12x17", "15x21", "20x27", "26x34", "33x42"],
    qtyRange: [40, 100],
    priceRange: [350, 1200],
  },
  {
    prefix: "RAC-ACR",
    name: "Raccord Acier Ø{size}mm",
    sizes: [25, 32, 40, 50, 63, 75],
    qtyRange: [20, 70],
    priceRange: [850, 2500],
  },

  // Tuyaux (Pipes/Tubing)
  {
    prefix: "TUY-PER",
    name: "Tuyau PER Ø{size}mm (50m)",
    sizes: [12, 16, 20, 25],
    qtyRange: [8, 35],
    priceRange: [3500, 8500],
  },
  {
    prefix: "TUY-PVC",
    name: "Tuyau PVC rigide Ø{size}mm (3m)",
    sizes: [20, 25, 32, 40, 50, 63, 75, 90, 110],
    qtyRange: [15, 60],
    priceRange: [450, 2800],
  },
  {
    prefix: "TUY-CUI",
    name: "Tuyau Cuivre Ø{size}mm (5m)",
    sizes: [10, 12, 14, 16, 18, 22],
    qtyRange: [10, 50],
    priceRange: [2200, 6500],
  },

  // Clapets (Check valves)
  {
    prefix: "CLA-RET",
    name: "Clapet anti-retour Ø{size}mm",
    sizes: [15, 20, 25, 32, 40, 50],
    qtyRange: [25, 80],
    priceRange: [550, 1850],
  },
  {
    prefix: "CLA-CRE",
    name: "Clapet crépine Ø{size}mm",
    sizes: [20, 25, 32, 40, 50, 63],
    qtyRange: [15, 60],
    priceRange: [680, 2200],
  },

  // Manomètres (Pressure gauges) — different bar ranges from existing MAN-GLY-100/400
  {
    prefix: "MAN-GLY",
    name: "Manomètre glycérine {size}bar",
    sizes: [4, 6, 10, 16, 25, 40],
    qtyRange: [20, 70],
    priceRange: [850, 2500],
  },
  {
    prefix: "MAN-AIG",
    name: "Manomètre aiguille {size}bar",
    sizes: [6, 10, 16, 25],
    qtyRange: [15, 50],
    priceRange: [650, 1800],
  },

  // Pompes (Pumps) — domestic/surface, distinct from industrial PMP- prefix
  {
    prefix: "POM-IMM",
    name: "Pompe immergée {size}W",
    sizes: [500, 750, 1000, 1500, 2200],
    qtyRange: [3, 18],
    priceRange: [8500, 32000],
  },
  {
    prefix: "POM-SUR",
    name: "Pompe surface {size}W",
    sizes: [600, 800, 1100, 1500],
    qtyRange: [5, 25],
    priceRange: [6500, 22000],
  },

  // Filtres (Filters) — residential water, distinct from industrial FLT- prefix
  {
    prefix: "FIL-EAU",
    name: "Filtre à eau Ø{size}mm",
    sizes: [20, 25, 32, 40],
    qtyRange: [12, 45],
    priceRange: [1200, 3800],
  },
  {
    prefix: "FIL-CAR",
    name: "Cartouche filtre {size}µm",
    sizes: [5, 10, 20, 50],
    qtyRange: [30, 90],
    priceRange: [350, 950],
  },

  // Robinets (Faucets / stop valves)
  {
    prefix: "ROB-FLO",
    name: "Robinet flotteur Ø{size}mm",
    sizes: [12, 15, 20],
    qtyRange: [25, 70],
    priceRange: [450, 1350],
  },
  {
    prefix: "ROB-ARR",
    name: "Robinet d'arrêt Ø{size}mm",
    sizes: [15, 20, 25, 32],
    qtyRange: [30, 85],
    priceRange: [550, 1650],
  },
];

function rand(min: number, max: number): number {
  return Math.random() * (max - min) + min;
}

async function main() {
  const csvRows: string[] = ["productCode,productName,quantityInStock,unitPrice"];

  for (const tpl of templates) {
    for (const size of tpl.sizes) {
      const sizeStr = String(size).replace(/x/, "-").padStart(3, "0");
      const code = `${tpl.prefix}-${sizeStr}`;
      const name = tpl.name.replace("{size}", String(size));

      const qty = Math.floor(rand(tpl.qtyRange[0], tpl.qtyRange[1]));

      // Round to nearest 50 DZD for realistic looking prices
      const rawPrice = rand(tpl.priceRange[0], tpl.priceRange[1]);
      const price = Math.round(rawPrice / 50) * 50;

      csvRows.push(`${code},${name},${qty},${price}.00`);
    }
  }

  const productCount = csvRows.length - 1;
  console.log(`Generated ${productCount} products across ${templates.length} categories`);

  const csvPath = path.resolve(process.cwd(), "djawahir-sync/djawahir-export.csv");
  await fs.writeFile(csvPath, csvRows.join("\n"), "utf-8");

  console.log(`Written to ${csvPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
