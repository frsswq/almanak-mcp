import indicators from "./indicators.json" with { type: "json" };
import registry from "./registry.json" with { type: "json" };
import data from "./snapshot.json" with { type: "json" };

export const foods = ["rice", "eggs", "chicken", "beef", "sugar"];
export const years = Object.keys(data.wageSources).map(Number);
export const provinces = data.regions;
export const groups = registry.groups;
export const registryQuestions = registry.questions;
export const questionById = Object.fromEntries(registry.questions.map((q) => [q.id, q]));
export const method = questionById.food.method;
export class InputError extends Error {}

const provinceCodes = Object.keys(provinces).sort();
const normalizeRegionKey = (value) =>
  value
    .trim()
    .toLowerCase()
    .replace(/\./g, " ")
    .replace(/\s+/g, " ");
const regionAliases = [
  ["nad", "1100"],
  ["nanggroe aceh darussalam", "1100"],
  ["north sumatra", "1200"],
  ["north sumatera", "1200"],
  ["west sumatra", "1300"],
  ["west sumatera", "1300"],
  ["south sumatra", "1600"],
  ["south sumatera", "1600"],
  ["bangka belitung", "1900"],
  ["bangka belitung islands", "1900"],
  ["kepulauan bangka belitung", "1900"],
  ["riau islands", "2100"],
  ["kepulauan riau", "2100"],
  ["kepri", "2100"],
  ["jakarta", "3100"],
  ["dki", "3100"],
  ["special capital region of jakarta", "3100"],
  ["west java", "3200"],
  ["jabar", "3200"],
  ["central java", "3300"],
  ["jateng", "3300"],
  ["yogyakarta", "3400"],
  ["special region of yogyakarta", "3400"],
  ["daerah istimewa yogyakarta", "3400"],
  ["diy", "3400"],
  ["jogja", "3400"],
  ["east java", "3500"],
  ["jatim", "3500"],
  ["west nusa tenggara", "5200"],
  ["ntb", "5200"],
  ["east nusa tenggara", "5300"],
  ["ntt", "5300"],
  ["west kalimantan", "6100"],
  ["kalbar", "6100"],
  ["central kalimantan", "6200"],
  ["kalteng", "6200"],
  ["south kalimantan", "6300"],
  ["kalsel", "6300"],
  ["east kalimantan", "6400"],
  ["kaltim", "6400"],
  ["north kalimantan", "6500"],
  ["kaltara", "6500"],
  ["north sulawesi", "7100"],
  ["sulut", "7100"],
  ["central sulawesi", "7200"],
  ["sulteng", "7200"],
  ["south sulawesi", "7300"],
  ["sulsel", "7300"],
  ["southeast sulawesi", "7400"],
  ["south east sulawesi", "7400"],
  ["sultra", "7400"],
  ["west sulawesi", "7600"],
  ["sulbar", "7600"],
  ["north maluku", "8200"],
  ["malut", "8200"],
  ["west papua", "9100"],
];
const regionLookup = new Map([
  ...regionAliases,
  ...Object.entries(provinces).flatMap(([id, label]) => [
    [id, id],
    [normalizeRegionKey(label), id],
  ]),
]);

export function region(value) {
  const code = typeof value === "string" ? regionLookup.get(normalizeRegionKey(value)) : undefined;
  if (code) return code;
  const shown = typeof value === "string" ? ` ${JSON.stringify(value)}` : "";
  throw new InputError(
    `Unknown province${shown}. Use an Indonesian or English province name or 4-digit BPS code from list_provinces (post-2022 Papua provinces are grouped under Papua or Papua Barat).`,
  );
}

const source = ([sha256, url]) => ({ url, sha256 });

function point(code, food, year) {
  const row = data.series[code][year];
  const [sum, days] = row.prices[food];
  const price = sum / days;
  return {
    code,
    province: provinces[code],
    year,
    food,
    days,
    monthly_wage_idr: row.wage,
    mean_price_idr_per_kg: price,
    kg: row.wage / price,
    sources: { kemnaker: source(data.wageSources[year]), bank_indonesia: source(row.source) },
  };
}

/** @template {(...args: any[]) => any} F @param {F} fn @returns {F} */
function memo(fn) {
  const cache = new Map();
  return /** @type {F} */ ((...args) => {
    const key = args.join("\0");
    if (!cache.has(key)) cache.set(key, fn(...args));
    return cache.get(key);
  });
}

const exploreTrend = memo((code, food) => years.map((y) => point(code, food, y)));
const exploreRanking = memo((food, year) =>
  provinceCodes
    .map((id) => point(id, food, year))
    .sort((a, b) => b.kg - a.kg || a.code.localeCompare(b.code)),
);

export function explore({ province, food, year }) {
  const code = region(province);
  if (!foods.includes(food) || !years.includes(year))
    throw new InputError("Use rice, eggs, chicken, beef or sugar and a year from 2018 to 2025.");
  const trend = exploreTrend(code, food);
  return {
    selected: trend[years.indexOf(year)],
    trend,
    ranking: exploreRanking(food, year),
    method,
  };
}

export const statistics = Object.fromEntries(
  registry.questions
    .filter((q) => q.kind === "indicator")
    .map((q) => [
      q.id,
      {
        title: q.statTitle,
        label: q.label,
        group: q.group,
        unit: q.unit,
        source: q.sourceLabel,
        format: q.sourceFormat,
        sqlView: q.sqlView,
        method: q.method,
      },
    ]),
);
export const questions = registry.questions.map((q) => q.id);

const indicatorIds = Object.keys(statistics);
const sourceCatalog = indicators._sources.map(([sha256, url, label, format]) => ({
  label, format, url, sha256,
}));

/** @type {Record<string, number[]>} */
const yearsByQuestion = {
  food: years,
  ...Object.fromEntries(
    indicatorIds.map((id) => [id, Object.keys(indicators[id].sources).map(Number)]),
  ),
};
const partialSets = Object.fromEntries(
  indicatorIds.map((id) => [id, new Set(indicators[id].partial.map(([c, y]) => `${c}:${y}`))]),
);

const invalidQuestionMessage = `Choose a question from: ${questions.join(", ")}.`;

export function yearsFor(question) {
  if (!questions.includes(question)) throw new InputError(invalidQuestionMessage);
  return yearsByQuestion[question];
}

export function commonYears(x, y) {
  const available = yearsFor(y);
  return yearsFor(x).filter((year) => available.includes(year));
}

function statistic(question, code, year) {
  const raw = indicators[question].sources[year];
  const ids = Array.isArray(raw) ? raw : (raw?.[code] ?? []);
  const value = indicators[question].series[code][year];
  const spec = questionById[question];
  const note =
    value === null
      ? (spec.emptyNote ?? "The source has no full-year figure for this province.")
      : partialSets[question].has(`${code}:${year}`)
        ? "The source has figures for only three quarters of this year."
        : undefined;
  return {
    code,
    province: provinces[code],
    year,
    value,
    unit: statistics[question].unit,
    ...(note && { note }),
    sources: ids.map((id) => sourceCatalog[id]),
  };
}

function purchase(code, food, year) {
  const p = point(code, food, year);
  return {
    code,
    province: p.province,
    year,
    value: p.kg,
    unit: "kg",
    days: p.days,
    monthly_wage_idr: p.monthly_wage_idr,
    mean_price_idr_per_kg: p.mean_price_idr_per_kg,
    sources: [
      {
        label: "Ministry of Manpower",
        format: "XLSX",
        measure: "Monthly minimum wage",
        amount: p.monthly_wage_idr,
        ...p.sources.kemnaker,
      },
      {
        label: "Bank Indonesia",
        format: "JSON",
        measure: "Average price per kg",
        amount: p.mean_price_idr_per_kg,
        ...p.sources.bank_indonesia,
      },
    ],
  };
}

function getDatum(question, code, food, year) {
  if (question === "food") return purchase(code, food, year);
  const row = statistic(question, code, year);
  // Only display labels need numbering. SQL stores the original source names.
  row.sources = row.sources.map((s) => ({ ...s }));
  if (row.sources.length < 2) return row;
  const byLabel = new Map();
  for (const item of row.sources) {
    if (!byLabel.has(item.label)) byLabel.set(item.label, []);
    byLabel.get(item.label).push(item);
  }
  for (const items of byLabel.values()) {
    if (items.length === 1) continue;
    for (const [i, item] of items.entries()) item.label += ` (${i + 1}/${items.length})`;
  }
  return row;
}

// The food changes only the food question, so all others share one cache entry.
const foodKey = (question, food) => (question === "food" ? food : "rice");
const questionSlice = (question, food, year) => slices(question, foodKey(question, food), year);
const questionTrend = (question, code, food) => trends(question, code, foodKey(question, food));

const slices = memo((question, food, year) => {
  const raw = provinceCodes.map((id) => getDatum(question, id, food, year));
  const known = raw
    .filter((p) => p.value !== null)
    .sort(
      (a, b) =>
        /** @type {number} */ (b.value) - /** @type {number} */ (a.value) ||
        a.code.localeCompare(b.code),
    );
  /** @type {Map<string, ReturnType<typeof getDatum> & { rank: number | null, lower: number | null }>} */
  const byCode = new Map();
  /** @type {(ReturnType<typeof getDatum> & { rank: number, lower: number })[]} */
  const ranking = [];
  for (let i = 0; i < known.length; ) {
    let end = i + 1;
    while (end < known.length && known[end].value === known[i].value) end++;
    const rank = i + 1;
    const lower = known.length - end;
    for (let j = i; j < end; j++) {
      const placed = { ...known[j], rank, lower };
      ranking.push(placed);
      byCode.set(placed.code, placed);
    }
    i = end;
  }
  const all = raw.map((p) => byCode.get(p.code) ?? { ...p, rank: null, lower: null });
  for (const p of all) byCode.set(p.code, p);
  return { ranking, all, byCode };
});

const trends = memo((question, code, food) =>
  yearsByQuestion[question].map((y) => getDatum(question, code, food, y)),
);

// Ties share a rank. Provinces without a figure have no rank.
export function answer({ question, province, year, food = "rice" }) {
  const code = region(province);
  const available = yearsFor(question);
  if (!foods.includes(food)) throw new InputError("Use rice, eggs, chicken, beef or sugar.");
  if (!available.includes(year))
    throw new InputError(`Use a year from ${available[0]} to ${available.at(-1)}.`);
  const { ranking, all, byCode } = questionSlice(question, food, year);
  return {
    selected: /** @type {NonNullable<ReturnType<typeof byCode.get>>} */ (byCode.get(code)),
    trend: questionTrend(question, code, food),
    ranking,
    all,
  };
}

export function compare({ x, y, xFood = "rice", yFood = "rice", year }) {
  if (!questions.includes(x) || !questions.includes(y))
    throw new InputError(invalidQuestionMessage);
  if (!foods.includes(xFood) || !foods.includes(yFood))
    throw new InputError("Use rice, eggs, chicken, beef or sugar.");
  const shared = commonYears(x, y);
  if (shared.length === 0)
    throw new InputError("These two statistics have no shared year.");
  if (!shared.includes(year))
    throw new InputError(`Use a shared year from ${shared[0]} to ${shared.at(-1)}.`);
  const left = questionSlice(x, xFood, year);
  const right = questionSlice(y, yFood, year);
  const points = provinceCodes.map((code) => ({
    code,
    province: provinces[code],
    x: /** @type {NonNullable<ReturnType<typeof left.byCode.get>>} */ (left.byCode.get(code)),
    y: /** @type {NonNullable<ReturnType<typeof right.byCode.get>>} */ (right.byCode.get(code)),
  }));
  const complete = points.filter((p) => p.x.value !== null && p.y.value !== null).length;
  return {
    x,
    y,
    xFood,
    yFood,
    year,
    years: shared,
    points,
    complete,
    xCoverage: left.ranking.length,
    yCoverage: right.ranking.length,
  };
}

export function dossier({ province, year, food = "rice" }) {
  const code = region(province);
  if (!foods.includes(food)) throw new InputError("Use rice, eggs, chicken, beef or sugar.");
  const items = questions.map((question) => {
    const available = yearsByQuestion[question];
    const activeYear = available.includes(year) ? year : /** @type {number} */ (available.at(-1));
    const { ranking, byCode } = questionSlice(question, food, activeYear);
    const trend = questionTrend(question, code, food);
    const selected = /** @type {NonNullable<ReturnType<typeof byCode.get>>} */ (byCode.get(code));
    const prevValue = trend.find((pt) => pt.year === activeYear - 1)?.value ?? null;
    const pctChange =
      selected.value !== null && prevValue !== null && prevValue !== 0
        ? ((selected.value - prevValue) / prevValue) * 100
        : null;
    return {
      question,
      year: activeYear,
      selected,
      coverage: ranking.length,
      previous: prevValue,
      pctChange,
      trend,
    };
  });
  return { code, province: provinces[code], year, food, items };
}

function buildPublicTables() {
  const sourceMap = new Map();
  const addSource = (label, format, sha256, url) => {
    if (!sourceMap.has(sha256))
      sourceMap.set(sha256, { source_sha256: sha256, label, format, url });
  };
  const provinceRows = provinceCodes.map((code) => ({
    province_code: code,
    province: provinces[code],
  }));
  const foodRows = [];
  for (const code of provinceCodes) {
    for (const year of years) {
      for (const food of foods) {
        const p = point(code, food, year);
        addSource("Ministry of Manpower", "XLSX", p.sources.kemnaker.sha256, p.sources.kemnaker.url);
        addSource(
          "Bank Indonesia",
          "JSON",
          p.sources.bank_indonesia.sha256,
          p.sources.bank_indonesia.url,
        );
        foodRows.push({
          province_code: code,
          province: p.province,
          year,
          food,
          kg: Number(p.kg.toFixed(2)),
          monthly_wage_idr: p.monthly_wage_idr,
          mean_price_idr_per_kg: Number(p.mean_price_idr_per_kg.toFixed(2)),
          price_days: p.days,
          wage_source_sha256: p.sources.kemnaker.sha256,
          price_source_sha256: p.sources.bank_indonesia.sha256,
        });
      }
    }
  }
  const indicatorRows = [];
  const indicatorSources = [];
  for (const name of indicatorIds) {
    for (const year of yearsByQuestion[name]) {
      for (const code of provinceCodes) {
        const row = statistic(name, code, year);
        for (const s of row.sources) {
          addSource(s.label, s.format, s.sha256, s.url);
          indicatorSources.push({
            province_code: code,
            year,
            indicator: name,
            source_sha256: s.sha256,
          });
        }
        indicatorRows.push({
          province_code: code,
          province: row.province,
          year,
          indicator: name,
          value: row.value,
          unit: row.unit,
          note: row.note ?? null,
          source_sha256: row.sources[0]?.sha256 ?? null,
        });
      }
    }
  }
  return {
    provinces: provinceRows,
    food_purchasing_power: foodRows,
    province_indicators: indicatorRows,
    indicator_sources: indicatorSources,
    sources: [...sourceMap.values()].sort((a, b) => a.source_sha256.localeCompare(b.source_sha256)),
  };
}

/** @type {ReturnType<typeof buildPublicTables> | undefined} */
let tables;
export const publicTables = () => (tables ??= buildPublicTables());
