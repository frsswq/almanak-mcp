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
}

interface View {
  tab: string;
  label: string;
  title: string;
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
const compactWhole = (value: number) => {
  if (value >= 1_000_000) {
    return `${oneDecimal.format(value / 1e6)}M`;
  }
  if (value >= 10_000) {
    return `${whole.format(value / 1000)}k`;
  }
  return whole.format(value);
};

export const views: Record<Question, View> = {
  food: {
    tab: "Food",
    label: "Food purchasing power",
    title: "How much food does a monthly minimum wage buy?",
    format: (value) => oneDecimal.format(value),
    shortFormat: (value) => `${whole.format(value)} kg`,
    unit: (food) => `kg of ${food}`,
    example: (place, year, food) =>
      `How many kilograms of ${food} could one month’s minimum wage buy in ${place} in ${year}?`,
    method,
  },
  investment: {
    tab: "Investment",
    label: "Foreign investment",
    title: "Which provinces attract foreign investment?",
    format: dollars,
    shortFormat: dollars,
    unit: () => "in foreign investment",
    example: (place, year) =>
      `How much foreign investment did ${place} receive in ${year}, and how has it changed?`,
    method: statistics.investment.method,
  },
  fires: {
    tab: "Fires",
    label: "Forest & land fires",
    title: "Where do forest and land fires burn the most?",
    format: (value) => whole.format(value),
    shortFormat: compactWhole,
    unit: () => "hectares burned",
    example: (place, year) =>
      `How much land burned in ${place} in ${year}, and which year was the worst?`,
    method: statistics.fires.method,
  },
  layoffs: {
    tab: "Layoffs",
    label: "Recorded layoffs",
    title: "Where do the most workers lose their jobs?",
    format: (value) => whole.format(value),
    shortFormat: compactWhole,
    unit: () => "workers laid off",
    example: (place, year) =>
      `How many workers were laid off in ${place} in ${year}?`,
    method: statistics.layoffs.method,
  },
  housing: {
    tab: "Housing",
    label: "Subsidized housing",
    title: "Where are subsidized FLPP homes built?",
    format: (value) => whole.format(value),
    shortFormat: compactWhole,
    unit: () => "subsidized units",
    example: (place, year) =>
      `How many FLPP subsidized housing units were disbursed in ${place} in ${year}?`,
    method: statistics.housing.method,
  },
  transfers: {
    tab: "Transfers",
    label: "Fiscal transfers",
    title: "How much central funding reaches each province?",
    format: rupiahTrillion,
    shortFormat: rupiahTrillion,
    unit: () => "in central fiscal transfers",
    example: (place, year) =>
      `How much central fiscal transfer funding (TKDD) did ${place} receive in ${year}?`,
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
export const workbenchTabs: { id: Exclude<Mode, "map">; label: string }[] = [
  { id: "compare", label: "Compare" },
  { id: "sql", label: "SQL" },
  { id: "mcp", label: "MCP" },
];

export const isQuestion = (value: string | null): value is Question =>
  (tabs as (string | null)[]).includes(value);

export const provinceOptions = Object.entries(provinces)
  .map(([value, label]) => ({ value, label }))
  .toSorted((a, b) => a.label.localeCompare(b.label));

export const foodOptions = foods.map((value) => ({
  value,
  label: value.charAt(0).toUpperCase() + value.slice(1),
}));

export const questionOptions = tabs.map((value) => ({
  value,
  label: views[value].label,
}));

export const nearestYear = (available: number[], year: number) =>
  available.includes(year) ? year : (available.at(-1) ?? year);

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

export const initialFilters = (): Filters => {
  const params = new URLSearchParams(location.search);
  const rawView = params.get("view");
  const mode: Mode =
    rawView === "compare" || rawView === "sql" || rawView === "mcp"
      ? rawView
      : "map";
  const rawQ = params.get("question");
  const question: Question = isQuestion(rawQ) ? rawQ : "food";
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
  const available = mode === "compare" ? commonYears(x, y) : yearsFor(question);
  const year = nearestYear(available, Number(params.get("year")));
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
  };
};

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
    if (filters.compareProvince !== "none") {
      params.set("compare", filters.compareProvince);
    }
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

export const shortHash = (sha256: string) => sha256.slice(0, 12);
