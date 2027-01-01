import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { runInNewContext } from "node:vm";
import worker from "./worker.mjs";
import indicators from "./indicators.json" with { type: "json" };
import detailedMap from "./map-detail.json" with { type: "json" };
import map from "./map.json" with { type: "json" };
import registry from "./registry.json" with { type: "json" };
import {
  answer,
  commonYears,
  compare,
  dossier,
  explore,
  foods,
  groups,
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
import { describePage, parseShareState, renderCardSvg, rewriteHtml } from "./meta.mjs";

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
  assert.deepEqual(Object.keys(detailedMap.paths).sort(), Object.keys(provinces).sort());
  const registryHosts = new Set(["www.bi.go.id", "satudata.kemnaker.go.id"]);
  for (const q of registry.questions) {
    if (!q.build) continue;
    for (const h of q.build.hosts ?? []) registryHosts.add(h);
    for (const h of q.build.numerator?.hosts ?? []) registryHosts.add(h);
    for (const h of q.build.denominator?.hosts ?? []) registryHosts.add(h);
  }
  assert.ok(registryHosts.size >= 14, `Expected >=14 official hosts, got ${registryHosts.size}`);
  assert.equal(questions.length, registry.questions.length);
  assert.ok(questions.length >= 20 && questions.length <= 30);
  const bytes =
    statSync(new URL("./snapshot.json", import.meta.url)).size +
    statSync(new URL("./indicators.json", import.meta.url)).size;
  assert.ok(bytes < 500_000, `Public JSON exceeds 500 KB: ${bytes}`);
  const sqlViews = new Set(registry.questions.map((q) => q.sqlView));
  assert.equal(sqlViews.size, registry.questions.length);
  const groupIds = new Set(groups.map((g) => g.id));
  for (const q of registry.questions) assert.ok(groupIds.has(q.group));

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
          const parsed = new URL(src.url);
          assert.equal(parsed.protocol, "https:");
          assert.ok(registryHosts.has(parsed.hostname), `Unexpected host ${parsed.hostname}`);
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

test("Investment totals use all four quarterly files and round only once", async () => {
  const { groupSourcesByPublisher } = await import("./web/src/questions.ts");
  const archives = new Set();
  for (const year of yearsFor("investment")) {
    const { all } = answer({ question: "investment", province: "5100", year });
    const jobs = answer({ question: "investment_per_job", province: "5100", year });
    const hashes = new Set(all[0].sources.map((s) => s.sha256));
    assert.equal(hashes.size, 4);
    for (const sha of hashes) {
      assert.ok(!archives.has(sha));
      archives.add(sha);
    }
    for (const point of [...all, ...jobs.all]) {
      assert.equal(point.note, undefined);
      assert.notEqual(point.value, null);
      assert.deepEqual(new Set(point.sources.map((s) => s.sha256)), hashes);
    }
    const grouped = groupSourcesByPublisher([...all[0].sources, ...all[1].sources]);
    assert.equal(grouped.length, 1);
    assert.equal(grouped[0][1].length, 4);
  }
  // Recomputed from the 2025 quarterly CSVs before rounding to whole dollars.
  assert.equal(indicators.investment.series["5100"][2025], 1_600_282_321);
  assert.equal(indicators.investment.series["6500"][2025], 991_856_262);
});

test("Source formats match the files and empty TKDN results cite the year", () => {
  const formats = new Map([
    ["Ministry of Industry", "CSV"],
    ["Ministry of Health (SIRS)", "JSON"],
    ["Ministry of Environment (Sampah Nasional)", "HTML"],
  ]);
  for (const { source, format } of Object.values(statistics)) {
    if (formats.has(source)) assert.equal(format, formats.get(source));
  }
  for (const { label, format } of publicTables().sources) {
    if (formats.has(label)) assert.equal(format, formats.get(label));
  }
  let missing = 0;
  for (const year of yearsFor("tkdn_certificates")) {
    const { all, ranking } = answer({ question: "tkdn_certificates", province: "1500", year });
    const files = new Set(ranking.flatMap((row) => row.sources.map((s) => s.sha256)));
    assert.ok(files.size > 0);
    for (const row of all.filter((point) => point.value === null)) {
      missing++;
      assert.deepEqual(new Set(row.sources.map((s) => s.sha256)), files);
    }
  }
  assert.equal(missing, 10);
});

test("MCP answers all registered statistics and reports missing figures", async () => {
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

  const tpc = await call("province_statistic", {
    statistic: "transfers_per_capita",
    province: "9400",
    year: 2025,
  });
  assert.equal(tpc.structuredContent.selected.sources.length, 5);
  assert.ok(tpc.structuredContent.selected.value > 8_000_000);

  const missing = await call("province_statistic", {
    statistic: "layoffs",
    province: "Papua",
    year: 2024,
  });
  assert.equal(missing.structuredContent.selected.value, null);
  assert.ok(missing.structuredContent.selected.note);
  for (const statistic of Object.keys(statistics)) {
    const latestYear = yearsFor(statistic).at(-1);
    const { results, coverage } = (
      await call("rank_by_statistic", { statistic, year: latestYear })
    ).structuredContent;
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

  const noOverlapCard = await send("/card.svg?view=compare&x=hospitals_per_100k&y=investment");
  assert.equal(noOverlapCard.status, 200);
  assert.match(await noOverlapCard.text(), /No shared year/);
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

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  return rows;
}

test("Property: linearTicks and logTicks stay finite, ordered, and within range", () => {
  const rand = mulberry32(20261231);
  for (let i = 0; i < 1000; i++) {
    const min = 10 ** (-4 + rand() * 18);
    const max = min * (1.005 + rand() * 10 ** (rand() * 6));
    const count = 2 + Math.floor(rand() * 7);
    const lt = logTicks(min, max, count);
    assert.ok(lt.length >= 2 && lt.length <= count, `logTicks(${min}, ${max}, ${count}) -> ${lt}`);
    for (let j = 0; j < lt.length; j++) {
      assert.ok(Number.isFinite(lt[j]) && lt[j] >= min && lt[j] <= max);
      if (j > 0) assert.ok(lt[j] > lt[j - 1]);
    }
    const lin = linearTicks(max, count);
    assert.ok(lin.length >= 1 && lin.length <= count + 1, `linearTicks(${max}, ${count}) -> ${lin}`);
    assert.equal(lin[0], 0);
    for (let j = 0; j < lin.length; j++) {
      assert.ok(Number.isFinite(lin[j]) && lin[j] >= 0 && lin[j] <= max * (1 + 1e-11));
      if (j > 0) assert.ok(lin[j] > lin[j - 1]);
    }
  }
  assert.deepEqual(linearTicks(0, 5), []);
  assert.deepEqual(linearTicks(-5, 5), []);
  assert.deepEqual(logTicks(0, 10, 4), []);
  assert.deepEqual(logTicks(10, 10, 4), []);
  assert.deepEqual(logTicks(10, 5, 4), []);
});

test("Property: rewriteHtml and renderCardSvg stay safe across hostile URLs", () => {
  const sampleHtml = `<!doctype html><html><head><title>Base</title><meta name="description" content="Base" /><meta property="og:title" content="Base" /><meta property="og:description" content="Base" /><meta property="og:url" content="https://example.org/" /></head><body><main>ok</main></body></html>`;
  const rand = mulberry32(4242);
  const tokens = [
    "$&",
    "$$",
    "$`",
    "$'",
    "$1",
    "<script>",
    '" onload="alert(1)',
    "Jakarta",
    "3100",
    "7200",
    "__proto__",
    "food",
    "investment",
    "compare",
    "sql",
    "mcp",
    "2025",
    "9999",
    "rice",
    "beef",
    "unknown",
  ];
  const keys = ["view", "question", "province", "food", "year", "x", "y", "xFood", "yFood", "extra"];
  for (let i = 0; i < 150; i++) {
    const params = [];
    const n = 1 + Math.floor(rand() * 5);
    for (let j = 0; j < n; j++) {
      params.push(`${keys[Math.floor(rand() * keys.length)]}=${tokens[Math.floor(rand() * tokens.length)]}`);
    }
    const url = `https://example.org/?${params.join("&")}`;
    const meta = describePage(url);
    const html = rewriteHtml(sampleHtml, meta);
    assert.equal(html.match(/<title>/g)?.length, 1);
    assert.equal(html.match(/<meta /g)?.length, 4);
    assert.equal(html.match(/<body>/g)?.length, 1);
    assert.ok(!html.includes("<script>"));
    const ogUrl = html.match(/<meta property="og:url" content="([^"]*)" \/>/);
    assert.ok(ogUrl, `Missing og:url for ${url}`);
    assert.equal(
      ogUrl[1]
        .replaceAll("&quot;", '"')
        .replaceAll("&gt;", ">")
        .replaceAll("&lt;", "<")
        .replaceAll("&amp;", "&"),
      meta.canonicalUrl,
    );
    const svg = renderCardSvg(url);
    assert.ok(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
    assert.ok(svg.endsWith("</svg>"));
    assert.ok(!svg.includes("<script>"));
  }
});

test("Property: Worker home route never loops to /index.html or breaks on conditional headers", async () => {
  const sampleHtml = `<!doctype html><html><head><title>Base</title><meta name="description" content="Base" /><meta property="og:title" content="Base" /><meta property="og:description" content="Base" /><meta property="og:url" content="https://example.org/" /></head><body></body></html>`;
  const rand = mulberry32(777);
  const queries = ["", "?view=about", "?question=food&province=3100&year=2025", "?view=compare&x=fires&y=transfers", "?foo=$&", "?view=sql"];
  const env = {
    ...allowed,
    ASSETS: {
      fetch: async (input, init) => {
        const req = new Request(input, init);
        assert.equal(new URL(req.url).pathname, "/");
        assert.equal(req.headers.has("If-None-Match"), false);
        assert.equal(req.headers.has("If-Modified-Since"), false);
        return new Response(sampleHtml, {
          status: 200,
          headers: { "Content-Type": "text/html", ETag: '"v1"', "Content-Length": "999" },
        });
      },
    },
  };
  for (let i = 0; i < 60; i++) {
    const method = rand() < 0.5 ? "GET" : "HEAD";
    const query = queries[Math.floor(rand() * queries.length)];
    const res = await send(
      `/${query}`,
      { method, headers: { "If-None-Match": '"v1"', "If-Modified-Since": "Wed, 21 Oct 2015 07:28:00 GMT" } },
      env,
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-cache");
    assert.equal(res.headers.get("etag"), null);
    assert.equal(res.headers.get("content-length"), null);
    const body = await res.text();
    if (method === "HEAD") assert.equal(body, "");
    else assert.match(body, /<title>.*Almanak<\/title>/);
  }
  const postRes = await send("/", { method: "POST" }, env);
  assert.equal(postRes.status, 405);
  assert.equal(postRes.headers.get("allow"), "GET, HEAD");
});

test("Property: recover.js caps reloads at 3 per 60s and survives storage faults", () => {
  const code = readFileSync(new URL("./web/public/recover.js", import.meta.url), "utf8");
  const rand = mulberry32(9001);
  for (let trial = 0; trial < 40; trial++) {
    const saved = new Map();
    const reloadTimes = [];
    let now = 1_700_000_000_000;
    for (let step = 0; step < 15; step++) {
      now += Math.floor(rand() * 25_000);
      const onLine = rand() > 0.25;
      const listeners = {};
      runInNewContext(code, {
        Date: { now: () => now },
        addEventListener: (name, listener) => (listeners[name] = listener),
        location: { reload: () => reloadTimes.push(now) },
        navigator: { onLine },
        sessionStorage: {
          getItem: (key) => saved.get(key) ?? null,
          setItem: (key, value) => saved.set(key, value),
        },
        setTimeout: (cb) => cb(),
      });
      const kind = Math.floor(rand() * 4);
      const before = reloadTimes.length;
      if (kind === 0) listeners.error({ target: { src: "https://example.org/assets/a.js" } });
      else if (kind === 1) listeners["vite:preloadError"]({});
      else if (kind === 2) listeners.error({ target: { src: "https://example.org/mark.svg" } });
      else listeners.error({ target: {} });
      if (!onLine || kind >= 2) assert.equal(reloadTimes.length, before);
      const inWindow = reloadTimes.filter((t) => now - t < 60_000).length;
      assert.ok(inWindow <= 3, `Exceeded 3 reloads in 60s window: ${reloadTimes}`);
    }
  }
  for (const broken of ["{bad", "null", "123", '["x", null]']) {
    let reloads = 0;
    const saved = new Map([["almanak-reloads", broken]]);
    const listeners = {};
    runInNewContext(code, {
      addEventListener: (n, fn) => (listeners[n] = fn),
      location: { reload: () => reloads++ },
      navigator: { onLine: true },
      sessionStorage: {
        getItem: (k) => saved.get(k) ?? null,
        setItem: (k, v) => saved.set(k, v),
      },
      setTimeout: (fn) => fn(),
    });
    listeners["vite:preloadError"]({});
    assert.equal(reloads, 1);
  }
  let blockedReloads = 0;
  const blockedListeners = {};
  runInNewContext(code, {
    addEventListener: (n, fn) => (blockedListeners[n] = fn),
    location: { reload: () => blockedReloads++ },
    navigator: { onLine: true },
    sessionStorage: {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("SecurityError");
      },
    },
    setTimeout: (fn) => fn(),
  });
  blockedListeners["vite:preloadError"]({});
  assert.equal(blockedReloads, 0);
});

test("Property: SQL CSV export preserves duplicate columns and special chars; dossier deduplicates aliases", () => {
  const rand = mulberry32(5555);
  const big = exportSqlResult({ sql: "x", columns: ["n"], rows: [[9007199254740993n]] });
  assert.equal(JSON.parse(big.json).records[0].n, "9007199254740993");
  assert.equal(big.csv, "n\n9007199254740993\n");
  const cells = [null, "", "plain", "a,b", 'say "hi"', "line1\nline2", "123", 0, -42.5, "a\rb"];
  for (let i = 0; i < 80; i++) {
    const ncols = 2 + Math.floor(rand() * 4);
    const columns = Array.from({ length: ncols }, () => (rand() < 0.5 ? "dup" : `dup_${Math.floor(rand() * 3)}`));
    const nrows = Math.floor(rand() * 6);
    const rows = Array.from({ length: nrows }, () =>
      Array.from({ length: ncols }, () => cells[Math.floor(rand() * cells.length)]),
    );
    const sql = `SELECT ${i} AS "query, number"`;
    const exp = exportSqlResult({ sql, columns, rows });
    assert.equal(JSON.parse(exp.json).sql, sql);
    const parsed = parseCsv(exp.csv);
    assert.deepEqual(parsed[0], columns);
    assert.equal(parsed.length, nrows + 1);
    for (let r = 0; r < nrows; r++) {
      assert.deepEqual(
        parsed[r + 1],
        rows[r].map((v) => (v === null || v === undefined ? "" : String(v))),
      );
    }
    const { columns: names, records } = JSON.parse(exp.json);
    assert.equal(new Set(names).size, ncols);
    assert.deepEqual(
      records.map((record) => names.map((name) => record[name])),
      rows,
    );
  }
  for (const [code, name] of Object.entries(provinces)) {
    const same = exportDossier({ province: name, compareProvince: code, year: 2025 });
    assert.equal(JSON.parse(same.json).records.length, questions.length);
  }
  assert.equal(
    JSON.parse(exportDossier({ province: "Jakarta", compareProvince: "3100", year: 2025 }).json)
      .records.length,
    questions.length,
  );
  assert.equal(
    JSON.parse(exportDossier({ province: "Jakarta", compareProvince: "7200", year: 2025 }).json)
      .records.length,
    questions.length * 2,
  );
});

test("Property: answer() ranking and lower counts match O(N^2) oracle across all slices", () => {
  for (const question of questions) {
    for (const year of yearsFor(question)) {
      const foodList = question === "food" ? foods : ["rice"];
      for (const food of foodList) {
        const { all, ranking } = answer({ question, province: "3100", year, food });
        const known = all.filter((p) => p.value !== null);
        assert.equal(ranking.length, known.length);
        for (const p of all) {
          if (p.value === null) {
            assert.equal(p.rank, null);
            assert.equal(p.lower, null);
          } else {
            assert.equal(p.rank, 1 + known.filter((o) => o.value > p.value).length);
            assert.equal(p.lower, known.filter((o) => o.value < p.value).length);
          }
        }
      }
    }
  }
});

test("Property: rank_by_statistic cites every source behind its results", async () => {
  for (const statistic of Object.keys(statistics))
    for (const year of yearsFor(statistic)) {
      const { result } = await rpc("tools/call", {
        name: "rank_by_statistic",
        arguments: { statistic, year },
      });
      const { sources = [], results } = result.structuredContent;
      for (const item of answer({ question: statistic, province: "3100", year }).ranking) {
        const cited = results.find((r) => r.code === item.code).sources ?? sources;
        assert.deepEqual(cited, item.sources, `${statistic} ${year} ${item.code}`);
      }
    }
});

test("Property: shared links are stable, and the page, title and card agree on them", async () => {
  globalThis.location = { search: "", href: "https://example.org/" };
  const page = await import("./web/src/questions.ts");
  const open = (url) => {
    location.href = url;
    location.search = new URL(url).search;
    return page.initialFilters();
  };
  const rand = mulberry32(31337);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const values = {
    view: ["compare", "sql", "mcp", "about", "map", "bad"],
    question: [...questions, "bad", "__proto__"],
    province: ["3100", "7200", "Bali", "jakarta", "9999", ""],
    food: [...foods, "bad"],
    year: ["2026", "2025", "2014", "1999", "abc", "", "2020.5"],
    x: [...questions, "constructor"],
    y: [...questions, "bad"],
    xFood: foods,
    yFood: [...foods, "bad"],
    tool: [...page.tools, "bad"],
    client: [...page.clients, "bad"],
    compare: ["none", "3100", "7200", "bad"],
    scale: ["log", "linear"],
    sql: ["SELECT 1", "", "SELECT '&=+#\u00e9'"],
  };
  for (let i = 0; i < 5000; i++) {
    const params = new URLSearchParams();
    for (const [key, list] of Object.entries(values)) if (rand() < 0.5) params.set(key, pick(list));
    const url = `https://example.org/?${params}`;
    const filters = open(url);
    const link = page.shareUrl(filters);
    assert.equal(page.shareUrl(open(link)), link, url);
    const available = page.yearOptions(filters);
    assert.ok(available.length === 0 || available.includes(filters.year), url);
    if (filters.mode !== "map" && filters.mode !== "compare") continue;
    const { view, year, ...state } = parseShareState(new URL(url).searchParams);
    assert.equal(view, filters.mode);
    assert.ok(year === null || year === filters.year, url);
    for (const key of Object.keys(state)) assert.equal(state[key], filters[key], `${key} ${url}`);
  }
});

test("The real page has each tag that the Worker rewrites", () => {
  const html = readFileSync(new URL("./web/index.html", import.meta.url), "utf8");
  const meta = { title: "T1", description: "D1", canonicalUrl: "https://example.org/u1" };
  const page = rewriteHtml(html, meta);
  assert.deepEqual(["T1", "D1", "u1"].map((text) => page.split(text).length - 1), [2, 2, 1]);
});

test("Property: indicator_sources has every source of each indicator row", () => {
  const tables = publicTables();
  const known = new Set(tables.sources.map((s) => s.source_sha256));
  const bySlot = Map.groupBy(
    tables.indicator_sources,
    (r) => `${r.indicator}:${r.year}:${r.province_code}`,
  );
  let several = 0;
  let total = 0;
  for (const row of tables.province_indicators) {
    const { indicator: question, year, province_code: province } = row;
    const { sources } = answer({ question, year, province }).selected;
    const linked = (bySlot.get(`${question}:${year}:${province}`) ?? []).map((r) => r.source_sha256);
    const refs = indicators[question].sources[year];
    const ids = Array.isArray(refs) ? refs : (refs[province] ?? []);
    const raw = ids.map((id) => indicators._sources[id]);
    assert.deepEqual(linked, raw.map(([sha]) => sha));
    for (const [i, [sha, url, label, format]] of raw.entries()) {
      const same = raw.filter((s) => s[2] === label);
      const suffix = same.length > 1 ? ` (${same.indexOf(raw[i]) + 1}/${same.length})` : "";
      assert.deepEqual(sources[i], { label: label + suffix, format, url, sha256: sha });
    }
    assert.deepEqual(linked, sources.map((s) => s.sha256));
    assert.equal(new Set(linked).size, linked.length);
    assert.ok(linked.every((sha) => known.has(sha)));
    assert.equal(row.source_sha256, linked[0] ?? null);
    several += linked.length > 1;
    total += linked.length;
  }
  assert.ok(several > 1000);
  assert.equal(tables.indicator_sources.length, total);
});

test("Statistic tools reject non-string IDs without coercing them", async () => {
  for (const name of ["rank_by_statistic", "province_statistic"]) {
    for (const id of Object.keys(statistics)) {
      for (const statistic of [[id], { toString: id }, null, 1]) {
        const args = { statistic, year: yearsFor(id)[0] };
        if (name === "province_statistic") args.province = "3100";
        const { result } = await rpc("tools/call", { name, arguments: args });
        assert.equal(result.isError, true);
        assert.throws(() => yearsFor(statistic), /Choose a question/);
      }
    }
  }
});

test("Tick bounds hold at rounding boundaries and with one label", () => {
  for (let power = -323; power <= 307; power++) {
    const min = 10 ** power;
    for (const count of [1, 2, 3, 4, 5, 7, 8, 10]) {
      for (const ratio of [1 + Number.EPSILON, 1 + 1e-9, 1.01, 1.2, 2, 10]) {
        const max = min * ratio;
        if (min === max) continue;
        const ticks = logTicks(min, max, count);
        assert.ok(ticks.length >= Math.min(2, count) && ticks.length <= count);
        assert.ok(ticks.every((x, i) => x >= min && x <= max && (!i || x > ticks[i - 1])));
        const linear = linearTicks(max, count);
        assert.equal(linear[0], 0);
        assert.ok(linear.length <= count + 1);
        assert.ok(linear.every((x, i) => x <= max && (!i || x > linear[i - 1])));
      }
      const max = min * (1 - Number.EPSILON);
      assert.ok(linearTicks(max, count).every((x) => x <= max));
    }
  }
  assert.deepEqual(logTicks(1, Infinity, 3), []);
  assert.deepEqual(linearTicks(1, Infinity), []);
});

test("MCP accepts English province aliases, keeps tool schemas compact, and names bad arguments", async () => {
  for (const [alias, code] of [
    ["West Java", "3200"],
    ["Yogyakarta", "3400"],
    ["East Java", "3500"],
    ["Riau Islands", "2100"],
    ["North Sumatra", "1200"],
  ]) {
    const { result } = await rpc("tools/call", {
      name: "province_statistic",
      arguments: { statistic: "layoffs", province: alias, year: 2025 },
    });
    assert.equal(result.isError, undefined, alias);
    assert.equal(result.structuredContent.selected.code, code, alias);
  }
  const init = await rpc("initialize", { protocolVersion: "2025-11-25" });
  for (const id of Object.keys(statistics)) assert.match(init.result.instructions, new RegExp(id));
  const toolsPayload = JSON.stringify((await rpc("tools/list")).result.tools);
  assert.ok(toolsPayload.length < 4500, `tools/list bloated: ${toolsPayload.length} bytes`);
  const missing = await rpc("tools/call", {
    name: "province_statistic",
    arguments: { statistic: "layoffs", province: "3100" },
  });
  assert.equal(missing.result.isError, true);
  assert.match(missing.result.content[0].text, /Missing required argument\(s\): year/);
  const extra = await rpc("tools/call", {
    name: "list_provinces",
    arguments: { bogus: 1 },
  });
  assert.equal(extra.result.isError, true);
  assert.match(extra.result.content[0].text, /Unexpected argument\(s\): bogus/);
});

test("MCP emits structured usage logs without logging non-MCP routes or unexpected args", async () => {
  const entries = [];
  const originalLog = console.log;
  console.log = (entry) => entries.push(entry);
  try {
    await post(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          clientInfo: { name: "claude-code", version: "2.1.0" },
        },
      },
      { "user-agent": "claude-code/2.1.0" },
    );
    await post(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "province_statistic",
          arguments: { statistic: "investment", province: "Sulawesi Tengah", year: 2025 },
        },
      },
      { "user-agent": "claude-code/2.1.0" },
    );
    await post({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "list_provinces", arguments: { secret: "do-not-log" } },
    });
    await send("/mcp", { method: "POST" }, { REQUESTS: { limit: async () => ({ success: false }) } });
    await send("/api/explore?province=3100&food=rice&year=2025");
    await send("/card.svg?question=food&province=3100&food=rice&year=2025");
  } finally {
    console.log = originalLog;
  }

  assert.equal(entries.length, 4);
  assert.deepEqual(entries[0], {
    event: "mcp",
    country: null,
    ua: "claude-code/2.1.0",
    method: "initialize",
    protocolVersion: "2025-11-25",
    client: "claude-code",
    clientVersion: "2.1.0",
    status: 200,
  });
  assert.deepEqual(entries[1], {
    event: "mcp",
    country: null,
    ua: "claude-code/2.1.0",
    method: "tools/call",
    tool: "province_statistic",
    args: { statistic: "investment", province: "Sulawesi Tengah", year: 2025 },
    ok: true,
    status: 200,
  });
  assert.equal(entries[2].ok, false);
  assert.equal(entries[2].args, undefined);
  assert.match(entries[2].error, /Unexpected argument/);
  assert.equal(entries[3].status, 429);
});
