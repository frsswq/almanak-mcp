import { answer, compare, dossier, method, region, statistics } from "./model.mjs";

export function csvEscape(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(columns, rows) {
  const header = columns.map(csvEscape).join(",");
  const body = rows.map((row) => columns.map((col) => csvEscape(row[col])).join(","));
  return `${[header, ...body].join("\n")}\n`;
}

function dedupeSources(list) {
  const seen = new Map();
  for (const { label, format, url, sha256 } of list) {
    if (!seen.has(sha256)) seen.set(sha256, { label, format, url, sha256 });
  }
  return [...seen.values()];
}

const joinSources = (sources, key) => sources.map((s) => s[key]).join("; ");
const roundFood = (question, value) =>
  question === "food" && value !== null ? Number(value.toFixed(2)) : value;

const pack = (filename, columns, records, sources, payload) => ({
  filename,
  csv: toCsv(columns, records),
  json: JSON.stringify(
    { generated_from: "almanak-explorer", ...payload, records, sources: dedupeSources(sources) },
    null,
    2,
  ),
});

export function exportQuestion({ question, province, food = "rice", year }) {
  const result = answer({ question, province, food, year });
  const sorted = [...result.all].sort((a, b) =>
    a.rank === b.rank
      ? a.code.localeCompare(b.code)
      : a.rank === null
        ? 1
        : b.rank === null
          ? -1
          : a.rank - b.rank,
  );
  const sources = sorted.flatMap((p) => p.sources);
  if (question === "food") {
    const columns = [
      "rank", "province_code", "province", "year", "food", "kg",
      "monthly_wage_idr", "mean_price_idr_per_kg", "price_days",
      "wage_source_url", "wage_source_sha256", "price_source_url", "price_source_sha256",
    ];
    const records = sorted.map((p) => ({
      rank: p.rank,
      province_code: p.code,
      province: p.province,
      year: p.year,
      food,
      kg: Number(p.value.toFixed(2)),
      monthly_wage_idr: p.monthly_wage_idr,
      mean_price_idr_per_kg: Number(p.mean_price_idr_per_kg.toFixed(2)),
      price_days: p.days,
      wage_source_url: p.sources[0].url,
      wage_source_sha256: p.sources[0].sha256,
      price_source_url: p.sources[1].url,
      price_source_sha256: p.sources[1].sha256,
    }));
    return pack(`almanak-food-${food}-${year}`, columns, records, sources, {
      query: { question, province: result.selected.code, food, year },
      method,
      selected: records.find((r) => r.province_code === result.selected.code),
    });
  }
  const columns = [
    "rank", "province_code", "province", "year", "indicator",
    "value", "unit", "note", "source_label", "source_url", "source_sha256",
  ];
  const records = sorted.map((p) => ({
    rank: p.rank,
    province_code: p.code,
    province: p.province,
    year: p.year,
    indicator: question,
    value: p.value,
    unit: p.unit,
    note: p.note ?? "",
    source_label: joinSources(p.sources, "label"),
    source_url: joinSources(p.sources, "url"),
    source_sha256: joinSources(p.sources, "sha256"),
  }));
  return pack(`almanak-${question}-${year}`, columns, records, sources, {
    query: { question, province: result.selected.code, year },
    method: statistics[question].method,
    selected: records.find((r) => r.province_code === result.selected.code),
  });
}

export function exportComparison({ x, y, xFood = "rice", yFood = "rice", year }) {
  const result = compare({ x, y, xFood, yFood, year });
  const columns = [
    "province_code", "province", "year",
    "x_indicator", "x_value", "x_unit", "x_rank", "x_source_sha256",
    "y_indicator", "y_value", "y_unit", "y_rank", "y_source_sha256",
  ];
  const xName = x === "food" ? `food:${xFood}` : x;
  const yName = y === "food" ? `food:${yFood}` : y;
  const records = result.points.map((pt) => ({
    province_code: pt.code,
    province: pt.province,
    year,
    x_indicator: xName,
    x_value: roundFood(x, pt.x.value),
    x_unit: pt.x.unit,
    x_rank: pt.x.rank,
    x_source_sha256: joinSources(pt.x.sources, "sha256"),
    y_indicator: yName,
    y_value: roundFood(y, pt.y.value),
    y_unit: pt.y.unit,
    y_rank: pt.y.rank,
    y_source_sha256: joinSources(pt.y.sources, "sha256"),
  }));
  return pack(
    `almanak-compare-${x}-vs-${y}-${year}`,
    columns,
    records,
    result.points.flatMap((pt) => [...pt.x.sources, ...pt.y.sources]),
    { query: { x, y, xFood, yFood, year }, complete_provinces: result.complete },
  );
}

export function exportDossier({ province, compareProvince = "", year, food = "rice" }) {
  const first = dossier({ province, year, food });
  const list = [first];
  if (compareProvince && region(compareProvince) !== first.code) {
    list.push(dossier({ province: compareProvince, year, food }));
  }
  const columns = [
    "province_code", "province", "indicator", "year", "value", "unit",
    "rank", "coverage", "yoy_pct", "source_url", "source_sha256",
  ];
  const records = list.flatMap((entry) =>
    entry.items.map((item) => ({
      province_code: entry.code,
      province: entry.province,
      indicator: item.question === "food" ? `food:${food}` : item.question,
      year: item.year,
      value: roundFood(item.question, item.selected.value),
      unit: item.selected.unit,
      rank: item.selected.rank,
      coverage: item.coverage,
      yoy_pct: item.pctChange === null ? null : Number(item.pctChange.toFixed(2)),
      source_url: joinSources(item.selected.sources, "url"),
      source_sha256: joinSources(item.selected.sources, "sha256"),
    })),
  );
  return pack(
    `almanak-provinces-${list.map((e) => e.code).join("-vs-")}-${year}`,
    columns,
    records,
    list.flatMap((entry) => entry.items.flatMap((item) => item.selected.sources)),
    { query: { province: first.code, compareProvince: list[1]?.code ?? null, year, food } },
  );
}

// DuckDB and SQLite allow two columns with one name, but a JSON object does not.
function uniqueNames(columns) {
  const names = new Set();
  for (const column of columns) {
    let name = column;
    for (let i = 1; names.has(name) || (i > 1 && columns.includes(name)); i++)
      name = `${column}_${i}`;
    names.add(name);
  }
  return [...names];
}

export function exportSqlResult({ sql, columns, rows }) {
  const names = uniqueNames(columns);
  const records = rows.map((row) =>
    Object.fromEntries(names.map((name, idx) => [name, row[idx] ?? null])),
  );
  const csvRows = rows.map((row) => columns.map((_, idx) => csvEscape(row[idx])).join(","));
  return {
    filename: "almanak-sql-result",
    csv: `${[columns.map(csvEscape).join(","), ...csvRows].join("\n")}\n`,
    json: JSON.stringify(
      { generated_from: "almanak-explorer-sql", sql, row_count: rows.length, columns: names, records },
      // SQLite returns integers above 2^53 as BigInt. Text keeps every digit.
      (_, value) => (typeof value === "bigint" ? String(value) : value),
      2,
    ),
  };
}
