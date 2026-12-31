import indicators from "./indicators.json" with { type: "json" };
import data from "./snapshot.json" with { type: "json" };

export const foods = ["rice", "eggs", "chicken", "beef", "sugar"];
export const years = Object.keys(data.wageSources).map(Number);
export const provinces = data.regions;
export const method =
  "Monthly provincial minimum wage divided by the mean of reported daily traditional-market prices per kg. This assumes the entire wage goes to one food.";
export class InputError extends Error {}

export function region(value) {
  if (typeof value === "string") {
    const name = value.trim().toLowerCase();
    if (name === "jakarta") return "3100";
    for (const [id, label] of Object.entries(provinces)) {
      if (name === id || name === label.toLowerCase()) return id;
    }
  }
  throw new InputError("Choose a province from list_provinces.");
}

function source([sha256, url]) {
  return { url, sha256 };
}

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

export function explore({ province, food, year }) {
  const code = region(province);
  if (!foods.includes(food) || !years.includes(year))
    throw new InputError("Use rice, eggs, chicken, beef or sugar and a year from 2018 to 2025.");
  const trend = years.map((y) => point(code, food, y));
  const selected = trend[years.indexOf(year)];
  const ranking = Object.keys(provinces)
    .map((id) => point(id, food, year))
    .sort((a, b) => b.kg - a.kg || a.code.localeCompare(b.code));
  return { selected, trend, ranking, method };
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
    title: "Subsidized housing mortgages (FLPP)",
    unit: "units",
    source: "BP Tapera",
    format: "CSV",
    method: `Subsidized housing mortgage units disbursed under the FLPP program. ${papua}`,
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

export function yearsFor(question) {
  if (question === "food") return years;
  if (!Object.hasOwn(statistics, question))
    throw new InputError("Use food, investment, fires, layoffs, housing or transfers.");
  return Object.keys(indicators[question].sources).map(Number);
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
  const { series, partial } = indicators[question];
  const { unit } = statistics[question];
  const value = series[code][year];
  const note =
    value === null
      ? question === "housing"
        ? "No subsidized FLPP units were recorded for this province in this year."
        : "The source has no full-year figure for this province."
      : partial.some(([c, y]) => c === code && y === year)
        ? "The source has figures for only three quarters of this year."
        : undefined;
  return {
    code,
    province: provinces[code],
    year,
    value,
    unit,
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

// Ties share a rank. Provinces without a figure have no rank.
export function answer({ question, province, year, food = "rice" }) {
  const code = region(province);
  const available = yearsFor(question);
  if (!available.includes(year) || !foods.includes(food))
    throw new InputError(`Use a year from ${available[0]} to ${available.at(-1)}.`);
  const get = (id, y) =>
    question === "food" ? purchase(id, food, y) : statistic(question, id, y);
  const all = Object.keys(provinces).map((id) => get(id, year));
  const known = all.filter((p) => p.value !== null);
  const place = (p) => ({
    ...p,
    rank: p.value === null ? null : 1 + known.filter((other) => other.value > p.value).length,
    lower: p.value === null ? null : known.filter((other) => other.value < p.value).length,
  });
  return {
    selected: place(get(code, year)),
    trend: available.map((y) => get(code, y)),
    ranking: known.map(place).sort((a, b) => a.rank - b.rank || a.code.localeCompare(b.code)),
    all: all.map(place),
  };
}

export function compare({ x, y, xFood = "rice", yFood = "rice", year }) {
  if (!questions.includes(x) || !questions.includes(y))
    throw new InputError("Use food, investment, fires, layoffs, housing or transfers.");
  const shared = commonYears(x, y);
  if (!shared.includes(year))
    throw new InputError(`Use a shared year from ${shared[0]} to ${shared.at(-1)}.`);
  const left = answer({ question: x, province: "3100", food: xFood, year });
  const right = answer({ question: y, province: "3100", food: yFood, year });
  const leftByCode = new Map(left.all.map((p) => [p.code, p]));
  const rightByCode = new Map(right.all.map((p) => [p.code, p]));
  const points = Object.keys(provinces)
    .sort()
    .map((code) => ({
      code,
      province: provinces[code],
      x: leftByCode.get(code),
      y: rightByCode.get(code),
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
    const available = yearsFor(question);
    const activeYear = available.includes(year) ? year : available.at(-1);
    const result = answer({ question, province: code, food, year: activeYear });
    const prevPoint = result.trend.find((pt) => pt.year === activeYear - 1);
    const prevValue = prevPoint?.value ?? null;
    const currentValue = result.selected.value;
    const pctChange =
      currentValue !== null && prevValue !== null && prevValue !== 0
        ? ((currentValue - prevValue) / prevValue) * 100
        : null;
    return {
      question,
      year: activeYear,
      selected: result.selected,
      coverage: result.ranking.length,
      previous: prevValue,
      pctChange,
      trend: result.trend,
    };
  });
  return { code, province: provinces[code], year, food, items };
}

export function publicTables() {
  const sourceMap = new Map();
  const addSource = (label, format, sha256, url) => {
    if (!sourceMap.has(sha256)) sourceMap.set(sha256, { source_sha256: sha256, label, format, url });
  };

  const provinceRows = Object.entries(provinces)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, name]) => ({ province_code: code, province: name }));

  const foodRows = [];
  for (const code of Object.keys(provinces).sort()) {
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
    for (const year of yearsFor(name)) {
      for (const code of Object.keys(provinces).sort()) {
        const row = statistic(name, code, year);
        for (const s of row.sources) {
          addSource(meta.source, s.format, s.sha256, s.url);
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
    sources: [...sourceMap.values()].sort((a, b) => a.source_sha256.localeCompare(b.source_sha256)),
  };
}
