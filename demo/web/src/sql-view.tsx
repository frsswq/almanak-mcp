import { ChevronRight, CircleAlert, Download, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Textarea } from "@/components/ui/textarea";

import { exportSqlResult } from "../../export.mjs";
import { publicTables } from "../../model.mjs";
import type { Filters } from "./questions";
import { defaultSql, downloadFile } from "./questions";

type CellValue = string | number | null;

interface SqlResult {
  columns: string[];
  rows: CellValue[][];
}

interface SqliteDb {
  exec: (opts: {
    sql: string;
    bind?: CellValue[];
    rowMode?: "array";
    returnValue?: "resultRows";
    columnNames?: string[];
  }) => unknown[][];
}

const presets: { id: string; label: string; sql: string }[] = [
  { id: "overview", label: "2025 overview", sql: defaultSql },
  {
    id: "fdi-layoffs",
    label: "Investment vs. layoffs",
    sql: `SELECT i.province,
       round(i.value / 1e9, 2) AS investment_usd_b,
       l.value AS layoffs,
       round(i.value / NULLIF(l.value, 0), 0) AS usd_per_layoff
FROM foreign_investment i
JOIN layoffs l USING (province_code, year)
WHERE year = 2025 AND l.value > 0
ORDER BY i.value DESC
LIMIT 15;`,
  },
  {
    id: "transfers-food",
    label: "Transfers vs. wages",
    sql: `SELECT t.province,
       round(t.value / 1e12, 2) AS transfers_idr_t,
       f.monthly_wage_idr,
       f.kg AS rice_kg
FROM fiscal_transfers t
JOIN food_purchasing_power f USING (province_code, year)
WHERE year = 2025 AND f.food = 'rice'
ORDER BY t.value DESC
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

const schemaSummary = [
  "provinces(province_code, province)",
  "food_purchasing_power(province_code, province, year, food, kg, monthly_wage_idr, mean_price_idr_per_kg, price_days, wage_source_sha256, price_source_sha256)",
  "province_indicators(province_code, province, year, indicator, value, unit, note, source_sha256)",
  "sources(source_sha256, label, format, url)",
  "Views: foreign_investment, forest_fires, layoffs, subsidized_housing, fiscal_transfers",
];

let dbPromise: Promise<SqliteDb> | null = null;

const loadDatabase = (): Promise<SqliteDb> => {
  if (dbPromise) {
    return dbPromise;
  }
  dbPromise = (async () => {
    const { default: sqlite3InitModule } =
      await import("@sqlite.org/sqlite-wasm");
    const sqlite3 = await sqlite3InitModule();
    const db = new sqlite3.oo1.DB(":memory:") as unknown as SqliteDb;
    const tables = publicTables();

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
        CREATE TABLE sources (
          source_sha256 TEXT PRIMARY KEY,
          label TEXT NOT NULL,
          format TEXT NOT NULL,
          url TEXT NOT NULL
        );
      `,
    });

    db.exec({ sql: "BEGIN;" });
    for (const row of tables.provinces) {
      db.exec({
        sql: "INSERT INTO provinces VALUES (?, ?);",
        bind: [row.province_code, row.province],
      });
    }
    for (const row of tables.food_purchasing_power) {
      db.exec({
        sql: "INSERT INTO food_purchasing_power VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);",
        bind: [
          row.province_code,
          row.province,
          row.year,
          row.food,
          row.kg,
          row.monthly_wage_idr,
          row.mean_price_idr_per_kg,
          row.price_days,
          row.wage_source_sha256,
          row.price_source_sha256,
        ],
      });
    }
    for (const row of tables.province_indicators) {
      db.exec({
        sql: "INSERT INTO province_indicators VALUES (?, ?, ?, ?, ?, ?, ?, ?);",
        bind: [
          row.province_code,
          row.province,
          row.year,
          row.indicator,
          row.value,
          row.unit,
          row.note,
          row.source_sha256,
        ],
      });
    }
    for (const row of tables.sources) {
      db.exec({
        sql: "INSERT INTO sources VALUES (?, ?, ?, ?);",
        bind: [row.source_sha256, row.label, row.format, row.url],
      });
    }
    db.exec({
      sql: `
        CREATE VIEW foreign_investment AS SELECT * FROM province_indicators WHERE indicator = 'investment';
        CREATE VIEW forest_fires AS SELECT * FROM province_indicators WHERE indicator = 'fires';
        CREATE VIEW layoffs AS SELECT * FROM province_indicators WHERE indicator = 'layoffs';
        CREATE VIEW subsidized_housing AS SELECT * FROM province_indicators WHERE indicator = 'housing';
        CREATE VIEW fiscal_transfers AS SELECT * FROM province_indicators WHERE indicator = 'transfers';
        CREATE INDEX idx_food_year ON food_purchasing_power(year, food, province_code);
        CREATE INDEX idx_ind_lookup ON province_indicators(indicator, year, province_code);
        COMMIT;
        PRAGMA query_only = ON;
      `,
    });
    return db;
  })();
  return dbPromise;
};

const runQueryOnDb = (db: SqliteDb, query: string): SqlResult => {
  const columnNames: string[] = [];
  const rows = db.exec({
    sql: query,
    rowMode: "array",
    returnValue: "resultRows",
    columnNames,
  }) as CellValue[][];
  return {
    columns: columnNames,
    rows,
  };
};

const renderCell = (cell: CellValue) => {
  if (cell === null) {
    return <span className="text-muted-foreground">null</span>;
  }
  if (typeof cell === "string" && cell.startsWith("https://")) {
    return (
      <a
        href={cell}
        target="_blank"
        rel="noreferrer"
        className="underline underline-offset-2"
      >
        {cell}
      </a>
    );
  }
  return String(cell);
};

const SqlView = ({
  filters,
  change,
}: {
  filters: Filters;
  change: (next: Partial<Filters>) => void;
}) => {
  const [sql, setSql] = useState(filters.sql);
  // A link can carry any query, so only the starter queries run on their own.
  const startQuery = useRef(
    presets.some((preset) => preset.sql === filters.sql) ? filters.sql : null
  );
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading"
  );
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SqlResult | null>(null);
  const [showAll, setShowAll] = useState(false);
  const dbRef = useRef<SqliteDb | null>(null);

  const execute = (query: string) => {
    const db = dbRef.current;
    if (!db) {
      return;
    }
    change({ sql: query });
    try {
      setResult(runQueryOnDb(db, query));
      setShowAll(false);
      setError(null);
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : "Query failed");
    }
  };

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const db = await loadDatabase();
        if (!active) {
          return;
        }
        dbRef.current = db;
        setStatus("ready");
        if (startQuery.current) {
          setResult(runQueryOnDb(db, startQuery.current));
        }
      } catch (error_) {
        if (!active) {
          return;
        }
        setStatus("error");
        setError(
          error_ instanceof Error
            ? error_.message
            : "Could not load the database"
        );
      }
    };
    init();
    return () => {
      active = false;
    };
  }, []);

  const handleExport = (format: "csv" | "json") => {
    if (!result) {
      return;
    }
    const bundle = exportSqlResult({
      sql,
      columns: result.columns,
      rows: result.rows,
    });
    if (format === "csv") {
      downloadFile(
        `${bundle.filename}.csv`,
        bundle.csv,
        "text/csv;charset=utf-8"
      );
      return;
    }
    downloadFile(
      `${bundle.filename}.json`,
      bundle.json,
      "application/json;charset=utf-8"
    );
  };

  let visibleRows: CellValue[][] = [];
  if (result) {
    visibleRows = showAll ? result.rows : result.rows.slice(0, 50);
  }

  return (
    <div className="workbench-stack">
      <div className="workbench-head">
        <h1>Query the data with SQLite</h1>
        <Button onClick={() => execute(sql)} disabled={status !== "ready"}>
          <Play data-icon="inline-start" />
          Run query
        </Button>
      </div>

      <Collapsible>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <fieldset
            className="flex flex-wrap gap-1.5"
            aria-label="Starter queries"
          >
            {presets.map((preset) => (
              <Button
                key={preset.id}
                size="sm"
                variant={sql === preset.sql ? "secondary" : "ghost"}
                aria-pressed={sql === preset.sql}
                onClick={() => {
                  setSql(preset.sql);
                  execute(preset.sql);
                }}
              >
                {preset.label}
              </Button>
            ))}
          </fieldset>
          <CollapsibleTrigger render={<Button size="sm" variant="ghost" />}>
            <ChevronRight
              data-icon="inline-start"
              className="group-aria-expanded/button:rotate-90"
            />
            Tables and columns
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent className="mt-3">
          <ul className="bg-muted text-muted-foreground flex flex-col gap-1 rounded-lg p-3 font-mono text-xs">
            {schemaSummary.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </CollapsibleContent>
      </Collapsible>

      <div className="font-mono">
        <Textarea
          aria-label="SQL query"
          className="min-h-48"
          spellCheck={false}
          value={sql}
          onChange={(event) => setSql(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault();
              execute(sql);
            }
          }}
        />
      </div>

      {status === "loading" && (
        <p className="text-muted-foreground text-sm">Loading the database...</p>
      )}
      {error && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {result && (
        <section className="flex flex-col gap-3" aria-label="Query results">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted-foreground text-xs">
              {result.rows.length} {result.rows.length === 1 ? "row" : "rows"}
            </p>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleExport("csv")}
              >
                <Download data-icon="inline-start" />
                Download CSV
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleExport("json")}
              >
                <Download data-icon="inline-start" />
                Download JSON
              </Button>
            </div>
          </div>

          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  {result.columns.map((col) => (
                    <th key={col} className="font-mono text-xs">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td
                        key={`${rIdx}-${cIdx}`}
                        className="font-mono text-xs tabular-nums"
                      >
                        {renderCell(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {result.rows.length > 50 && !showAll && (
            <Button
              size="sm"
              variant="outline"
              className="w-fit"
              onClick={() => setShowAll(true)}
            >
              Show all {result.rows.length} rows
            </Button>
          )}
        </section>
      )}
    </div>
  );
};

export default SqlView;
