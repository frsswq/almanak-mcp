import type { answer } from "../../model.mjs";
import { method, statistics } from "../../model.mjs";

export type Result = ReturnType<typeof answer>;
export interface Source {
  label: string;
  format: string;
  url: string;
  sha256: string;
  measure?: string;
  amount?: number;
}
export type Question = "food" | keyof typeof statistics;
interface View {
  tab: string;
  title: string;
  format: (value: number) => string;
  unit: (food: string) => string;
  example: (place: string, year: number, food: string) => string;
  method: string;
}

const kilograms = new Intl.NumberFormat("en-US", {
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
    return `$${kilograms.format(value / 1e9)}B`;
  }
  return value > 0 && value < 500_000
    ? "<$1M"
    : `$${whole.format(value / 1e6)}M`;
};

export const views: Record<Question, View> = {
  food: {
    tab: "Food",
    title: "How much food does a monthly minimum wage buy?",
    format: (value) => kilograms.format(value),
    unit: (food) => `kg of ${food}`,
    example: (place, year, food) =>
      `How many kilograms of ${food} could I buy with one month’s minimum wage in ${place} in ${year}?`,
    method,
  },
  investment: {
    tab: "Investment",
    title: "Which provinces attract foreign investment?",
    format: dollars,
    unit: () => "in foreign investment",
    example: (place, year) =>
      `How much foreign investment did ${place} receive in ${year}, and how has it changed?`,
    method: statistics.investment.method,
  },
  fires: {
    tab: "Fires",
    title: "Where do forest and land fires burn the most?",
    format: (value) => whole.format(value),
    unit: () => "hectares burned",
    example: (place, year) =>
      `How much land burned in ${place} in ${year}, and which year was the worst?`,
    method: statistics.fires.method,
  },
  layoffs: {
    tab: "Layoffs",
    title: "Where do the most workers lose their jobs?",
    format: (value) => whole.format(value),
    unit: () => "workers laid off",
    example: (place, year) =>
      `How many workers were laid off in ${place} in ${year}?`,
    method: statistics.layoffs.method,
  },
};
export const tabs: Question[] = ["food", "investment", "fires", "layoffs"];
export const isQuestion = (value: string | null): value is Question =>
  (tabs as (string | null)[]).includes(value);
