import {
  answer,
  commonYears,
  compare,
  foods,
  questionById,
  questions,
  region,
  statistics,
  yearsFor,
} from "./model.mjs";

export const oneDecimal = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 1,
  minimumFractionDigits: 1,
});
export const twoDecimals = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});
export const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

const foodLabel = (food) => `${food[0].toUpperCase()}${food.slice(1)} per monthly wage (kg)`;

export function formatDollars(value) {
  if (value >= 999_500_000) return `$${oneDecimal.format(value / 1e9)}B`;
  if (value > 0 && value < 500_000) return "<$1M";
  return `$${whole.format(value / 1e6)}M`;
}

export function formatRupiahTrillion(value) {
  if (value >= 999_500_000_000) return `Rp ${oneDecimal.format(value / 1e12)}T`;
  return `Rp ${whole.format(value / 1e9)}B`;
}

export function formatRupiahMillion(value) {
  if (value >= 999_500_000) return `Rp ${oneDecimal.format(value / 1e9)}B`;
  if (value >= 999_500) return `Rp ${oneDecimal.format(value / 1e6)}M`;
  return `Rp ${whole.format(value / 1e3)}K`;
}

export function formatTonnes(value) {
  if (value >= 999_500) return `${oneDecimal.format(value / 1e6)}M`;
  if (value >= 99_500) return `${whole.format(value / 1e3)}K`;
  return whole.format(value);
}

export function formatFigure(question, value) {
  const kind = questionById[question]?.valueFormat ?? "whole";
  switch (kind) {
    case "kg":
    case "one_decimal":
      return oneDecimal.format(value);
    case "two_decimals":
      return twoDecimals.format(value);
    case "percent":
      return `${oneDecimal.format(value)}%`;
    case "usd":
      return formatDollars(value);
    case "idr_trillion":
      return formatRupiahTrillion(value);
    case "idr_million":
      return formatRupiahMillion(value);
    case "tonnes":
      return formatTonnes(value);
    default:
      return whole.format(value);
  }
}

export function formatShort(question, value) {
  const kind = questionById[question]?.valueFormat ?? "whole";
  switch (kind) {
    case "usd":
      return `$${compact.format(value)}`;
    case "idr_trillion":
    case "idr_million":
      return `Rp ${compact.format(value)}`;
    case "percent":
      return `${oneDecimal.format(value)}%`;
    case "two_decimals":
      return twoDecimals.format(value);
    default:
      return compact.format(value);
  }
}

export function formatValue(question, value) {
  if (value === null || value === undefined) return "No data";
  const kind = questionById[question]?.valueFormat ?? "whole";
  switch (kind) {
    case "kg":
      return `${oneDecimal.format(value)} kg`;
    case "usd":
      return formatDollars(value);
    case "idr_trillion":
      return formatRupiahTrillion(value);
    case "idr_million":
      return formatRupiahMillion(value);
    case "hectares":
      return `${whole.format(value)} ha`;
    case "loans":
      return `${whole.format(value)} home loans`;
    case "workers":
      return `${whole.format(value)} workers`;
    case "percent":
      return `${oneDecimal.format(value)}%`;
    case "tonnes":
      return `${formatTonnes(value)} t`;
    case "two_decimals":
      return twoDecimals.format(value);
    case "one_decimal":
      return oneDecimal.format(value);
    default:
      return whole.format(value);
  }
}

export const sourceName = ({ label }) => label.replace(/ \(\d+\/\d+\)$/u, "");

export const nearestYear = (list, raw) => {
  const n = Number(raw);
  return list.includes(n) ? n : (list.at(-1) ?? n);
};

export function safeProvince(raw, fallback = "3100") {
  if (!raw) return fallback;
  try {
    return region(raw);
  } catch {
    return fallback;
  }
}

const escapeHtml = (text) =>
  String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const uniqueSources = (sources) => [...new Set(sources.map(sourceName))].join(" and ");

export function parseShareState(searchParams) {
  const viewParam = searchParams.get("view");
  const view = ["compare", "sql", "mcp", "about"].includes(viewParam) ? viewParam : "map";
  const qParam = searchParams.get("question");
  const question = questions.includes(qParam) ? qParam : "food";
  const foodParam = searchParams.get("food");
  const food = foods.includes(foodParam) ? foodParam : "rice";
  const province = safeProvince(searchParams.get("province"), "3100");
  const xParam = searchParams.get("x");
  const yParam = searchParams.get("y");
  const x = questions.includes(xParam) ? xParam : "investment";
  const y = questions.includes(yParam) ? yParam : "layoffs";
  const xFood = foods.includes(searchParams.get("xFood")) ? searchParams.get("xFood") : food;
  const yFood = foods.includes(searchParams.get("yFood")) ? searchParams.get("yFood") : "rice";
  const available = view === "compare" ? commonYears(x, y) : yearsFor(question);
  const year = available.length > 0 ? nearestYear(available, searchParams.get("year")) : null;
  return { view, question, food, province, x, y, xFood, yFood, year };
}

export function describePage(url) {
  const u = typeof url === "string" ? new URL(url) : url;
  if (!u.search) {
    return {
      title: "Explore Indonesia by province - Almanak",
      description: `Compare ${questions.length} official indicators across economy, labor, public finance, health, education, housing, and land in 34 Indonesian provinces, with links to official sources.`,
      canonicalUrl: u.href,
    };
  }
  const state = parseShareState(u.searchParams);
  if (state.view === "compare") {
    const xLabel = state.x === "food" ? foodLabel(state.xFood) : questionById[state.x].label;
    const yLabel = state.y === "food" ? foodLabel(state.yFood) : questionById[state.y].label;
    if (state.year === null) {
      return {
        title: `${xLabel} vs. ${yLabel} - Almanak`,
        description: `Compare ${xLabel.toLowerCase()} and ${yLabel.toLowerCase()} across 34 Indonesian provinces, with links to the official sources.`,
        canonicalUrl: u.href,
      };
    }
    const cmp = compare({
      x: state.x,
      y: state.y,
      xFood: state.xFood,
      yFood: state.yFood,
      year: state.year,
    });
    return {
      title: `${xLabel} vs. ${yLabel} (${cmp.year}) - Almanak`,
      description: `Compare ${xLabel.toLowerCase()} and ${yLabel.toLowerCase()} in ${cmp.complete} Indonesian provinces in ${cmp.year}, with links to the official sources.`,
      canonicalUrl: u.href,
    };
  }
  if (state.view === "about") {
    return {
      title: "About Almanak",
      description: "Almanak connects Indonesian company filings, official statistics, and government records.",
      canonicalUrl: u.href,
    };
  }
  if (state.view === "sql") {
    return {
      title: "Query Indonesian data with SQL - Almanak",
      description: "Run SQL queries on official Indonesian province data in your browser.",
      canonicalUrl: u.href,
    };
  }
  if (state.view === "mcp") {
    return {
      title: "Connect MCP to your AI assistant - Almanak",
      description: "Copy the setup command for your AI assistant and test the public Almanak MCP server.",
      canonicalUrl: u.href,
    };
  }
  const { selected, ranking } = answer({
    question: state.question,
    province: state.province,
    food: state.food,
    year: state.year,
  });
  const formatted = formatValue(state.question, selected.value);
  const metricLabel =
    state.question === "food"
      ? `${state.food} per monthly minimum wage`
      : questionById[state.question].label.toLowerCase();
  const rankText =
    selected.rank === null
      ? `No figure for ${selected.year}`
      : `Rank #${selected.rank} of ${ranking.length} provinces in ${selected.year}`;
  return {
    title: `${selected.province}: ${formatted} (${selected.year}) - Almanak`,
    description: `${rankText} for ${metricLabel}. Source: ${uniqueSources(selected.sources)}.`,
    canonicalUrl: u.href,
  };
}

export function rewriteHtml(html, meta) {
  const title = escapeHtml(meta.title);
  const desc = escapeHtml(meta.description);
  const canonical = escapeHtml(meta.canonicalUrl);
  return html
    .replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/>/,
      () => `<meta name="description" content="${desc}" />`,
    )
    .replace(
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/>/,
      () => `<meta property="og:title" content="${title}" />`,
    )
    .replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/>/,
      () => `<meta property="og:description" content="${desc}" />`,
    )
    .replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/>/,
      () => `<meta property="og:url" content="${canonical}" />`,
    );
}

const svgCard = (body, footer) => `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#ffffff" />
  <rect x="64" y="64" width="28" height="28" rx="6" fill="#e84422" />
  <text x="108" y="87" font-family="Inter, system-ui, sans-serif" font-size="26" font-weight="700" fill="#171717">Almanak</text>
  ${body}
  <text x="64" y="564" font-family="Inter, system-ui, sans-serif" font-size="20" fill="#737373">${escapeHtml(footer)}</text>
</svg>`;

export function renderCardSvg(url) {
  const u = typeof url === "string" ? new URL(url) : url;
  const state = parseShareState(u.searchParams);
  if (state.view === "compare") {
    const xLabel = state.x === "food" ? foodLabel(state.xFood) : questionById[state.x].label;
    const yLabel = state.y === "food" ? foodLabel(state.yFood) : questionById[state.y].label;
    if (state.year === null) {
      return svgCard(
        `<text x="64" y="168" font-family="Inter, system-ui, sans-serif" font-size="40" font-weight="700" fill="#171717">${escapeHtml(xLabel)}</text>
  <text x="64" y="218" font-family="Inter, system-ui, sans-serif" font-size="40" font-weight="700" fill="#737373">vs. ${escapeHtml(yLabel)}</text>
  <text x="64" y="280" font-family="Inter, system-ui, sans-serif" font-size="24" fill="#525252">No shared year between these statistics</text>`,
        "almanak.farissaifuddin.com",
      );
    }
    const cmp = compare({
      x: state.x,
      y: state.y,
      xFood: state.xFood,
      yFood: state.yFood,
      year: state.year,
    });
    const valid = cmp.points.filter((p) => p.x.value !== null && p.y.value !== null);
    const maxX = Math.max(...valid.map((p) => p.x.value), 1e-9);
    const maxY = Math.max(...valid.map((p) => p.y.value), 1e-9);
    const dots = valid
      .map((p) => {
        const cx = 640 + (p.x.value / maxX) * 460;
        const cy = 470 - (p.y.value / maxY) * 300;
        const active = p.code === state.province;
        return `<rect x="${(cx - (active ? 6 : 4)).toFixed(1)}" y="${(cy - (active ? 6 : 4)).toFixed(1)}" width="${active ? 12 : 8}" height="${active ? 12 : 8}" fill="${active ? "#e84422" : "#9aa3a9"}" />`;
      })
      .join("");
    const focus = cmp.points.find((p) => p.code === state.province);
    const focusSvg = focus
      ? `<text x="64" y="366" font-family="Inter, system-ui, sans-serif" font-size="28" font-weight="700" fill="#171717">${escapeHtml(focus.province)}</text>
  <text x="64" y="408" font-family="Inter, system-ui, sans-serif" font-size="24" fill="#525252">${escapeHtml(formatValue(state.x, focus.x.value))}</text>
  <text x="64" y="442" font-family="Inter, system-ui, sans-serif" font-size="24" fill="#525252">${escapeHtml(formatValue(state.y, focus.y.value))}</text>`
      : "";
    return svgCard(
      `<text x="64" y="168" font-family="Inter, system-ui, sans-serif" font-size="40" font-weight="700" fill="#171717">${escapeHtml(xLabel)}</text>
  <text x="64" y="218" font-family="Inter, system-ui, sans-serif" font-size="40" font-weight="700" fill="#737373">vs. ${escapeHtml(yLabel)}</text>
  <text x="64" y="280" font-family="Inter, system-ui, sans-serif" font-size="24" fill="#525252">${cmp.complete} provinces in ${cmp.year}</text>
  ${focusSvg}
  <line x1="620" y1="480" x2="1120" y2="480" stroke="#e5e5e5" stroke-width="2" />
  <line x1="620" y1="150" x2="620" y2="480" stroke="#e5e5e5" stroke-width="2" />
  ${dots}`,
      "almanak.farissaifuddin.com",
    );
  }

  const { selected, ranking, trend } = answer({
    question: state.question,
    province: state.province,
    food: state.food,
    year: state.year,
  });
  const max = Math.max(...trend.map((t) => t.value ?? 0), 1e-9);
  const barWidth = Math.min(72, Math.floor(420 / trend.length) - 8);
  const bars = trend
    .map((pt, i) => {
      const h = Math.max(4, Math.round(((pt.value ?? 0) / max) * 230));
      const x = 676 + i * (barWidth + 8);
      const y = 448 - h;
      const active = pt.year === selected.year;
      return `<rect x="${x}" y="${y}" width="${barWidth}" height="${h}" fill="${active ? "#e84422" : "#bdc5ca"}" />
  <text x="${x + barWidth / 2}" y="476" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="16" fill="${active ? "#171717" : "#737373"}">${String(pt.year).slice(-2)}</text>`;
    })
    .join("");
  const heading =
    state.question === "food" ? foodLabel(state.food) : statistics[state.question].title;
  const rankLine =
    selected.rank === null
      ? `No full-year figure for ${selected.year}`
      : `Rank #${selected.rank} of ${ranking.length} provinces in ${selected.year}`;
  const sourceLine = selected.sources[0] ? `Source: ${uniqueSources(selected.sources)}` : "";
  return svgCard(
    `<text x="64" y="160" font-family="Inter, system-ui, sans-serif" font-size="26" fill="#737373">${escapeHtml(heading)}</text>
  <text x="64" y="226" font-family="Inter, system-ui, sans-serif" font-size="44" font-weight="700" fill="#171717">${escapeHtml(selected.province)}</text>
  <text x="64" y="340" font-family="Inter, system-ui, sans-serif" font-size="88" font-weight="700" fill="#171717">${escapeHtml(formatValue(state.question, selected.value))}</text>
  <text x="64" y="396" font-family="Inter, system-ui, sans-serif" font-size="26" fill="#525252">${escapeHtml(rankLine)}</text>
  <line x1="664" y1="448" x2="1132" y2="448" stroke="#e5e5e5" stroke-width="2" />
  ${bars}`,
    sourceLine,
  );
}
