import type { Database, SqlValue } from "@sqlite.org/sqlite-wasm";
import { ChevronRight, CircleAlert } from "lucide-react";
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
import type { Filters } from "./questions";
import { downloadBundle } from "./questions";
import { loadDatabase, presets, runQueryOnDb, schemaSummary } from "./sql";

type SqlResult = ReturnType<typeof runQueryOnDb>;

const renderCell = (cell: SqlValue) => {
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
  const dbRef = useRef<Database | null>(null);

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
  }, [dbRef, startQuery]);

  const handleExport = (format: "csv" | "json") => {
    if (!result) {
      return;
    }
    downloadBundle(exportSqlResult(result), format);
  };

  let visibleRows: SqlValue[][] = [];
  if (result) {
    visibleRows = showAll ? result.rows : result.rows.slice(0, 50);
  }

  return (
    <div className="workbench-stack">
      <h1>Query the data with SQLite</h1>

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

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => execute(sql)} disabled={status !== "ready"}>
          Run query
        </Button>
        <p className="text-muted-foreground mr-auto ml-1 text-sm">
          {status === "loading" && "Loading data"}
          {result &&
            `${result.rows.length} ${result.rows.length === 1 ? "row" : "rows"}`}
        </p>
        {result && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => handleExport("csv")}>
              Download CSV
            </Button>
            <Button variant="outline" onClick={() => handleExport("json")}>
              Download JSON
            </Button>
          </div>
        )}
      </div>
      {error && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {result && (
        <section className="flex flex-col gap-3" aria-label="Query results">
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  {result.columns.map((col, index) => (
                    <th key={index} className="font-mono text-xs">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={`${rIdx}-${cIdx}`} className="tabular-nums">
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
