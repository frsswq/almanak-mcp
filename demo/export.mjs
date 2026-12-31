import { answer, compare, dossier, method, statistics } from "./model.mjs";

export function csvEscape(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function toCsv(columns, rows) {
  const header = columns.map(csvEscape).join(",");
  const body = rows.map((row) => columns.map((col) => csvEscape(row[col])).join(","));
  return `${[header, ...body].join("\n")}\n`;
}

function dedupeSources(list) {
  const seen = new Map();
  for (const item of list) {
    if (!seen.has(item.sha256)) {
      seen.set(item.sha256, {
        label: item.label,
        format: item.format,
        url: item.url,
        sha256: item.sha256,
      });
    }
  }
  return [...seen.values()];
}

export function exportQuestion({ question, province, food = "rice", year }) {
  const result = answer({ question, province, food, year });
  const sorted = [...result.all].sort((a, b) => {
    if (a.rank === null && b.rank === null) return a.code.localeCompare(b.code);
    if (a.rank === null) return 1;
    if (b.rank === null) return -1;
    return a.rank - b.rank || a.code.localeCompare(b.code);
  });

  if (question === "food") {
    const columns = [
      "rank",
      "province_code",
      "province",
      "year",
      "food",
      "kg",
      "monthly_wage_idr",
      "mean_price_idr_per_kg",
      "price_days",
      "wage_source_url",
      "wage_source_sha256",
      "price_source_url",
      "price_source_sha256",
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
    const sources = dedupeSources(sorted.flatMap((p) => p.sources));
    return {
      filename: `almanak-food-${food}-${year}`,
      csv: toCsv(columns, records),
      json: JSON.stringify(
        {
          generated_from: "almanak-explorer",
          query: { question, province: result.selected.code, food, year },
          method,
          selected: records.find((r) => r.province_code === result.selected.code),
          records,
          sources,
        },
        null,
        2,
      ),
    };
  }

  const columns = [
    "rank",
    "province_code",
    "province",
    "year",
    "indicator",
    "value",
    "unit",
    "note",
    "source_label",
    "source_url",
    "source_sha256",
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
    source_label: p.sources.map((s) => s.label).join("; "),
    source_url: p.sources.map((s) => s.url).join("; "),
    source_sha256: p.sources.map((s) => s.sha256).join("; "),
  }));
  const sources = dedupeSources(sorted.flatMap((p) => p.sources));
  return {
    filename: `almanak-${question}-${year}`,
    csv: toCsv(columns, records),
    json: JSON.stringify(
      {
        generated_from: "almanak-explorer",
        query: { question, province: result.selected.code, year },
        method: statistics[question].method,
        selected: records.find((r) => r.province_code === result.selected.code),
        records,
        sources,
      },
      null,
      2,
    ),
  };
}

export function exportComparison({ x, y, xFood = "rice", yFood = "rice", year }) {
  const result = compare({ x, y, xFood, yFood, year });
  const columns = [
    "province_code",
    "province",
    "year",
    "x_indicator",
    "x_value",
    "x_unit",
    "x_rank",
    "x_source_sha256",
    "y_indicator",
    "y_value",
    "y_unit",
    "y_rank",
    "y_source_sha256",
  ];
  const xName = x === "food" ? `food:${xFood}` : x;
  const yName = y === "food" ? `food:${yFood}` : y;
  const records = result.points.map((pt) => ({
    province_code: pt.code,
    province: pt.province,
    year,
    x_indicator: xName,
    x_value: x === "food" && pt.x.value !== null ? Number(pt.x.value.toFixed(2)) : pt.x.value,
    x_unit: pt.x.unit,
    x_rank: pt.x.rank,
    x_source_sha256: pt.x.sources.map((s) => s.sha256).join("; "),
    y_indicator: yName,
    y_value: y === "food" && pt.y.value !== null ? Number(pt.y.value.toFixed(2)) : pt.y.value,
    y_unit: pt.y.unit,
    y_rank: pt.y.rank,
    y_source_sha256: pt.y.sources.map((s) => s.sha256).join("; "),
  }));
  const sources = dedupeSources(
    result.points.flatMap((pt) => [...pt.x.sources, ...pt.y.sources]),
  );
  return {
    filename: `almanak-compare-${x}-vs-${y}-${year}`,
    csv: toCsv(columns, records),
    json: JSON.stringify(
      {
        generated_from: "almanak-explorer",
        query: { x, y, xFood, yFood, year },
        complete_provinces: result.complete,
        records,
        sources,
      },
      null,
      2,
    ),
  };
}

export function exportDossier({ province, compareProvince = "", year, food = "rice" }) {
  const list = [dossier({ province, year, food })];
  if (compareProvince && compareProvince !== province) {
    list.push(dossier({ province: compareProvince, year, food }));
  }
  const columns = [
    "province_code",
    "province",
    "indicator",
    "year",
    "value",
    "unit",
    "rank",
    "coverage",
    "yoy_pct",
    "source_url",
    "source_sha256",
  ];
  const records = list.flatMap((entry) =>
    entry.items.map((item) => ({
      province_code: entry.code,
      province: entry.province,
      indicator: item.question === "food" ? `food:${food}` : item.question,
      year: item.year,
      value:
        item.question === "food" && item.selected.value !== null
          ? Number(item.selected.value.toFixed(2))
          : item.selected.value,
      unit: item.selected.unit,
      rank: item.selected.rank,
      coverage: item.coverage,
      yoy_pct: item.pctChange === null ? null : Number(item.pctChange.toFixed(2)),
      source_url: item.selected.sources.map((s) => s.url).join("; "),
      source_sha256: item.selected.sources.map((s) => s.sha256).join("; "),
    })),
  );
  const sources = dedupeSources(
    list.flatMap((entry) => entry.items.flatMap((item) => item.selected.sources)),
  );
  const suffix = list.map((e) => e.code).join("-vs-");
  return {
    filename: `almanak-provinces-${suffix}-${year}`,
    csv: toCsv(columns, records),
    json: JSON.stringify(
      {
        generated_from: "almanak-explorer",
        query: { province: list[0].code, compareProvince: list[1]?.code ?? null, year, food },
        records,
        sources,
      },
      null,
      2,
    ),
  };
}

export function exportSqlResult({ sql, columns, rows }) {
  const objects = rows.map((row) =>
    Object.fromEntries(columns.map((col, idx) => [col, row[idx] ?? null])),
  );
  return {
    filename: "almanak-sql-result",
    csv: toCsv(columns, objects),
    json: JSON.stringify(
      {
        generated_from: "almanak-explorer-sql",
        sql,
        row_count: rows.length,
        columns,
        records: objects,
      },
      null,
      2,
    ),
  };
}
