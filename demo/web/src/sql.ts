import type { Database } from "@sqlite.org/sqlite-wasm";

import { publicTables, statistics } from "../../model.mjs";
import { defaultSql } from "./questions.ts";

const indicatorViews = Object.entries(statistics).map(([id, meta]) => ({
  id,
  view: meta.sqlView,
}));

export const presets: { id: string; label: string; sql: string }[] = [
  { id: "overview", label: "2025 overview", sql: defaultSql },
  {
    id: "fiscal-economy",
    label: "Local revenue and poverty",
    sql: `SELECT p.province,
       round(g.value / 1e6, 1) AS grdp_per_capita_m,
       round(tc.value / 1e6, 2) AS transfers_per_capita_m,
       fi.value AS local_revenue_pct,
       pov.value AS poverty_pct
FROM provinces p
JOIN grdp_per_capita g ON p.province_code = g.province_code AND g.year = 2025
JOIN transfers_per_capita tc ON p.province_code = tc.province_code AND tc.year = 2025
JOIN fiscal_independence fi ON p.province_code = fi.province_code AND fi.year = 2025
JOIN poverty_rate pov ON p.province_code = pov.province_code AND pov.year = 2025
ORDER BY local_revenue_pct DESC
LIMIT 15;`,
  },
  {
    id: "fdi-layoffs",
    label: "Investment vs. layoffs",
    sql: `SELECT i.province,
       round(i.value / 1e9, 2) AS investment_usd_b,
       l.value AS layoffs,
       li.value AS layoffs_per_1k_employers
FROM foreign_investment i
JOIN layoffs l USING (province_code, year)
JOIN layoffs_per_employer li USING (province_code, year)
WHERE year = 2025 AND l.value > 0
ORDER BY i.value DESC
LIMIT 15;`,
  },
  {
    id: "sources",
    label: "Sources",
    sql: `SELECT f.province,
       f.year,
       f.kg AS rice_kg,
       sw.url AS wage_url,
       sp.url AS price_url
FROM food_purchasing_power f
JOIN sources sw ON sw.source_sha256 = f.wage_source_sha256
JOIN sources sp ON sp.source_sha256 = f.price_source_sha256
WHERE f.year = 2025 AND f.food = 'rice'
ORDER BY f.kg DESC
LIMIT 10;`,
  },
];

export const schemaSummary = [
  "provinces(province_code, province)",
  "food_purchasing_power(province_code, province, year, food, kg, monthly_wage_idr, mean_price_idr_per_kg, price_days, wage_source_sha256, price_source_sha256)",
  "province_indicators(province_code, province, year, indicator, value, unit, note, source_sha256)",
  "indicator_sources(province_code, year, indicator, source_sha256)",
  "sources(source_sha256, label, format, url)",
  `Views: ${indicatorViews.map((item) => item.view).join(", ")}`,
];

let dbPromise: Promise<Database> | null = null;

export const loadDatabase = (): Promise<Database> => {
  if (dbPromise) {
    return dbPromise;
  }
  dbPromise = (async () => {
    const { default: sqlite3InitModule } =
      await import("@sqlite.org/sqlite-wasm");
    const sqlite3 = await sqlite3InitModule();
    const db = new sqlite3.oo1.DB(":memory:");
    db.exec({
      sql: `
        CREATE TABLE provinces (province_code TEXT PRIMARY KEY, province TEXT NOT NULL);
        CREATE TABLE food_purchasing_power (
          province_code TEXT NOT NULL,
          province TEXT NOT NULL,
          year INTEGER NOT NULL,
          food TEXT NOT NULL,
          kg REAL NOT NULL,
          monthly_wage_idr INTEGER NOT NULL,
          mean_price_idr_per_kg REAL NOT NULL,
          price_days INTEGER NOT NULL,
          wage_source_sha256 TEXT NOT NULL,
          price_source_sha256 TEXT NOT NULL
        );
        CREATE TABLE province_indicators (
          province_code TEXT NOT NULL,
          province TEXT NOT NULL,
          year INTEGER NOT NULL,
          indicator TEXT NOT NULL,
          value REAL,
          unit TEXT NOT NULL,
          note TEXT,
          source_sha256 TEXT
        );
        CREATE TABLE indicator_sources (
          province_code TEXT NOT NULL,
          year INTEGER NOT NULL,
          indicator TEXT NOT NULL,
          source_sha256 TEXT NOT NULL,
          PRIMARY KEY (indicator, year, province_code, source_sha256)
        ) WITHOUT ROWID;
        CREATE TABLE sources (
          source_sha256 TEXT PRIMARY KEY,
          label TEXT NOT NULL,
          format TEXT NOT NULL,
          url TEXT NOT NULL
        );
      `,
    });

    db.exec({ sql: "BEGIN;" });
    // One JSON parameter for each table is faster than one statement for each row.
    for (const [table, rows] of Object.entries(publicTables())) {
      const columns = Object.keys(rows[0]);
      const values = columns.map((column) => `value ->> '${column}'`);
      db.exec({
        sql: `INSERT INTO ${table} (${columns}) SELECT ${values} FROM json_each(?);`,
        bind: [JSON.stringify(rows)],
      });
    }
    const viewSql = indicatorViews
      .map(
        ({ id, view }) =>
          `CREATE VIEW ${view} AS SELECT * FROM province_indicators WHERE indicator = '${id}';`
      )
      .join("\n");
    db.exec({
      sql: `
        ${viewSql}
        CREATE INDEX idx_food_year ON food_purchasing_power(year, food, province_code);
        CREATE INDEX idx_ind_lookup ON province_indicators(indicator, year, province_code);
        COMMIT;
        PRAGMA query_only = ON;
      `,
    });
    return db;
  })();
  // A failed download must not stop the next try.
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
};

export const runQueryOnDb = (db: Database, query: string) => {
  const columnNames: string[] = [];
  const rows = db.exec({
    sql: query,
    rowMode: "array",
    returnValue: "resultRows",
    columnNames,
  });
  return { sql: query, columns: columnNames, rows };
};
