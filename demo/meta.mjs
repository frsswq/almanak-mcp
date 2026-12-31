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
const axisLabel = (question, food) =>
  question === "food" ? foodLabel(food) : questionById[question].label;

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

const figures = {
  kg: oneDecimal.format,
  one_decimal: oneDecimal.format,
  two_decimals: twoDecimals.format,
  percent: (value) => `${oneDecimal.format(value)}%`,
  usd: formatDollars,
  idr_trillion: formatRupiahTrillion,
  idr_million: formatRupiahMillion,
  tonnes: formatTonnes,
};
const units = { kg: " kg", hectares: " ha", loans: " home loans", workers: " workers", tonnes: " t" };

export const formatFigure = (question, value) =>
  (figures[questionById[question]?.valueFormat] ?? whole.format)(value);

export function formatShort(question, value) {
  switch (questionById[question]?.valueFormat) {
    case "usd":
      return `$${compact.format(value)}`;
    case "idr_trillion":
    case "idr_million":
      return `Rp ${compact.format(value)}`;
    case "percent":
    case "two_decimals":
      return formatFigure(question, value);
    default:
      return compact.format(value);
  }
}

export const formatValue = (question, value) =>
  value === null || value === undefined
    ? "No data"
    : formatFigure(question, value) + (units[questionById[question]?.valueFormat] ?? "");

export const sourceName = ({ label }) => label.replace(/ \(\d+\/\d+\)$/u, "");

export const defaultYear = 2025;

/** Use the latest year if the list does not have the requested one. */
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
  const year =
    available.length > 0
      ? nearestYear(available, Number(searchParams.get("year")) || defaultYear)
      : null;
  return { view, question, food, province, x, y, xFood, yFood, year };
}

const pages = {
  about: {
    title: "About Almanak",
    description: "Almanak connects Indonesian company filings, official statistics, and government records.",
  },
  sql: {
    title: "Query Indonesian data with SQL - Almanak",
    description: "Run SQL queries on official Indonesian province data in your browser.",
  },
  mcp: {
    title: "Connect MCP to your AI assistant - Almanak",
    description: "Copy the setup command for your AI assistant and test the public Almanak MCP server.",
  },
};

function describeState(state) {
  if (state.view in pages) return pages[state.view];
  if (state.view === "compare") {
    const xLabel = axisLabel(state.x, state.xFood);
    const yLabel = axisLabel(state.y, state.yFood);
    const inYear = state.year === null ? "" : ` (${state.year})`;
    const where =
      state.year === null
        ? "across 34 Indonesian provinces"
        : `in ${compare(state).complete} Indonesian provinces in ${state.year}`;
    return {
      title: `${xLabel} vs. ${yLabel}${inYear} - Almanak`,
      description: `Compare ${xLabel.toLowerCase()} and ${yLabel.toLowerCase()} ${where}, with links to the official sources.`,
    };
  }
  const { selected, ranking } = answer(state);
  const metricLabel =
    state.question === "food"
      ? `${state.food} per monthly minimum wage`
      : questionById[state.question].label.toLowerCase();
  const rankText =
    selected.rank === null
      ? `No figure for ${selected.year}`
      : `Rank #${selected.rank} of ${ranking.length} provinces in ${selected.year}`;
  return {
    title: `${selected.province}: ${formatValue(state.question, selected.value)} (${selected.year}) - Almanak`,
    description: `${rankText} for ${metricLabel}. Source: ${uniqueSources(selected.sources)}.`,
  };
}

export function describePage(url) {
  const u = new URL(url);
  const page = u.search
    ? describeState(parseShareState(u.searchParams))
    : {
        title: "Explore Indonesia by province - Almanak",
        description: `Compare ${questions.length} official indicators across economy, labor, public finance, health, education, housing, and land in 34 Indonesian provinces, with links to official sources.`,
      };
  return { ...page, canonicalUrl: u.href };
}

export function rewriteHtml(html, { title, description, canonicalUrl }) {
  let page = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`);
  for (const [key, value] of [
    ['name="description"', description],
    ['property="og:title"', title],
    ['property="og:description"', description],
    ['property="og:url"', canonicalUrl],
  ])
    page = page.replace(
      new RegExp(`<meta\\s+${key}\\s+content="[^"]*"\\s*/>`),
      () => `<meta ${key} content="${escapeHtml(value)}" />`,
    );
  return page;
}

const svgText = (x, y, size, fill, text, bold = false) =>
  `<text x="${x}" y="${y}" font-family="Inter, system-ui, sans-serif" font-size="${size}"${bold ? ' font-weight="700"' : ""} fill="${fill}">${escapeHtml(text)}</text>`;

const svgCard = (body, footer) => `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#ffffff" />
  <rect x="64" y="64" width="28" height="28" rx="6" fill="#e84422" />
  ${svgText(108, 87, 26, "#171717", "Almanak", true)}
  ${body}
  ${svgText(64, 564, 20, "#737373", footer)}
</svg>`;

export function renderCardSvg(url) {
  const state = parseShareState(new URL(url).searchParams);
  if (state.view === "compare") {
    const heading = `${svgText(64, 168, 40, "#171717", axisLabel(state.x, state.xFood), true)}
  ${svgText(64, 218, 40, "#737373", `vs. ${axisLabel(state.y, state.yFood)}`, true)}
  `;
    if (state.year === null)
      return svgCard(
        heading + svgText(64, 280, 24, "#525252", "No shared year between these statistics"),
        "almanak.farissaifuddin.com",
      );
    const cmp = compare(state);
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
    const focus = /** @type {(typeof cmp.points)[number]} */ (
      cmp.points.find((p) => p.code === state.province)
    );
    return svgCard(
      `${heading}${svgText(64, 280, 24, "#525252", `${cmp.complete} provinces in ${cmp.year}`)}
  ${svgText(64, 366, 28, "#171717", focus.province, true)}
  ${svgText(64, 408, 24, "#525252", formatValue(state.x, focus.x.value))}
  ${svgText(64, 442, 24, "#525252", formatValue(state.y, focus.y.value))}
  <line x1="620" y1="480" x2="1120" y2="480" stroke="#e5e5e5" stroke-width="2" />
  <line x1="620" y1="150" x2="620" y2="480" stroke="#e5e5e5" stroke-width="2" />
  ${dots}`,
      "almanak.farissaifuddin.com",
    );
  }

  const { selected, ranking, trend } = answer(state);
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
    `${svgText(64, 160, 26, "#737373", heading)}
  ${svgText(64, 226, 44, "#171717", selected.province, true)}
  ${svgText(64, 340, 88, "#171717", formatValue(state.question, selected.value), true)}
  ${svgText(64, 396, 26, "#525252", rankLine)}
  <line x1="664" y1="448" x2="1132" y2="448" stroke="#e5e5e5" stroke-width="2" />
  ${bars}`,
    sourceLine,
  );
}
