import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { parse } from "postcss";

import { exportSqlResult } from "../export.mjs";
import { publicTables } from "../model.mjs";
import { loadDatabase, presets, runQueryOnDb } from "./src/sql.ts";

const source = (file) =>
  readFileSync(new URL(`src/${file}`, import.meta.url), "utf-8");
const css = parse(source("index.css"));

// Check the declarations at each desktop breakpoint, without a browser.
const desktop = (height, zoomed) => {
  const styles = {};
  css.walkRules((rule) => {
    if (rule.parent.type === "atrule") {
      const media = rule.parent.params;
      if (!media.startsWith("(width >=")) {
        return;
      }
      const minHeight = media.match(/height >= (?<height>\d+)rem/u);
      if (minHeight && height < Number(minHeight.groups.height)) {
        return;
      }
    }
    for (const selector of rule.selectors) {
      const target = zoomed
        ? selector.replace('.map[data-zoomed="true"] ~ ', "")
        : selector;
      styles[target] ??= {};
      rule.walkDecls(({ prop, value }) => {
        styles[target][prop] = value;
      });
    }
  });
  return styles;
};

test("The map can shrink on short screens and keeps the zoomed answer clear of the legend", () => {
  for (const height of [36, 37, 38, 48, 60]) {
    for (const zoomed of [false, true]) {
      const styles = desktop(height, zoomed);
      if (height >= 37) {
        assert.equal(styles['.page[data-mode="map"]']?.height, "100dvh");
        assert.equal(styles[".map"]["min-height"], "0");
        assert.equal(styles[".stage"].flex, "1");
      }
      const answer = styles[".answer"];
      assert.equal(answer.background, undefined);
      assert.equal(styles[".legend"].bottom, "0");
      assert.equal(styles[".legend"].top, "auto");
      if (zoomed) {
        assert.equal(answer.position, "static");
        assert.equal(answer["flex-wrap"], "wrap");
        assert.ok(Number(answer["padding-right"].replace("rem", "")) > 0);
      } else {
        assert.equal(answer["pointer-events"], "none");
      }
    }
  }
});

test("Wide results and code samples scroll inside the workbench", () => {
  for (const selector of [
    ".data-table-wrap",
    ".copy-block pre",
    ".code-block",
  ]) {
    const style = desktop(37, false)[selector];
    assert.equal(style["overflow-x"] ?? style.overflow, "auto");
  }
});

test("Picker menus have a fixed anchor for every selected item", () => {
  const menus = [...source("picker.tsx").matchAll(/<SelectContent\b[^>]*>/gu)];
  assert.ok(menus.length);
  for (const [props] of menus) {
    assert.match(props, /align="start"/u);
    assert.match(props, /alignItemWithTrigger=\{false\}/u);
  }
});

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
