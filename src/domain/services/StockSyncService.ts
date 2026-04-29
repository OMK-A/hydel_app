/**
 * StockSyncService — Anti-Corruption Layer (DDD).
 *
 * DEFENSE: only this file knows the Djawahir CSV row shape. Any
 * change to Djawahir's export format is contained here; the rest of
 * the system queries StockSnapshot via Prisma and stays oblivious.
 *
 * Façade over the Djawahir CSV import. Reads the CSV file Djawahir
 * exports every ~5 minutes, parses it, and upserts every row into
 * the StockSnapshot table — our cached view of stock state.
 *
 * Architecturally this is an Anti-Corruption Layer: Djawahir's
 * external data format never reaches the domain. Only this file
 * knows the CSV structure; the rest of the system queries
 * StockSnapshot through Prisma.
 *
 * Sync is mtime-cached: if the CSV file's modification timestamp
 * has not changed since the last successful sync, we skip the
 * parse + upsert entirely. This makes the sync safe to call on
 * every order creation without thrashing the database.
 */

import { readFile, stat } from "node:fs/promises";
import Papa from "papaparse";
import { prisma } from "@/lib/prisma";

// ──────────────────────────────────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────────────────────────────────

type DjawahirRow = {
  productCode: string;
  productName: string;
  quantityInStock: string;
  unitPrice: string;
};

// Tolerates blank cells, French decimal commas, and non-numeric junk.
// Returns a string because Prisma's Decimal accepts string input directly.
const parseDecimal = (s: string | undefined | null): string | null => {
  if (!s || s.trim() === "") return null;
  const n = Number(s.replace(",", "."));
  if (!isFinite(n)) return null;
  return n.toFixed(2);
};

export type SyncResult = {
  rowsParsed: number;
  rowsUpserted: number;
  csvFilePath: string;
  skipped: boolean;
  skippedReason?: "unchanged";
};

// ──────────────────────────────────────────────────────────────────────────
// Module-level cache for mtime-based skip
//
// Persists for the lifetime of the Node process. In Next.js dev mode,
// hot-reload resets it (correct: a code change should force a fresh
// sync). In production, it lives until the server restarts.
// ──────────────────────────────────────────────────────────────────────────

let lastSyncedMtimeMs: number | null = null;

// ──────────────────────────────────────────────────────────────────────────
// Service
// ──────────────────────────────────────────────────────────────────────────

export const StockSyncService = {
  /**
   * Read the Djawahir CSV, parse it, and upsert every row into
   * StockSnapshot. Skips the entire operation if the CSV's mtime
   * has not changed since the last successful sync.
   */
  async syncFromDjawahir(): Promise<SyncResult> {
    const csvPath = process.env.DJAWAHIR_CSV_PATH;
    if (!csvPath) {
      throw new Error(
        "DJAWAHIR_CSV_PATH environment variable is not set. " +
          "Configure it in .env.local — see CLAUDE.md."
      );
    }

    // ── Freshness check ────────────────────────────────────────────────
    // stat() gives us file metadata without reading the contents.
    // Cheap operation; safe to do on every call.
    const fileStats = await stat(csvPath);
    const currentMtimeMs = fileStats.mtimeMs;

    if (lastSyncedMtimeMs !== null && currentMtimeMs === lastSyncedMtimeMs) {
      // File hasn't changed since last sync. Skip everything.
      return {
        rowsParsed: 0,
        rowsUpserted: 0,
        csvFilePath: csvPath,
        skipped: true,
        skippedReason: "unchanged",
      };
    }

    // ── Parse ──────────────────────────────────────────────────────────
    const fileContents = await readFile(csvPath, "utf-8");
    const parsed = Papa.parse<DjawahirRow>(fileContents, {
      header: true,
      skipEmptyLines: true,
    });

    if (parsed.errors.length > 0) {
      const summary = parsed.errors
        .slice(0, 3)
        .map((e) => `row ${e.row}: ${e.message}`)
        .join("; ");
      throw new Error(`CSV parse errors: ${summary}`);
    }

    // ── Upsert every row into StockSnapshot ────────────────────────────
    // We use Promise.all of upserts rather than $transaction:
    //   - Each upsert is independent; no inter-row consistency needed
    //   - StockSnapshot is a derived cache, not source-of-truth
    //   - For ~40 rows the parallelism is faster than a serial transaction
    // For thousands of rows we'd switch to a batched createMany + updateMany
    // strategy. Noted as a future optimization in study-later.md.
    const upserts = parsed.data.map((row) =>
      prisma.stockSnapshot.upsert({
        where: { productCode: row.productCode },
        create: {
          productCode: row.productCode,
          productName: row.productName,
          quantityInStock: parseInt(row.quantityInStock, 10) || 0,
          unitPrice: parseDecimal(row.unitPrice),
        },
        update: {
          productName: row.productName,
          quantityInStock: parseInt(row.quantityInStock, 10) || 0,
          unitPrice: parseDecimal(row.unitPrice),
          // lastUpdatedAt updates automatically via @updatedAt
        },
      })
    );

    await Promise.all(upserts);

    // ── Mark this mtime as synced ──────────────────────────────────────
    // Set ONLY after success. If anything above threw, the cache is
    // unchanged and the next call will retry from scratch.
    lastSyncedMtimeMs = currentMtimeMs;

    return {
      rowsParsed: parsed.data.length,
      rowsUpserted: parsed.data.length,
      csvFilePath: csvPath,
      skipped: false,
    };
  },
};