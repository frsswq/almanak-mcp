import assert from "node:assert/strict";
import { test } from "node:test";

import { exportSqlResult } from "../export.mjs";
import { publicTables } from "../model.mjs";
import { loadDatabase, presets, runQueryOnDb } from "./src/sql.ts";

test("SQLite loads every public row and exports the query that produced each result", async (t) => {
  const db = await loadDatabase();
  t.after(() => db.close());
  for (const [name, rows] of Object.entries(publicTables())) {
    const result = runQueryOnDb(db, `SELECT count(*) FROM ${name}`);
    assert.deepEqual(result.rows, [[rows.length]]);
  }
  for (const { sql } of presets) {
    const result = runQueryOnDb(db, sql);
    assert.ok(result.rows.length);
    runQueryOnDb(db, "SELECT 0");
    const saved = JSON.parse(exportSqlResult(result).json);
    assert.equal(saved.sql, sql);
    assert.deepEqual(saved.columns, result.columns);
    assert.deepEqual(
      saved.records.map((row) => saved.columns.map((name) => row[name])),
      result.rows
    );
  }
});
