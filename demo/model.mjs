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
};
export const questions = ["food", ...Object.keys(statistics)];

export function yearsFor(question) {
  if (question === "food") return years;
  if (!Object.hasOwn(statistics, question))
    throw new InputError("Use food, investment, fires or layoffs.");
  return Object.keys(indicators[question].sources).map(Number);
}

function statistic(question, code, year) {
  const { sources, series, partial } = indicators[question];
  const { source: label, format, unit } = statistics[question];
  const value = series[code][year];
  const note =
    value === null
      ? "The source has no full-year figure for this province."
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
    sources: [{ label, format, ...source(sources[year]) }],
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
  };
}
