import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import worker from "./worker.mjs";
import indicators from "./indicators.json" with { type: "json" };
import map from "./map.json" with { type: "json" };
import {
  answer,
  commonYears,
  compare,
  dossier,
  explore,
  foods,
  provinces,
  publicTables,
  questions,
  statistics,
  years,
  yearsFor,
} from "./model.mjs";
import { linearTicks, logTicks } from "./ticks.mjs";
import {
  exportComparison,
  exportDossier,
  exportQuestion,
  exportSqlResult,
} from "./export.mjs";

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
  const allowedHosts =
    /^https:\/\/(www\.bi\.go\.id|satudata\.kemnaker\.go\.id|data\.bkpm\.go\.id|opsroom\.sipongidata\.my\.id|opendata\.tapera\.go\.id|djpk\.kemenkeu\.go\.id)\//;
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
        assert.ok(selected.sources.length >= 1);
        for (const src of selected.sources) {
          assert.match(src.sha256, /^[a-f0-9]{64}$/);
          assert.match(src.url, allowedHosts);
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
  assert.equal(total("housing", 2025), 278868);
  assert.equal(total("transfers", 2025), 786949090000000);
});

test("MCP answers all five statistics and reports missing figures", async () => {
  const call = async (name, args) =>
    (await rpc("tools/call", { name, arguments: args })).result;
  const one = await call("province_statistic", {
    statistic: "investment",
    province: "Sulawesi Tengah",
    year: 2025,
  });
  assert.equal(one.structuredContent.selected.rank, 2);
  assert.equal(one.structuredContent.trend.length, yearsFor("investment").length);

  const housing = await call("province_statistic", {
    statistic: "housing",
    province: "Jakarta",
    year: 2025,
  });
  assert.equal(housing.structuredContent.selected.value, null);
  assert.ok(housing.structuredContent.selected.note);

  const transfers = await call("province_statistic", {
    statistic: "transfers",
    province: "9400",
    year: 2025,
  });
  assert.equal(transfers.structuredContent.selected.sources.length, 4);
  assert.equal(transfers.structuredContent.selected.value, 39846590000000);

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

test("Cross-domain compare, dossier, SQL tables, and exports match model.mjs", () => {
  assert.deepEqual(commonYears("investment", "layoffs"), [2023, 2024, 2025]);
  assert.deepEqual(commonYears("food", "transfers"), [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]);

  const cmp = compare({ x: "investment", y: "layoffs", year: 2025 });
  assert.equal(cmp.points.length, 34);
  assert.equal(cmp.complete, 34);
  const sulTeng = cmp.points.find((p) => p.code === "7200");
  assert.equal(
    sulTeng.x.value,
    answer({ question: "investment", province: "7200", year: 2025 }).selected.value,
  );

  const dos = dossier({ province: "3100", year: 2025, food: "rice" });
  assert.equal(dos.items.length, questions.length);
  for (const item of dos.items) {
    const direct = answer({ question: item.question, province: "3100", year: item.year, food: "rice" });
    assert.equal(item.selected.value, direct.selected.value);
    assert.equal(item.selected.rank, direct.selected.rank);
  }

  const tables = publicTables();
  assert.equal(tables.provinces.length, 34);
  assert.equal(tables.food_purchasing_power.length, 34 * 8 * 5);
  assert.ok(tables.sources.every((s) => /^[a-f0-9]{64}$/.test(s.source_sha256)));

  const qExp = exportQuestion({ question: "transfers", province: "9400", year: 2025 });
  const qJson = JSON.parse(qExp.json);
  assert.equal(qJson.records.length, 34);
  assert.equal(qJson.selected.value, 39846590000000);
  assert.match(qExp.csv, /source_sha256/);

  const cExp = exportComparison({ x: "investment", y: "housing", year: 2025 });
  assert.equal(JSON.parse(cExp.json).records.length, 34);
  assert.match(cExp.csv, /x_source_sha256/);

  const dExp = exportDossier({ province: "3100", compareProvince: "7200", year: 2025, food: "rice" });
  assert.equal(JSON.parse(dExp.json).records.length, questions.length * 2);

  const sExp = exportSqlResult({ sql: "SELECT 1 AS a", columns: ["a"], rows: [[1]] });
  assert.equal(sExp.csv, "a\n1\n");
});

test("Chart ticks stay inside the data range", () => {
  assert.deepEqual(linearTicks(9.6, 5), [0, 2, 4, 6, 8]);
  assert.deepEqual(logTicks(5e12, 8e13, 5), [5e12, 1e13, 2e13, 5e13]);
  assert.deepEqual(logTicks(140, 350, 7), [150, 200, 250, 300, 350]);
  assert.deepEqual(logTicks(1, 1e6, 4), [1, 100, 1e4, 1e6]);
  for (const question of questions)
    for (const year of yearsFor(question)) {
      const values = answer({ question, province: "3100", year })
        .ranking.map((p) => p.value)
        .filter((value) => value > 0);
      const [min, max] = [Math.min(...values) * 0.9, Math.max(...values) * 1.1];
      for (const count of [4, 5, 7]) {
        const ticks = logTicks(min, max, count);
        assert.ok(ticks.length >= 2 && ticks.length <= count, `${question} ${year}: ${ticks}`);
        assert.ok(ticks.every((tick) => tick >= min && tick <= max));
      }
    }
});

test("Worker rewrites OpenGraph tags per URL and renders dynamic SVG cards", async () => {
  const sampleHtml = `<!doctype html><html><head><title>Base</title><meta name="description" content="Base desc" /><meta property="og:title" content="Base" /><meta property="og:description" content="Base desc" /><meta property="og:url" content="https://almanak.farissaifuddin.com/" /></head><body></body></html>`;
  const envWithAssets = {
    ...allowed,
    ASSETS: {
      fetch: async (input, init) => {
        const request = new Request(input, init);
        if (new URL(request.url).pathname === "/index.html")
          return new Response(null, { status: 307, headers: { Location: "/" } });
        if (request.headers.has("If-None-Match")) return new Response(null, { status: 304 });
        return new Response(sampleHtml, { headers: { "Content-Type": "text/html", ETag: '"a"' } });
      },
    },
  };
  const page = await send("/?question=investment&province=7200&year=2025", {}, envWithAssets);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Sulawesi Tengah: \$7\.4B \(2025\) - Almanak/);
  assert.match(html, /Rank #2 of 34 provinces in 2025/);

  const again = await send("/", { headers: { "If-None-Match": '"a"' } }, envWithAssets);
  assert.equal(again.status, 200);
  assert.equal(again.headers.get("etag"), null);
  assert.equal(again.headers.get("cache-control"), "no-cache");
  assert.match(await again.text(), /Explore Indonesia by province/);

  const cmpPage = await send("/?view=compare&x=investment&y=transfers&year=2025", {}, envWithAssets);
  const cmpHtml = await cmpPage.text();
  assert.match(cmpHtml, /Foreign investment vs\. Fiscal transfers \(2025\) - Almanak/);

  const card = await send("/card.svg?question=food&province=3100&food=rice&year=2025");
  assert.equal(card.status, 200);
  assert.match(card.headers.get("content-type"), /^image\/svg\+xml/);
  const svg = await card.text();
  assert.match(svg, /DKI Jakarta/);
  assert.match(svg, /337\.2 kg/);
  assert.match(svg, /Source: Ministry of Manpower and Bank Indonesia/);
  assert.doesNotMatch(svg, /sha256/);

  const cmpCard = await send("/card.svg?view=compare&x=investment&y=layoffs&province=7200&year=2025");
  assert.equal(cmpCard.status, 200);
  assert.match(await cmpCard.text(), /Sulawesi Tengah/);
});

test("A page from an old build reloads when its files are gone, at most three times", () => {
  const code = readFileSync(new URL("./web/public/recover.js", import.meta.url), "utf8");
  const saved = new Map();
  let reloads = 0;
  const load = (type, event, onLine = true) => {
    const listeners = {};
    runInNewContext(code, {
      addEventListener: (name, listener) => (listeners[name] = listener),
      location: { reload: () => reloads++ },
      navigator: { onLine },
      sessionStorage: {
        getItem: (key) => saved.get(key) ?? null,
        setItem: (key, value) => saved.set(key, value),
      },
      setTimeout: (callback) => callback(),
    });
    listeners[type](event);
    listeners[type](event);
  };
  const gone = { target: { src: "https://example.org/assets/index-old.js" } };
  load("error", { target: { src: "https://example.org/mark.svg" } });
  load("error", { target: {} });
  load("vite:preloadError", {}, false);
  assert.equal(reloads, 0);
  load("error", gone);
  assert.equal(reloads, 1);
  load("vite:preloadError", {});
  load("error", { target: { href: "https://example.org/assets/index-old.css" } });
  load("error", gone);
  assert.equal(reloads, 3);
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
