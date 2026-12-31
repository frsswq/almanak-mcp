import indicators from "./indicators.json" with { type: "json" };
import data from "./snapshot.json" with { type: "json" };

export const foods = ["rice", "eggs", "chicken", "beef", "sugar"];
export const years = Object.keys(data.wageSources).map(Number);
export const provinces = data.regions;
export const method =
  "Monthly provincial minimum wage divided by the mean of reported daily traditional-market prices per kg. This assumes the entire wage goes to one food.";
export class InputError extends Error {}

const provinceCodes = Object.keys(provinces).sort();
const regionLookup = new Map([
  ["jakarta", "3100"],
  ...Object.entries(provinces).flatMap(([id, label]) => [
    [id, id],
    [label.toLowerCase(), id],
  ]),
]);

export function region(value) {
  const code = typeof value === "string" ? regionLookup.get(value.trim().toLowerCase()) : undefined;
  if (code) return code;
  throw new InputError("Choose a province from list_provinces.");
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

const papua =
  "Provinces created in 2022 are counted in their original province, Papua or Papua Barat.";
export const statistics = {
  investment: {
    title: "Realized foreign direct investment",
    unit: "USD",
    source: "Ministry of Investment",
    format: "ZIP",
    method: `Total foreign investment (PMA) that companies reported for the year, converted at the ministry's exchange rate. ${papua}`,
  },
  fires: {
    title: "Area burned by forest and land fires",
    unit: "hectares",
    source: "Ministry of Forestry, SiPongi",
    format: "JSON",
    method: `Indicative burned area for the year from the SiPongi fire monitoring system. ${papua}`,
  },
  layoffs: {
    title: "Workers laid off",
    unit: "workers",
    source: "Ministry of Manpower",
    format: "XLSX",
    method: `Layoffs recorded by the ministry from January through December. Unreported layoffs are not included. ${papua}`,
  },
  housing: {
    title: "Subsidized home loans (FLPP)",
    unit: "units",
    source: "BP Tapera",
    format: "CSV",
    method: `Home loans paid out under the FLPP housing subsidy program. ${papua}`,
  },
  transfers: {
    title: "Central-to-regional fiscal transfers (TKDD)",
    unit: "IDR",
    source: "Ministry of Finance, DJPK",
    format: "XML",
    method: `Realized central government transfers to regional governments (TKDD), including DBH, DAU, DAK, and Dana Desa. ${papua}`,
  },
};
export const questions = ["food", ...Object.keys(statistics)];

/** @type {Record<string, number[]>} */
const yearsByQuestion = {
  food: years,
  ...Object.fromEntries(
    Object.keys(statistics).map((id) => [id, Object.keys(indicators[id].sources).map(Number)]),
  ),
};
const partialSets = Object.fromEntries(
  Object.entries(indicators).map(([id, ind]) => [
    id,
    new Set(ind.partial.map(([c, y]) => `${c}:${y}`)),
  ]),
);

export function yearsFor(question) {
  if (!Object.hasOwn(yearsByQuestion, question))
    throw new InputError("Use food, investment, fires, layoffs, housing or transfers.");
  return yearsByQuestion[question];
}

export function commonYears(x, y) {
  const ySet = new Set(yearsFor(y));
  return yearsFor(x).filter((year) => ySet.has(year));
}

function resolveSources(question, code, year) {
  const { sources } = indicators[question];
  const { source: label, format } = statistics[question];
  const raw = sources[year];
  const pairs = Array.isArray(raw) ? [raw] : (raw?.[code] ?? []);
  return pairs.map((pair, idx) => ({
    label: pairs.length > 1 ? `${label} (${idx + 1}/${pairs.length})` : label,
    format,
    ...source(pair),
  }));
}

function statistic(question, code, year) {
  const value = indicators[question].series[code][year];
  const note =
    value === null
      ? question === "housing"
        ? "No subsidized home loans were recorded for this province in this year."
        : "The source has no full-year figure for this province."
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
    sources: resolveSources(question, code, year),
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

const getDatum = (question, code, food, year) =>
  question === "food" ? purchase(code, food, year) : statistic(question, code, year);

const questionSlice = memo((question, food, year) => {
  const raw = provinceCodes.map((id) => getDatum(question, id, food, year));
  const known = raw
    .filter((p) => p.value !== null)
    .sort((a, b) => /** @type {number} */ (b.value) - /** @type {number} */ (a.value) || a.code.localeCompare(b.code));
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

const questionTrend = memo((question, code, food) =>
  yearsByQuestion[question].map((y) => getDatum(question, code, food, y)),
);

// Ties share a rank. Provinces without a figure have no rank.
export function answer({ question, province, year, food = "rice" }) {
  const code = region(province);
  const available = yearsFor(question);
  if (!foods.includes(food))
    throw new InputError("Use rice, eggs, chicken, beef or sugar.");
  if (!available.includes(year))
    throw new InputError(`Use a year from ${available[0]} to ${available.at(-1)}.`);
  const { ranking, all, byCode } = questionSlice(question, question === "food" ? food : "rice", year);
  return {
    selected: /** @type {NonNullable<ReturnType<typeof byCode.get>>} */ (byCode.get(code)),
    trend: questionTrend(question, code, question === "food" ? food : "rice"),
    ranking,
    all,
  };
}

export function compare({ x, y, xFood = "rice", yFood = "rice", year }) {
  if (!questions.includes(x) || !questions.includes(y))
    throw new InputError("Use food, investment, fires, layoffs, housing or transfers.");
  if (!foods.includes(xFood) || !foods.includes(yFood))
    throw new InputError("Use rice, eggs, chicken, beef or sugar.");
  const shared = commonYears(x, y);
  if (!shared.includes(year))
    throw new InputError(`Use a shared year from ${shared[0]} to ${shared.at(-1)}.`);
  const left = questionSlice(x, x === "food" ? xFood : "rice", year);
  const right = questionSlice(y, y === "food" ? yFood : "rice", year);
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
  if (!foods.includes(food))
    throw new InputError("Use rice, eggs, chicken, beef or sugar.");
  const items = questions.map((question) => {
    const available = yearsByQuestion[question];
    const activeYear = available.includes(year) ? year : /** @type {number} */ (available.at(-1));
    const qFood = question === "food" ? food : "rice";
    const { ranking, byCode } = questionSlice(question, qFood, activeYear);
    const trend = questionTrend(question, code, qFood);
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

export const publicTables = memo(() => {
  const sourceMap = new Map();
  const addSource = (label, format, sha256, url) => {
    if (!sourceMap.has(sha256)) sourceMap.set(sha256, { source_sha256: sha256, label, format, url });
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
        addSource("Bank Indonesia", "JSON", p.sources.bank_indonesia.sha256, p.sources.bank_indonesia.url);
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
  for (const [name, meta] of Object.entries(statistics)) {
    for (const year of yearsByQuestion[name]) {
      for (const code of provinceCodes) {
        const row = statistic(name, code, year);
        for (const s of row.sources) addSource(meta.source, s.format, s.sha256, s.url);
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
    sources: [...sourceMap.values()].sort((a, b) => a.source_sha256.localeCompare(b.source_sha256)),
  };
});
