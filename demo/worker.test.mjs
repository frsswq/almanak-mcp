import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.mjs";
import { foods, provinces, years, explore } from "./model.mjs";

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
    ["list_provinces", "purchasing_power", "rank_provinces"],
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
