import {
  answer,
  explore,
  foods,
  groups,
  years,
  provinces,
  method,
  questions,
  statistics,
  yearsFor,
  InputError,
} from "./model.mjs";
import { describePage, renderCardSvg, rewriteHtml } from "./meta.mjs";

const protocolVersions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const selection = {
  food: { type: "string", enum: foods },
  year: { type: "integer", enum: years },
};
const statisticIds = Object.keys(statistics);
const statisticSummary = Object.entries(statistics)
  .map(([id, s]) => {
    const yrs = yearsFor(id);
    const span = yrs.length === 1 ? `${yrs[0]}` : `${yrs[0]}-${yrs.at(-1)}`;
    return `${id} (${s.unit}, ${span})`;
  })
  .join("; ");
const statistic = {
  type: "string",
  enum: statisticIds,
  description: "Registered statistic ID (see server instructions or list_provinces for units and years).",
};
const allYears = questions.flatMap(yearsFor);
const anyYear = {
  type: "integer",
  minimum: Math.min(...allYears),
  maximum: Math.max(...allYears),
};

function tool(name, description, properties) {
  return {
    name,
    description,
    inputSchema: {
      type: "object",
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  };
}
const tools = [
  tool(
    "list_provinces",
    `List the 34 Indonesian provinces, foods, ${statisticIds.length} provincial statistics, groups, and years covered by this sample.`,
    {},
  ),
  tool(
    "purchasing_power",
    "Get a province's monthly minimum wage, food price, kg and trend. Cite the selected Kemnaker and Bank Indonesia sources.",
    {
      province: {
        type: "string",
        description: "Province name (Indonesian or English) or four-digit BPS code",
      },
      ...selection,
    },
  ),
  tool(
    "rank_provinces",
    "Rank the ten provinces where one monthly minimum wage buys the most of a food. Includes official sources.",
    selection,
  ),
  tool(
    "province_statistic",
    `Get any of the ${statisticIds.length} registered provincial statistics for one province, with its rank, yearly trend, and official sources. A null value means that the source has no figure.`,
    {
      statistic,
      province: {
        type: "string",
        description: "Province name (Indonesian or English) or four-digit BPS code",
      },
      year: anyYear,
    },
  ),
  tool(
    "rank_by_statistic",
    `Rank all provinces by any of the ${statisticIds.length} registered provincial statistics in one year. Cite the official source.`,
    { statistic, year: anyYear },
  ),
];

// Rank the original values before rounding for the public API and MCP.
function report(args) {
  const { selected, trend, ranking } = explore(args);
  const format = (point) => ({
    ...point,
    kg: Number(point.kg.toFixed(2)),
    mean_price_idr_per_kg: Number(point.mean_price_idr_per_kg.toFixed(2)),
  });
  return { selected: format(selected), trend: trend.map(format), ranking: ranking.map(format) };
}

function run(spec, args) {
  if (!object(args)) throw new InputError("Tool arguments must be a JSON object.");
  const allowed = Object.keys(spec.inputSchema.properties);
  const extra = Object.keys(args).filter((key) => !Object.hasOwn(spec.inputSchema.properties, key));
  if (extra.length) {
    throw new InputError(
      `Unexpected argument(s): ${extra.join(", ")}. Allowed: ${allowed.join(", ") || "none"}.`,
    );
  }
  const missing = spec.inputSchema.required.filter((key) => !Object.hasOwn(args, key));
  if (missing.length) {
    throw new InputError(`Missing required argument(s): ${missing.join(", ")}.`);
  }
  if (spec.name === "list_provinces")
    return {
      provinces,
      foods,
      years,
      method,
      groups,
      statistics: Object.fromEntries(
        Object.entries(statistics).map(([id, s]) => [id, { ...s, years: yearsFor(id) }]),
      ),
    };
  if (Object.hasOwn(args, "statistic")) return describe(spec.name, args);
  const { selected, trend, ranking } = report({ province: "3100", ...args });
  if (spec.name === "rank_provinces")
    return { method, coverage: ranking.length, results: ranking.slice(0, 10) };
  return { method, selected, trend };
}

function describe(name, { statistic: id, province = "3100", year }) {
  if (!statisticIds.includes(id))
    throw new InputError(`Choose a statistic from: ${statisticIds.join(", ")}.`);
  const { title, unit, method } = statistics[id];
  const { selected, trend, ranking } = answer({ question: id, province, year });
  const about = { title, unit, method, coverage: ranking.length };
  if (name === "province_statistic") {
    const { lower: _, ...point } = selected;
    return {
      ...about,
      selected: point,
      trend: trend.map(({ year, value, note }) => ({ year, value, note })),
    };
  }
  const sourceKey = (r) => r.sources.map((s) => s.sha256).join(",");
  const perProvinceSources =
    ranking.length > 1 && ranking.some((r) => sourceKey(r) !== sourceKey(ranking[0]));
  return {
    ...about,
    year,
    source: ranking[0]?.sources[0] ?? null,
    ...(!perProvinceSources && { sources: ranking[0]?.sources ?? [] }),
    results: ranking.map(({ rank, code, province, value, note, sources }) => ({
      rank,
      code,
      province,
      value,
      note,
      ...(perProvinceSources && { sources }),
    })),
  };
}

const object = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const json = (body, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
const error = (id, code, message, status = 200) =>
  json({ jsonrpc: "2.0", id, error: { code, message } }, status);
const rejectMethod = (allow) => new Response(null, { status: 405, headers: { Allow: allow } });

async function rpc(request) {
  if (request.method !== "POST") return rejectMethod("POST");
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  )
    return new Response(null, { status: 415 });
  const version = request.headers.get("MCP-Protocol-Version");
  if (version && !protocolVersions.includes(version))
    return error(null, -32600, "Unsupported protocol version", 400);
  if (Number(request.headers.get("content-length")) > 16384)
    return new Response(null, { status: 413 });
  let msg;
  try {
    const reader = request.body.getReader();
    let text = "",
      size = 0;
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16384) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      text += decoder.decode(value, { stream: true });
    }
    msg = JSON.parse(text + decoder.decode());
  } catch {
    return error(null, -32700, "Invalid JSON", 400);
  }
  if (!object(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string")
    return error(null, -32600, "Invalid request", 400);
  const { method, id, params = {} } = msg;
  if (!object(params)) return error(null, -32602, "Invalid params", 400);
  if (id === undefined && method.startsWith("notifications/"))
    return new Response(null, { status: 202 });
  if (typeof id !== "string" && !Number.isSafeInteger(id))
    return error(null, -32600, "Invalid id", 400);
  const ok = (result) => json({ jsonrpc: "2.0", id, result });
  switch (method) {
    case "initialize":
      return ok({
        protocolVersion: protocolVersions.includes(params.protocolVersion)
          ? params.protocolVersion
          : protocolVersions[0],
        capabilities: { tools: {} },
        serverInfo: { name: "almanak-explorer", version: "2.0.0" },
        instructions: `This sample covers 34 Indonesian provinces across ${questions.length} research questions (${statisticIds.length} provincial statistics plus food purchasing power for rice, eggs, chicken, beef, sugar in ${years[0]}-${years.at(-1)}). Province arguments accept Indonesian or English names or 4-digit BPS codes. Statistics: ${statisticSummary}. Call list_provinces for full province codes and methods. Distinguish purchasing power from actual spending. Cite the official sources.`,
      });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools });
    case "tools/call": {
      const spec = tools.find((t) => t.name === params.name);
      if (!spec) return error(id, -32602, "Unknown tool");
      try {
        const result = run(spec, params.arguments === undefined ? {} : params.arguments);
        return ok({
          content: [{ type: "text", text: JSON.stringify(result) }],
          structuredContent: result,
        });
      } catch (e) {
        if (!(e instanceof InputError)) throw e;
        return ok({ isError: true, content: [{ type: "text", text: e.message }] });
      }
    }
    default:
      return error(id, -32601, "Unknown method");
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/card.svg") {
      if (request.method !== "GET" && request.method !== "HEAD") return rejectMethod("GET, HEAD");
      const svg = renderCardSvg(url);
      return new Response(request.method === "HEAD" ? null : svg, {
        status: 200,
        headers: {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Cache-Control": "public, max-age=300",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    if (url.pathname === "/" && env?.ASSETS) {
      if (request.method !== "GET" && request.method !== "HEAD") return rejectMethod("GET, HEAD");
      // Cloudflare redirects /index.html to /. Leave out the request headers, because
      // a 304 reply has no page to rewrite.
      const asset = await env.ASSETS.fetch(new URL("/", url));
      const html = rewriteHtml(await asset.text(), describePage(url));
      const headers = new Headers(asset.headers);
      headers.delete("ETag");
      headers.delete("Content-Length");
      headers.set("Content-Type", "text/html; charset=utf-8");
      // An old page asks for files that a new deploy removed, so always get the current page.
      headers.set("Cache-Control", "no-cache");
      return new Response(request.method === "HEAD" ? null : html, {
        status: asset.status,
        headers,
      });
    }
    if (!["/mcp", "/api/explore"].includes(url.pathname))
      return new Response("Not found", { status: 404 });
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) return new Response(null, { status: 403 });
    const { success } = await env.REQUESTS.limit({
      key: request.headers.get("CF-Connecting-IP") || "unknown",
    });
    if (!success)
      return new Response("Try again in a minute.", {
        status: 429,
        headers: { "Retry-After": "60" },
      });
    if (url.pathname === "/mcp") return rpc(request);
    if (request.method !== "GET") return rejectMethod("GET");
    const q = url.searchParams;
    try {
      const { selected, trend, ranking } = report({
        province: q.get("province"),
        food: q.get("food"),
        year: Number(q.get("year")),
      });
      return json({
        selected,
        trend: trend.map(({ year, kg }) => ({ year, kg })),
        ranking: ranking.map(({ code, province, kg }) => ({ code, province, kg })),
      });
    } catch (e) {
      if (e instanceof InputError) return json({ error: e.message }, 400);
      throw e;
    }
  },
};
