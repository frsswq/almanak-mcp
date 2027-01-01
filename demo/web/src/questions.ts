import {
  defaultYear,
  formatFigure,
  formatShort,
  nearestYear,
  parseShareState,
  safeProvince,
  sourceName,
} from "../../meta.mjs";
import type { answer, statistics } from "../../model.mjs";
import {
  commonYears,
  foods,
  groups,
  provinces,
  questions,
  registryQuestions,
  yearsFor,
} from "../../model.mjs";

export { nearestYear } from "../../meta.mjs";

export type Result = ReturnType<typeof answer>;
export interface Source {
  label: string;
  format: string;
  url: string;
  sha256: string;
  measure?: string;
  amount?: number;
}
export const groupSourcesByPublisher = (sources: Source[]) => {
  const grouped = new Map<string, Source[]>();
  const files = new Map(sources.map((item) => [item.sha256, item]));
  for (const item of files.values()) {
    const name = sourceName(item);
    const list = grouped.get(name);
    if (list) {
      list.push(item);
    } else {
      grouped.set(name, [item]);
    }
  }
  return [...grouped.entries()];
};

export type Statistic = Extract<keyof typeof statistics, string>;
export type Question = string;
export type Mode = "map" | "compare" | "sql" | "mcp" | "about";

export const foodTools = ["purchasing_power", "rank_provinces"] as const;
export const statisticTools = [
  "province_statistic",
  "rank_by_statistic",
] as const;
export const tools = [
  ...foodTools,
  ...statisticTools,
  "list_provinces",
] as const;
export type Tool = (typeof tools)[number];
export const clients = [
  "codex",
  "claude",
  "pi",
  "antigravity",
  "cursor",
  "vscode",
  "other",
] as const;
export type Client = (typeof clients)[number];
export const defaultSql = `SELECT p.province,
       round(g.value / 1e6, 1) AS grdp_per_capita_m,
       round(i.value / 1e9, 2) AS investment_usd_b,
       l.value AS layoffs,
       fi.value AS local_revenue_pct,
       f.kg AS rice_kg
FROM provinces p
LEFT JOIN grdp_per_capita g ON p.province_code = g.province_code AND g.year = 2025
LEFT JOIN foreign_investment i ON p.province_code = i.province_code AND i.year = 2025
LEFT JOIN layoffs l ON p.province_code = l.province_code AND l.year = 2025
LEFT JOIN fiscal_independence fi ON p.province_code = fi.province_code AND fi.year = 2025
LEFT JOIN food_purchasing_power f ON p.province_code = f.province_code AND f.year = 2025 AND f.food = 'rice'
ORDER BY grdp_per_capita_m DESC
LIMIT 15;`;

export interface Filters {
  mode: Mode;
  question: Question;
  province: string;
  compareProvince: string;
  food: string;
  year: number;
  x: Question;
  y: Question;
  xFood: string;
  yFood: string;
  scale: "linear" | "log";
  tool: Tool;
  client: Client;
  sql: string;
}

export interface View {
  id: Question;
  group: string;
  featured: boolean;
  tab: string;
  label: string;
  title: string;
  measure: (food: string) => string;
  format: (value: number) => string;
  shortFormat: (value: number) => string;
  unit: (food: string) => string;
  shortEmpty: (year: number) => string;
  example: (place: string, year: number, food: string) => string;
  method: string;
}

export interface OptionGroup {
  id: string;
  label: string;
  items: { value: string; label: string }[];
}

export const rupiah = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "IDR",
  currencyDisplay: "narrowSymbol",
  maximumFractionDigits: 0,
});
const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

const fill = (
  template: string,
  values: { food?: string; place?: string; year?: number }
) =>
  template
    .replaceAll("{food}", values.food ?? "")
    .replaceAll("{Food}", capitalize(values.food ?? ""))
    .replaceAll("{place}", values.place ?? "")
    .replaceAll("{year}", String(values.year ?? ""));

export const views: Record<Question, View> = Object.fromEntries(
  registryQuestions.map((entry) => [
    entry.id,
    {
      id: entry.id,
      group: entry.group,
      featured: Boolean(entry.featured),
      tab: entry.tab,
      label: entry.label,
      title: entry.title,
      measure: (food: string) => fill(entry.measureLabel, { food }),
      format: (value: number) => formatFigure(entry.id, value),
      shortFormat: (value: number) => formatShort(entry.id, value),
      unit: (food: string) => fill(entry.unitPhrase, { food }),
      shortEmpty: (year: number) =>
        fill(entry.shortEmpty ?? "No full-year figure for {year}", { year }),
      example: (place: string, year: number, food: string) =>
        fill(entry.example, { place, year, food }),
      method: entry.method,
    },
  ])
);

export const allQuestions: Question[] = [...questions];
export const tabs: Question[] = registryQuestions
  .filter((entry) => entry.featured)
  .map((entry) => entry.id);

export const workbenchTabs: { id: "compare" | "sql"; label: string }[] = [
  { id: "compare", label: "Compare" },
  { id: "sql", label: "SQL" },
];

export const provinceOptions = Object.entries(provinces)
  .map(([value, label]) => ({ value, label }))
  .toSorted((a, b) => a.label.localeCompare(b.label));

export const foodOptions = foods.map((value) => ({
  value,
  label: capitalize(value),
}));

const groupQuestions = (entries: typeof registryQuestions): OptionGroup[] =>
  groups
    .map(({ id, label }) => ({
      id,
      label,
      items: entries
        .filter((entry) => entry.group === id)
        .map((entry) => ({ value: entry.id, label: entry.label })),
    }))
    .filter((group) => group.items.length > 0);

export const questionGroups = groupQuestions(registryQuestions);
export const statisticGroups = groupQuestions(
  registryQuestions.filter((entry) => entry.kind === "indicator")
);

const includes = <T extends string>(
  list: readonly T[],
  value: string | null
): value is T => (list as readonly (string | null)[]).includes(value);

export const usesFood = (tool: Tool) => includes(foodTools, tool);
export const usesStatistic = (tool: Tool) => includes(statisticTools, tool);

export const yearOptions = (
  filters: Pick<Filters, "mode" | "question" | "tool" | "x" | "y">
) => {
  if (filters.mode === "compare") {
    return commonYears(filters.x, filters.y);
  }
  return filters.mode === "mcp" && !usesStatistic(filters.tool)
    ? yearsFor("food")
    : yearsFor(filters.question);
};

const connectState = (params: URLSearchParams, question: Question) => {
  const tool = params.get("tool");
  const client = params.get("client");
  const fallback: Tool =
    question === "food" ? "purchasing_power" : "province_statistic";
  return {
    tool: includes(tools, tool) ? tool : fallback,
    client: includes(clients, client) ? client : "codex",
  } as const;
};

export const initialFilters = (): Filters => {
  const params = new URLSearchParams(location.search);
  // The Worker reads links with the same function, so titles and cards match the page.
  const shared = parseShareState(params);
  const { province, food, x, y, xFood, yFood } = shared;
  const mode = shared.view as Mode;
  const mapQuestion = shared.question;
  const { tool, client } = connectState(params, mapQuestion);
  const question =
    mode === "mcp" && usesStatistic(tool) && mapQuestion === "food"
      ? "investment"
      : mapQuestion;
  const rawCompare = params.get("compare");
  const defaultCompare = province === "7200" ? "3100" : "7200";
  const compareProvince =
    rawCompare === "none" ? "none" : safeProvince(rawCompare, defaultCompare);
  const scale = params.get("scale") === "log" ? "log" : "linear";
  const available = yearOptions({ mode, question, tool, x, y });
  const fallbackYear = Number(params.get("year")) || defaultYear;
  const year =
    available.length > 0 ? nearestYear(available, fallbackYear) : fallbackYear;
  return {
    mode,
    question,
    province,
    compareProvince,
    food,
    year,
    x,
    y,
    xFood,
    yFood,
    scale,
    tool,
    client,
    sql: params.get("sql") ?? defaultSql,
  };
};

// Longer queries can exceed the URL limit of the server.
const maxSharedSql = 4000;

export const shareUrl = (filters: Filters) => {
  const url = new URL(location.href);
  url.hash = "";
  const params = new URLSearchParams();
  if (filters.mode !== "map") {
    params.set("view", filters.mode);
  }
  if (filters.mode === "compare") {
    params.set("x", filters.x);
    params.set("y", filters.y);
    if (filters.x === "food") {
      params.set("xFood", filters.xFood);
    }
    if (filters.y === "food") {
      params.set("yFood", filters.yFood);
    }
    params.set("province", filters.province);
    params.set("compare", filters.compareProvince);
    params.set("year", String(filters.year));
    if (filters.scale === "log") {
      params.set("scale", "log");
    }
  } else if (filters.mode !== "about") {
    params.set("question", filters.question);
    params.set("province", filters.province);
    if (filters.question === "food") {
      params.set("food", filters.food);
    }
    params.set("year", String(filters.year));
    if (filters.mode === "mcp") {
      params.set("tool", filters.tool);
      params.set("client", filters.client);
      if (usesFood(filters.tool)) {
        params.set("food", filters.food);
      }
    } else if (
      filters.mode === "sql" &&
      filters.sql !== defaultSql &&
      filters.sql.length <= maxSharedSql
    ) {
      params.set("sql", filters.sql);
    }
  }
  url.search = params.toString();
  return url.href;
};

export const cardUrl = (filters: Filters) => {
  const shared = new URL(shareUrl(filters));
  shared.pathname = "/card.svg";
  return shared.href;
};

export const downloadBundle = (
  bundle: { filename: string; csv: string; json: string },
  format: "csv" | "json"
) => {
  const mimeType =
    format === "csv"
      ? "text/csv;charset=utf-8"
      : "application/json;charset=utf-8";
  const blob = new Blob([bundle[format]], { type: mimeType });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = `${bundle.filename}.${format}`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
};
