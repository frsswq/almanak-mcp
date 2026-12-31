import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.mjs";
import indicators from "./indicators.json" with { type: "json" };
import map from "./map.json" with { type: "json" };
import {
  answer,
  explore,
  foods,
  provinces,
  questions,
  statistics,
  years,
  yearsFor,
} from "./model.mjs";

const allowed = { REQUESTS: { limit: async () => ({ success: true }) } };
const send = (path, init, env = allowed) =>
  worker.fetch(new Request("https://example.org" + path, init), env);
const post = (body, headers = {}) =>
  send("/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
const rpc = async (method, params) =>
  (await post({ jsonrpc: "2.0", id: 1, method, params })).json();

test("Every selection agrees with its trend, rank and two official sources", () => {
  assert.equal(Object.keys(provinces).length, 34);
  for (const food of foods)
    for (const year of years)
      for (const province of Object.keys(provinces)) {
        const { selected, trend, ranking } = explore({ food, year, province });
        assert.deepEqual(
          selected,
          ranking.find((r) => r.code === province),
        );
        assert.equal(ranking.length, 34);
        assert.equal(trend.length, 8);
        assert.ok(ranking.every((r, i) => !i || r.kg <= ranking[i - 1].kg));
        assert.equal(selected.kg, selected.monthly_wage_idr / selected.mean_price_idr_per_kg);
        for (const src of Object.values(selected.sources)) {
          assert.match(src.sha256, /^[a-f0-9]{64}$/);
          assert.match(src.url, /^https:\/\/(www\.bi|satudata\.kemnaker)\.go\.id\//);
        }
      }
});

test("Round once at the precision of each output", async () => {
  const args = { province: "1200", food: "chicken", year: 2020 };
  const { selected } = explore(args);
  assert.equal(selected.kg.toFixed(1), "78.9");
  const api = await (await send("/api/explore?" + new URLSearchParams(args))).json();
  assert.equal(api.selected.kg, 78.95);
});

test("MCP and the browser give the same Jakarta result", async () => {
  const args = { province: "Jakarta", food: "rice", year: 2025 };
  const web = await (await send("/api/explore?" + new URLSearchParams(args))).json();
  assert.equal(web.selected.kg, 337.18);
  const init = await rpc("initialize", { protocolVersion: "2025-06-18" });
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.equal((await post({ jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  const tools = (await rpc("tools/list")).result.tools;
  assert.deepEqual(
    tools.map((t) => t.name),
    [
      "list_provinces",
      "purchasing_power",
      "rank_provinces",
      "province_statistic",
      "rank_by_statistic",
    ],
  );
  const result = await rpc("tools/call", { name: "purchasing_power", arguments: args });
  assert.deepEqual(result.result.structuredContent.selected, web.selected);
  assert.deepEqual(JSON.parse(result.result.content[0].text).selected, web.selected);
  const rank = await rpc("tools/call", {
    name: "rank_provinces",
    arguments: { food: "rice", year: 2025 },
  });
  assert.equal(rank.result.structuredContent.results.length, 10);
  assert.equal(rank.result.structuredContent.results[0].code, "3100");
});

test("Every question gives consistent ranks, trends and official sources", () => {
  assert.deepEqual(Object.keys(map.provinces).sort(), Object.keys(provinces).sort());
  for (const question of questions)
    for (const year of yearsFor(question)) {
      const { ranking } = answer({ question, province: "3100", year });
      for (const province of Object.keys(provinces)) {
        const { selected, trend } = answer({ question, province, year });
        assert.equal(selected.value, trend.find((t) => t.year === year).value);
        assert.equal(trend.length, yearsFor(question).length);
        if (selected.value === null) {
          assert.ok(selected.note && !ranking.some((p) => p.code === province));
          continue;
        }
        assert.equal(selected.rank, 1 + ranking.filter((p) => p.value > selected.value).length);
        if (question === "food")
          assert.equal(selected.value, explore({ food: "rice", year, province }).selected.kg);
        for (const src of selected.sources) {
          assert.match(src.sha256, /^[a-f0-9]{64}$/);
          assert.match(
            src.url,
            /^https:\/\/(www\.bi\.go\.id|satudata\.kemnaker\.go\.id|data\.bkpm\.go\.id|opsroom\.sipongidata\.my\.id)\//,
          );
        }
      }
    }
});

test("National totals match the source tables", () => {
  const total = (id, year) =>
    Object.values(indicators[id].series).reduce((sum, row) => sum + (row[year] ?? 0), 0);
  assert.deepEqual([2023, 2024, 2025].map((y) => total("layoffs", y)), [64855, 77965, 105638]);
  assert.equal((total("investment", 2025) / 1e9).toFixed(2), "56.30");
  assert.equal(Math.round(total("fires", 2019)), 1649258);
});

test("MCP answers the other questions and reports missing figures", async () => {
  const call = async (name, args) =>
    (await rpc("tools/call", { name, arguments: args })).result;
  const one = await call("province_statistic", {
    statistic: "investment",
    province: "Sulawesi Tengah",
    year: 2025,
  });
  assert.equal(one.structuredContent.selected.rank, 2);
  assert.equal(one.structuredContent.trend.length, yearsFor("investment").length);
  const missing = await call("province_statistic", {
    statistic: "layoffs",
    province: "Papua",
    year: 2024,
  });
  assert.equal(missing.structuredContent.selected.value, null);
  assert.ok(missing.structuredContent.selected.note);
  for (const statistic of Object.keys(statistics)) {
    const { results, coverage } = (await call("rank_by_statistic", { statistic, year: 2024 }))
      .structuredContent;
    assert.equal(results.length, coverage);
    assert.equal(results[0].rank, 1);
  }
  assert.equal((await call("rank_by_statistic", { statistic: "layoffs", year: 2020 })).isError, true);
  assert.equal((await call("rank_by_statistic", { statistic: "food", year: 2024 })).isError, true);
});

test("Reject unsupported tools, bad inputs, invalid origins, large requests and excess traffic", async () => {
  assert.equal((await rpc("tools/call", { name: "query" })).error.code, -32602);
  assert.equal(
    (await rpc("tools/call", { name: "list_provinces", arguments: { extra: 1 } })).result.isError,
    true,
  );
  assert.equal((await send("/api/explore?province=3100&food=rice&year=2001")).status, 400);
  assert.equal((await send("/mcp")).status, 405);
  assert.equal((await post({}, { origin: "https://example.com" })).status, 403);
  assert.equal((await post("x".repeat(16385))).status, 413);
  assert.equal(
    (await send("/mcp", {}, { REQUESTS: { limit: async () => ({ success: false }) } })).status,
    429,
  );
});
