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
