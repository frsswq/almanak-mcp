import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Plug,
} from "lucide-react";
import { useId, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";

import { explore, foods, provinces, region, years } from "../../model.mjs";

const repository = "https://github.com/frsswq/almanak-mcp";
const endpoint = `${location.origin}/mcp`;
const provinceOptions = Object.entries(provinces)
  .map(([value, label]) => ({ value, label }))
  .toSorted((a, b) => a.label.localeCompare(b.label));
const foodOptions = foods.map((value) => ({
  value,
  label: value.charAt(0).toUpperCase() + value.slice(1),
}));
const yearOptions = years
  .toReversed()
  .map((y) => ({ value: String(y), label: String(y) }));
const amount = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 1,
  minimumFractionDigits: 1,
});
const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});
interface Filters {
  province: string;
  food: string;
  year: number;
}
type Result = ReturnType<typeof explore>;
declare module "react" {
  interface CSSProperties {
    "--length"?: string;
  }
}
type Change = (next: Partial<Filters>) => void;

const initialFilters = (): Filters => {
  const params = new URLSearchParams(location.search);
  const food = params.get("food") ?? "rice";
  const year = Number(params.get("year"));
  let province = "3100";
  try {
    province = region(params.get("province") ?? province);
  } catch {
    province = "3100";
  }
  return {
    province,
    food: foods.includes(food) ? food : "rice",
    year: years.includes(year) ? year : 2025,
  };
};

const shareUrl = ({ province, food, year }: Filters) => {
  const url = new URL("/", location.origin);
  url.search = new URLSearchParams({
    province,
    food,
    year: String(year),
  }).toString();
  return url.href;
};

const CopyButton = ({ text, label }: { text: string; label: string }) => {
  const [manual, setManual] = useState(false);
  const [copied, setCopied] = useState(false);
  const Icon = copied ? Check : Copy;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setManual(true);
    }
  };
  if (manual) {
    return (
      <a href={text} className="min-w-0 text-xs break-all underline">
        {text}
      </a>
    );
  }
  return (
    <Button
      variant="outline"
      onClick={copy}
      disabled={copied}
      aria-live="polite"
    >
      <Icon data-icon="inline-start" />
      {copied ? "Copied" : label}
    </Button>
  );
};

const Header = ({ selected, ranking }: Result) => {
  const other = ranking[0].code === selected.code ? ranking[1] : ranking[0];
  return (
    <header className="bg-card border-b">
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 md:px-7">
        <a
          href="/"
          className="flex items-center gap-2 text-xl font-semibold tracking-tight"
        >
          <img src="/mark.svg" alt="" width="26" height="26" />
          Almanak
        </a>
        <div className="flex items-center gap-1 sm:gap-4">
          <Button
            variant="ghost"
            render={<a aria-label="GitHub" href={repository} />}
          >
            GitHub
            <ArrowUpRight data-icon="inline-end" className="hidden sm:inline" />
          </Button>
          <Dialog>
            <DialogTrigger render={<Button />}>
              <Plug data-icon="inline-start" className="hidden sm:inline" />
              Connect MCP
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Connect your AI assistant</DialogTitle>
                <DialogDescription>
                  Add this URL as a Streamable HTTP MCP server. The public
                  sample needs no account or token.
                </DialogDescription>
              </DialogHeader>
              <div className="bg-muted flex flex-wrap items-center justify-between gap-2 rounded-lg p-3">
                <code className="text-xs break-all">{endpoint}</code>
                <CopyButton text={endpoint} label="Copy" />
              </div>
              <p className="text-sm font-medium">Try asking</p>
              <blockquote className="border-chart-1 border-l-2 pl-4 text-sm">
                How many kilograms of {selected.food} could a monthly minimum
                wage buy in {selected.province} in {selected.year}? Compare it
                with {other.province} and cite both sources.
              </blockquote>
              <a
                className="text-sm underline underline-offset-4"
                href={`${repository}#use-the-indonesian-data`}
              >
                Request access to the full dataset
              </a>
            </DialogContent>
          </Dialog>
        </div>
      </nav>
    </header>
  );
};

const Picker = ({
  label,
  value,
  items,
  change,
}: {
  label: string;
  value: string;
  items: typeof provinceOptions;
  change: (value: string) => void;
}) => {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        items={items}
        value={value}
        onValueChange={(next) => {
          if (next) {
            change(next);
          }
        }}
      >
        <SelectTrigger id={id} aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
};

const Trend = ({ data, change }: { data: Result; change: Change }) => {
  const { selected: p, trend } = data;
  const max = Math.max(...trend.map((t) => t.kg));
  const prev = trend.find((t) => t.year === p.year - 1);
  const pct = prev ? (p.kg / prev.kg - 1) * 100 : 0;
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>
          <h2>
            {p.province} · {p.year}
          </h2>
        </CardTitle>
        <CardAction>
          <Button
            size="sm"
            variant="link"
            render={<a aria-label="Sources" href="#sources" />}
          >
            Sources ↓
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        <div aria-live="polite" className="flex flex-wrap items-center gap-3">
          <span className="text-5xl font-medium tracking-tighter sm:text-6xl">
            {amount.format(p.kg)}{" "}
            <span className="text-2xl tracking-tight">kg</span>
          </span>
          {prev && (
            <Badge variant={pct < 0 ? "destructive" : "secondary"}>
              {pct > 0 ? "+" : ""}
              {amount.format(pct)}% vs {prev.year}
            </Badge>
          )}
        </div>
        <p className="text-muted-foreground mt-2">
          of {p.food} at the average traditional market price.
        </p>
        <div className="plot">
          {trend.map((point) => (
            <button
              type="button"
              key={point.year}
              aria-label={`${point.year}, ${amount.format(point.kg)} kilograms`}
              aria-pressed={point.year === p.year}
              onClick={() => change({ year: point.year })}
            >
              <span
                className="bar"
                style={{ "--length": `${(point.kg / max) * 80}%` }}
              >
                <span>{amount.format(point.kg)}</span>
              </span>
              <span>{point.year}</span>
            </button>
          ))}
        </div>
      </CardContent>
      <CardFooter>
        <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-6">
          <div>
            <p className="text-muted-foreground text-xs">
              Monthly minimum wage
            </p>
            <strong className="text-base font-medium sm:text-xl">
              {rupiah.format(p.monthly_wage_idr)}
            </strong>
          </div>
          <span className="text-muted-foreground text-xl">÷</span>
          <div>
            <p className="text-muted-foreground text-xs">
              Average {p.food === "eggs" ? "egg" : p.food} price
            </p>
            <strong className="text-base font-medium sm:text-xl">
              {rupiah.format(p.mean_price_idr_per_kg)} / kg
            </strong>
          </div>
        </div>
      </CardFooter>
    </Card>
  );
};

const Ranking = ({ data, change }: { data: Result; change: Change }) => {
  const { selected, ranking } = data;
  const [expanded, setExpanded] = useState(false);
  const place = ranking.findIndex((r) => r.code === selected.code);
  const Arrow = expanded ? ChevronUp : ChevronDown;
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>
          <h2>Province ranking</h2>
        </CardTitle>
        <CardDescription>
          Kilograms of {selected.food} per monthly wage in {selected.year}
        </CardDescription>
      </CardHeader>
      <CardContent id="ranking" className="flex-1">
        {ranking.map(
          (r, i) =>
            (expanded || i < 6 || i === place || (place < 7 && i === 6)) && (
              <button
                type="button"
                key={r.code}
                className="rank"
                aria-pressed={i === place}
                onClick={() => change({ province: r.code })}
              >
                <span className="text-muted-foreground text-xs">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span>
                  {r.province}
                  <span
                    className="strip"
                    style={{ "--length": `${(r.kg / ranking[0].kg) * 100}%` }}
                  />
                </span>
                <span>{amount.format(r.kg)}</span>
              </button>
            )
        )}
      </CardContent>
      <CardFooter className="justify-center lg:min-h-[4.875rem]">
        <Button
          variant="ghost"
          aria-expanded={expanded}
          aria-controls="ranking"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show fewer provinces" : "Show all 34 provinces"}
          <Arrow data-icon="inline-end" />
        </Button>
      </CardFooter>
    </Card>
  );
};

const Sources = ({ selected: p }: Result) => {
  const { kemnaker, bank_indonesia: bank } = p.sources;
  return (
    <section id="sources" className="flex scroll-mt-6 flex-col gap-3 pt-3">
      <h2 className="text-xl font-medium tracking-tight">
        Check the calculation
      </h2>
      <p className="text-muted-foreground max-w-3xl text-sm leading-relaxed">
        We divided the monthly minimum wage by the mean of {p.days} daily{" "}
        {p.food === "eggs" ? "egg" : p.food} prices reported in {p.province} in{" "}
        {p.year}. We used unrounded values for the calculation. This assumes the
        entire wage goes to one food.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <a
          className="source"
          href={kemnaker.url}
          target="_blank"
          rel="noopener"
        >
          <span>Ministry of Manpower</span>
          {p.year} minimum wage · XLSX
          <ArrowUpRight />
        </a>
        <a className="source" href={bank.url} target="_blank" rel="noopener">
          <span>Bank Indonesia · PIHPS</span>
          {p.province} prices, {p.year} · JSON
          <ArrowUpRight />
        </a>
      </div>
      <Collapsible>
        <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>
          Source hashes and coverage
          <ChevronDown data-icon="inline-end" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="text-muted-foreground grid gap-2 text-sm">
            <p>
              Each SHA-256 hash identifies the file used for this snapshot. A
              publisher can revise the file at the same URL.
            </p>
            <p>
              Wage workbook{" "}
              <code className="block break-all">{kemnaker.sha256}</code>
            </p>
            <p>
              Price records{" "}
              <code className="block break-all">{bank.sha256}</code>
            </p>
            <p>
              The sample covers 34 provinces with data from 2018 through 2025.
              It excludes four newer provinces. Boundary changes can affect
              comparisons over time.
            </p>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
};

export const App = () => {
  const [filters, setFilters] = useState(initialFilters);
  const data = explore(filters);
  const change = (next: Partial<Filters>) => {
    const updated = { ...filters, ...next };
    history.replaceState(null, "", shareUrl(updated));
    setFilters(updated);
  };
  return (
    <>
      <Header {...data} />
      <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8 sm:py-11 md:px-7">
        <section className="flex flex-col gap-3">
          <p className="text-muted-foreground flex items-center gap-2 font-mono text-xs font-medium tracking-widest uppercase">
            <span className="flag" />
            Indonesia / 2018 - 2025
          </p>
          <h1 className="text-4xl font-semibold tracking-tighter text-balance sm:text-5xl lg:text-6xl">
            What can a minimum wage buy?
          </h1>
          <p className="text-muted-foreground">
            Compare one month’s minimum wage with food prices in 34 Indonesian
            provinces.
          </p>
        </section>
        <div className="controls">
          <FieldGroup>
            <Picker
              label="Province"
              items={provinceOptions}
              value={filters.province}
              change={(province) => change({ province })}
            />
            <Picker
              label="Food"
              items={foodOptions}
              value={filters.food}
              change={(food) => change({ food })}
            />
            <Picker
              label="Year"
              items={yearOptions}
              value={String(filters.year)}
              change={(year) => change({ year: Number(year) })}
            />
          </FieldGroup>
          <CopyButton label="Copy link" text={shareUrl(filters)} />
        </div>
        <div className="grid gap-5 tabular-nums has-aria-expanded:items-start lg:grid-cols-[1.7fr_1fr]">
          <Trend data={data} change={change} />
          <Ranking data={data} change={change} />
        </div>
        <Sources {...data} />
        <Separator />
        <footer className="text-muted-foreground flex flex-wrap items-center justify-between gap-3 text-sm">
          <span>
            Built by{" "}
            <a
              className="underline underline-offset-4"
              href="https://farissaifuddin.com"
            >
              Faris Saifuddin Wafiq
            </a>
          </span>
          <a
            className="inline-flex items-center gap-1 underline underline-offset-4"
            href={`${repository}/blob/main/docs/demo.md`}
          >
            How it works <ArrowUpRight className="size-4" />
          </a>
        </footer>
      </main>
    </>
  );
};
