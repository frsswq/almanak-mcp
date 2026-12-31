import type { answer } from "../../model.mjs";
import {
  commonYears,
  foods,
  method,
  provinces,
  region,
  statistics,
  yearsFor,
} from "../../model.mjs";

export type Result = ReturnType<typeof answer>;
export interface Source {
  label: string;
  format: string;
  url: string;
  sha256: string;
  measure?: string;
  amount?: number;
}
export type Statistic = keyof typeof statistics;
export type Question = "food" | Statistic;
export type Mode = "map" | "compare" | "sql" | "mcp";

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
       round(i.value / 1e9, 2) AS investment_usd_b,
       l.value AS layoffs,
       h.value AS home_loans,
       round(t.value / 1e12, 2) AS transfers_idr_t,
       f.kg AS rice_kg
FROM provinces p
LEFT JOIN foreign_investment i ON p.province_code = i.province_code AND i.year = 2025
LEFT JOIN layoffs l ON p.province_code = l.province_code AND l.year = 2025
LEFT JOIN subsidized_housing h ON p.province_code = h.province_code AND h.year = 2025
LEFT JOIN fiscal_transfers t ON p.province_code = t.province_code AND t.year = 2025
LEFT JOIN food_purchasing_power f ON p.province_code = f.province_code AND f.year = 2025 AND f.food = 'rice'
ORDER BY investment_usd_b DESC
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

interface View {
  tab: string;
  label: string;
  title: string;
  measure: (food: string) => string;
  format: (value: number) => string;
  shortFormat: (value: number) => string;
  unit: (food: string) => string;
  example: (place: string, year: number, food: string) => string;
  method: string;
}

const oneDecimal = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 1,
  minimumFractionDigits: 1,
});
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
export const rupiah = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "IDR",
  currencyDisplay: "narrowSymbol",
  maximumFractionDigits: 0,
});
const dollars = (value: number) => {
  if (value >= 999_500_000) {
    return `$${oneDecimal.format(value / 1e9)}B`;
  }
  return value > 0 && value < 500_000
    ? "<$1M"
    : `$${whole.format(value / 1e6)}M`;
};
const rupiahTrillion = (value: number) => {
  if (value >= 999_500_000_000) {
    return `Rp ${oneDecimal.format(value / 1e12)}T`;
  }
  return `Rp ${whole.format(value / 1e9)}B`;
};
const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

export const views: Record<Question, View> = {
  food: {
    tab: "Food",
    label: "Food purchasing power",
    title: "How much food does a monthly minimum wage buy?",
    measure: (food) => `${capitalize(food)} per monthly wage (kg)`,
    format: (value) => oneDecimal.format(value),
    shortFormat: (value) => compact.format(value),
    unit: (food) => `kg of ${food}`,
    example: (place, year, food) =>
      `How many kilograms of ${food} could one month’s minimum wage buy in ${place} in ${year}?`,
    method,
  },
  investment: {
    tab: "Investment",
    label: "Foreign investment",
    title: "Which provinces attract foreign investment?",
    measure: () => "Foreign investment",
    format: dollars,
    shortFormat: (value) => `$${compact.format(value)}`,
    unit: () => "in foreign investment",
    example: (place, year) =>
      `How much foreign investment did ${place} receive in ${year}, and how has it changed?`,
    method: statistics.investment.method,
  },
  fires: {
    tab: "Fires",
    label: "Forest & land fires",
    title: "Where do forest and land fires burn the most?",
    measure: () => "Forest & land fires (hectares)",
    format: (value) => whole.format(value),
    shortFormat: (value) => compact.format(value),
    unit: () => "hectares burned",
    example: (place, year) =>
      `How much land burned in ${place} in ${year}, and which year was the worst?`,
    method: statistics.fires.method,
  },
  layoffs: {
    tab: "Layoffs",
    label: "Recorded layoffs",
    title: "Where do the most workers lose their jobs?",
    measure: () => "Recorded layoffs",
    format: (value) => whole.format(value),
    shortFormat: (value) => compact.format(value),
    unit: () => "workers laid off",
    example: (place, year) =>
      `How many workers were laid off in ${place} in ${year}?`,
    method: statistics.layoffs.method,
  },
  housing: {
    tab: "Housing",
    label: "Subsidized home loans",
    title: "Where do the most subsidized home loans go?",
    measure: () => "Subsidized home loans",
    format: (value) => whole.format(value),
    shortFormat: (value) => compact.format(value),
    unit: () => "subsidized home loans",
    example: (place, year) =>
      `How many subsidized home loans were paid out in ${place} in ${year}?`,
    method: statistics.housing.method,
  },
  transfers: {
    tab: "Transfers",
    label: "Fiscal transfers",
    title: "How much central funding reaches each province?",
    measure: () => "Fiscal transfers",
    format: rupiahTrillion,
    shortFormat: (value) => `Rp ${compact.format(value)}`,
    unit: () => "in fiscal transfers",
    example: (place, year) =>
      `How much did ${place} receive in fiscal transfers from the central government in ${year}?`,
    method: statistics.transfers.method,
  },
};

export const tabs: Question[] = [
  "food",
  "investment",
  "fires",
  "layoffs",
  "housing",
  "transfers",
];
export const workbenchTabs: { id: "compare" | "sql"; label: string }[] = [
  { id: "compare", label: "Compare" },
  { id: "sql", label: "SQL" },
];

export const isQuestion = (value: string | null): value is Question =>
  (tabs as (string | null)[]).includes(value);

// Labels of split sources end in a file number, for example "(1/4)".
export const sourceName = ({ label }: Source) =>
  label.replace(/ \(\d+\/\d+\)$/u, "");

export const provinceOptions = Object.entries(provinces)
  .map(([value, label]) => ({ value, label }))
  .toSorted((a, b) => a.label.localeCompare(b.label));

export const foodOptions = foods.map((value) => ({
  value,
  label: capitalize(value),
}));

export const questionOptions = tabs.map((value) => ({
  value,
  label: views[value].label,
}));

export const nearestYear = (available: number[], year: number) =>
  available.includes(year) ? year : (available.at(-1) ?? year);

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

const safeRegion = (raw: string | null, fallback: string) => {
  if (!raw) {
    return fallback;
  }
  try {
    return region(raw);
  } catch {
    return fallback;
  }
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
  const rawView = params.get("view");
  const mode: Mode =
    rawView === "compare" || rawView === "sql" || rawView === "mcp"
      ? rawView
      : "map";
  const rawQ = params.get("question");
  const mapQuestion: Question = isQuestion(rawQ) ? rawQ : "food";
  const { tool, client } = connectState(params, mapQuestion);
  const question =
    mode === "mcp" && usesStatistic(tool) && mapQuestion === "food"
      ? "investment"
      : mapQuestion;
  const rawFood = params.get("food") ?? "rice";
  const food = foods.includes(rawFood) ? rawFood : "rice";
  const province = safeRegion(params.get("province"), "3100");
  const rawCompare = params.get("compare");
  const defaultCompare = province === "7200" ? "3100" : "7200";
  const compareProvince =
    rawCompare === "none" ? "none" : safeRegion(rawCompare, defaultCompare);
  const rawX = params.get("x");
  const rawY = params.get("y");
  const x: Question = isQuestion(rawX) ? rawX : "investment";
  const y: Question = isQuestion(rawY) ? rawY : "layoffs";
  const rawXFood = params.get("xFood") ?? food;
  const rawYFood = params.get("yFood") ?? "rice";
  const xFood = foods.includes(rawXFood) ? rawXFood : food;
  const yFood = foods.includes(rawYFood) ? rawYFood : "rice";
  const scale = params.get("scale") === "log" ? "log" : "linear";
  const year = nearestYear(
    yearOptions({ mode, question, tool, x, y }),
    Number(params.get("year"))
  );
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
  if (filters.mode === "map") {
    params.set("question", filters.question);
    params.set("province", filters.province);
    if (filters.question === "food") {
      params.set("food", filters.food);
    }
    params.set("year", String(filters.year));
  } else if (filters.mode === "compare") {
    params.set("view", "compare");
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
  } else {
    params.set("view", filters.mode);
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

export const downloadFile = (
  filename: string,
  content: string,
  mimeType: string
) => {
  const blob = new Blob([content], { type: mimeType });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
};
