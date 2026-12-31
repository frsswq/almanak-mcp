import { answer, commonYears, compare, foods, questions, region, statistics, yearsFor } from "./model.mjs";

const oneDecimal = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 1,
  minimumFractionDigits: 1,
});
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

const labels = {
  food: "Food purchasing power",
  investment: "Foreign investment",
  fires: "Forest & land fires",
  layoffs: "Recorded layoffs",
  housing: "Subsidized housing",
  transfers: "Fiscal transfers",
};

function formatDollars(value) {
  if (value >= 999_500_000) return `$${oneDecimal.format(value / 1e9)}B`;
  return value > 0 && value < 500_000 ? "<$1M" : `$${whole.format(value / 1e6)}M`;
}

function formatRupiahTrillion(value) {
  if (value >= 999_500_000_000) return `Rp ${oneDecimal.format(value / 1e12)}T`;
  return `Rp ${whole.format(value / 1e9)}B`;
}

export function formatValue(question, value) {
  if (value === null || value === undefined) return "No data";
  if (question === "food") return `${oneDecimal.format(value)} kg`;
  if (question === "investment") return formatDollars(value);
  if (question === "transfers") return formatRupiahTrillion(value);
  if (question === "fires") return `${whole.format(value)} ha`;
  if (question === "housing") return `${whole.format(value)} units`;
  return `${whole.format(value)} workers`;
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function pickYear(list, raw) {
  const n = Number(raw);
  return list.includes(n) ? n : list.at(-1);
}

function safeProvince(raw, fallback = "3100") {
  try {
    return region(raw ?? fallback);
  } catch {
    return fallback;
  }
}

export function parseShareState(searchParams) {
  const viewParam = searchParams.get("view");
  const view = ["compare", "sql", "mcp"].includes(viewParam) ? viewParam : "map";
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
  const year = pickYear(available, searchParams.get("year"));
  return { view, question, food, province, x, y, xFood, yFood, year };
}

export function describePage(url) {
  const u = typeof url === "string" ? new URL(url) : url;
  if (!u.search) {
    return {
      title: "Explore Indonesia by province - Almanak",
      description:
        "Compare 34 Indonesian provinces across food purchasing power, foreign investment, forest fires, layoffs, subsidized housing, and fiscal transfers. Run live MCP tools and browser SQL with SHA-256 source receipts.",
      canonicalUrl: u.href,
    };
  }
  const state = parseShareState(u.searchParams);
  if (state.view === "compare") {
    const cmp = compare({
      x: state.x,
      y: state.y,
      xFood: state.xFood,
      yFood: state.yFood,
      year: state.year,
    });
    const xLabel = state.x === "food" ? `Wage buys ${state.xFood}` : labels[state.x];
    const yLabel = state.y === "food" ? `Wage buys ${state.yFood}` : labels[state.y];
    return {
      title: `${xLabel} vs. ${yLabel} (${cmp.year}) - Almanak`,
      description: `Compare ${cmp.complete} Indonesian provinces across ${xLabel.toLowerCase()} and ${yLabel.toLowerCase()} in ${cmp.year}, with official sources and SHA-256 hashes.`,
      canonicalUrl: u.href,
    };
  }
  if (state.view === "sql") {
    return {
      title: "Browser SQL workbench for Indonesian data - Almanak",
      description:
        "Run read-only cross-domain SQL queries over official Indonesian provincial tables in your browser, with SHA-256 source traceability.",
      canonicalUrl: u.href,
    };
  }
  if (state.view === "mcp") {
    return {
      title: "Live MCP playground for Indonesian statistics - Almanak",
      description:
        "Call the public Almanak MCP server in your browser, inspect JSON-RPC responses and SHA-256 source hashes, and copy setup commands for your AI assistant.",
      canonicalUrl: u.href,
    };
  }
  const result = answer({
    question: state.question,
    province: state.province,
    food: state.food,
    year: state.year,
  });
  const { selected, ranking } = result;
  const formatted = formatValue(state.question, selected.value);
  const metricLabel =
    state.question === "food" ? `${state.food} per monthly minimum wage` : labels[state.question].toLowerCase();
  const rankText =
    selected.rank === null
      ? `No figure for ${selected.year}`
      : `Rank #${selected.rank} of ${ranking.length} provinces in ${selected.year}`;
  const sourceNames = [...new Set(selected.sources.map((s) => s.label.replace(/ \(\d+\/\d+\)$/, "")))].join(
    " and ",
  );
  return {
    title: `${selected.province}: ${formatted} (${selected.year}) - Almanak`,
    description: `${rankText} for ${metricLabel}. Official ${sourceNames} data with SHA-256 verification.`,
    canonicalUrl: u.href,
  };
}

export function rewriteHtml(html, meta) {
  const title = escapeHtml(meta.title);
  const desc = escapeHtml(meta.description);
  const canonical = escapeHtml(meta.canonicalUrl);
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/>/,
      `<meta name="description" content="${desc}" />`,
    )
    .replace(
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/>/,
      `<meta property="og:title" content="${title}" />`,
    )
    .replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/>/,
      `<meta property="og:description" content="${desc}" />`,
    )
    .replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/>/,
      `<meta property="og:url" content="${canonical}" />`,
    );
}

export function renderCardSvg(url) {
  const u = typeof url === "string" ? new URL(url) : url;
  const state = parseShareState(u.searchParams);
  if (state.view === "compare") {
    const cmp = compare({
      x: state.x,
      y: state.y,
      xFood: state.xFood,
      yFood: state.yFood,
      year: state.year,
    });
    const xLabel = state.x === "food" ? `Wage buys ${state.xFood} (kg)` : labels[state.x];
    const yLabel = state.y === "food" ? `Wage buys ${state.yFood} (kg)` : labels[state.y];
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
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#ffffff" />
  <rect x="64" y="64" width="28" height="28" rx="6" fill="#e84422" />
  <text x="108" y="87" font-family="Inter, system-ui, sans-serif" font-size="26" font-weight="700" fill="#171717">Almanak</text>
  <text x="64" y="168" font-family="Inter, system-ui, sans-serif" font-size="40" font-weight="700" fill="#171717">${escapeHtml(xLabel)}</text>
  <text x="64" y="218" font-family="Inter, system-ui, sans-serif" font-size="40" font-weight="700" fill="#737373">vs. ${escapeHtml(yLabel)}</text>
  <text x="64" y="280" font-family="Inter, system-ui, sans-serif" font-size="24" fill="#525252">${cmp.complete} provinces in ${cmp.year}</text>
  ${
    focus
      ? `<text x="64" y="366" font-family="Inter, system-ui, sans-serif" font-size="28" font-weight="700" fill="#171717">${escapeHtml(focus.province)}</text>
  <text x="64" y="408" font-family="Inter, system-ui, sans-serif" font-size="24" fill="#e84422">${escapeHtml(formatValue(state.x, focus.x.value))}  /  ${escapeHtml(formatValue(state.y, focus.y.value))}</text>`
      : ""
  }
  <line x1="620" y1="480" x2="1120" y2="480" stroke="#e5e5e5" stroke-width="2" />
  <line x1="620" y1="150" x2="620" y2="480" stroke="#e5e5e5" stroke-width="2" />
  ${dots}
  <text x="64" y="564" font-family="Inter, system-ui, sans-serif" font-size="20" fill="#737373">almanak.farissaifuddin.com  -  Verified official Indonesian data</text>
</svg>`;
  }

  const result = answer({
    question: state.question,
    province: state.province,
    food: state.food,
    year: state.year,
  });
  const { selected, ranking, trend } = result;
  const max = Math.max(...trend.map((t) => t.value ?? 0), 1e-9);
  const barWidth = Math.floor(420 / trend.length) - 8;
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
    state.question === "food"
      ? `Monthly minimum wage in ${state.food}`
      : statistics[state.question].title;
  const rankLine =
    selected.rank === null
      ? `No full-year figure for ${selected.year}`
      : `Rank #${selected.rank} of ${ranking.length} provinces in ${selected.year}`;
  const firstSource = selected.sources[0];
  const sourceLine = firstSource
    ? `${firstSource.label.replace(/ \(\d+\/\d+\)$/, "")}  -  sha256:${firstSource.sha256.slice(0, 12)}`
    : "Official Indonesian source";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#ffffff" />
  <rect x="64" y="64" width="28" height="28" rx="6" fill="#e84422" />
  <text x="108" y="87" font-family="Inter, system-ui, sans-serif" font-size="26" font-weight="700" fill="#171717">Almanak</text>
  <text x="64" y="160" font-family="Inter, system-ui, sans-serif" font-size="26" fill="#737373">${escapeHtml(heading)}</text>
  <text x="64" y="226" font-family="Inter, system-ui, sans-serif" font-size="44" font-weight="700" fill="#171717">${escapeHtml(selected.province)}</text>
  <text x="64" y="340" font-family="Inter, system-ui, sans-serif" font-size="88" font-weight="700" fill="#171717">${escapeHtml(formatValue(state.question, selected.value))}</text>
  <text x="64" y="396" font-family="Inter, system-ui, sans-serif" font-size="26" fill="#525252">${escapeHtml(rankLine)}</text>
  <line x1="664" y1="448" x2="1132" y2="448" stroke="#e5e5e5" stroke-width="2" />
  ${bars}
  <text x="64" y="564" font-family="monospace" font-size="18" fill="#737373">${escapeHtml(sourceLine)}</text>
</svg>`;
}
