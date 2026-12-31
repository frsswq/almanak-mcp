import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Link2,
} from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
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
const rupiah = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "IDR",
  currencyDisplay: "narrowSymbol",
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
  const url = new URL(location.href);
  url.hash = "";
  url.search = new URLSearchParams({
    province,
    food,
    year: String(year),
  }).toString();
  return url.href;
};

const CopyButton = ({
  text,
  label,
  icon: Action = Copy,
}: {
  text: string;
  label: string;
  icon?: typeof Copy;
}) => {
  const [status, setStatus] = useState<"ready" | "copied" | "manual">("ready");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
      setTimeout(() => setStatus("ready"), 1500);
    } catch {
      setStatus("manual");
    }
  };
  if (status === "manual") {
    return (
      <input
        aria-label={label}
        className="h-10 w-full min-w-0 rounded-md border px-2 text-sm"
        readOnly
        value={text}
        ref={(element) => element?.select()}
      />
    );
  }
  const copied = status === "copied";
  const Icon = copied ? Check : Action;
  return (
    <Button
      variant="ghost"
      onClick={copy}
      aria-label={copied ? "Copied" : label}
      title={copied ? "Copied" : label}
      size="icon-lg"
    >
      <Icon />
    </Button>
  );
};

const Header = ({ selected }: Pick<Result, "selected">) => (
  <header>
    <nav className="flex items-center justify-between py-4">
      <a
        href="/"
        className="flex items-center gap-2 text-lg font-semibold tracking-tight"
      >
        <img src="/mark.svg" alt="" width="24" height="24" />
        Almanak
      </a>
      <div className="flex items-center gap-1 sm:gap-3">
        <Button
          variant="ghost"
          size="icon"
          render={
            <a
              href={repository}
              title="View source on GitHub"
              aria-label="View source on GitHub"
            />
          }
        >
          <img src="/github-mark.svg" width="19" height="19" alt="" />
        </Button>
        <Dialog>
          <DialogTrigger render={<Button />}>Connect MCP</DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Connect Almanak</DialogTitle>
              <DialogDescription>
                Add this URL to your AI assistant as a Streamable HTTP server.
                No token is required.
              </DialogDescription>
            </DialogHeader>
            <div className="bg-muted flex items-center justify-between gap-2 rounded-lg px-3 py-2 has-[input]:[&>code]:hidden">
              <code className="min-w-0 text-xs break-all select-all">
                {endpoint}
              </code>
              <CopyButton text={endpoint} label="Copy server URL" />
            </div>
            <div className="grid gap-1 text-sm">
              <h3 className="font-medium">Example question</h3>
              <p>
                How many kilograms of {selected.food} could I buy with one
                month’s minimum wage in {selected.province} in {selected.year}?
                Cite both sources.
              </p>
            </div>
            <a
              className="text-sm underline underline-offset-4"
              href={`${repository}#use-the-indonesian-data`}
            >
              Request the full dataset
            </a>
          </DialogContent>
        </Dialog>
      </div>
    </nav>
  </header>
);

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
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent
          align="start"
          alignItemWithTrigger={false}
          className="[scrollbar-width:thin]"
        >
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
  return (
    <section className="min-w-0" aria-label="Purchasing power by year">
      <h2
        aria-live="polite"
        aria-atomic="true"
        className="flex items-baseline gap-2 tracking-tight"
      >
        <span className="text-5xl font-medium tracking-tighter sm:text-6xl">
          {amount.format(p.kg)}
        </span>
        <span className="text-xl sm:text-2xl">kg of {p.food}</span>
        <span className="sr-only">
          {" "}
          in {p.province} in {p.year}
        </span>
      </h2>
      <div className="plot">
        {trend.map((point) => (
          <button
            type="button"
            key={point.year}
            aria-label={`${point.year}, ${amount.format(point.kg)} kilograms`}
            aria-pressed={point.year === p.year}
            onClick={() => change({ year: point.year })}
          >
            <span className="bar" style={{ "--length": `${point.kg / max}` }}>
              <span>{amount.format(point.kg)}</span>
            </span>
            <span>{point.year}</span>
          </button>
        ))}
      </div>
      <dl className="mt-7 grid grid-cols-2 gap-3">
        <div>
          <dt>Monthly minimum wage</dt>
          <dd>
            {rupiah.format(p.monthly_wage_idr)}
            <Source
              href={p.sources.kemnaker.url}
              label="Ministry of Manpower"
              format="XLSX"
            />
          </dd>
        </div>
        <div>
          <dt>Average price per kg</dt>
          <dd>
            {rupiah.format(p.mean_price_idr_per_kg)}
            <Source
              href={p.sources.bank_indonesia.url}
              label="Bank Indonesia"
              format="JSON"
            />
          </dd>
        </div>
      </dl>
      <Method selected={p} />
    </section>
  );
};

const Source = ({
  href,
  label,
  format,
}: {
  href: string;
  label: string;
  format: string;
}) => (
  <a
    className="source"
    href={href}
    target="_blank"
    rel="noreferrer"
    title={format}
  >
    {label}
    <span className="sr-only"> {format}</span>
    <ArrowUpRight aria-hidden="true" className="size-3.5" />
  </a>
);

const Method = ({ selected }: Pick<Result, "selected">) => (
  <Collapsible className="mt-4">
    <CollapsibleTrigger render={<Button variant="ghost" className="-ml-2.5" />}>
      Calculation and sources
      <ChevronDown
        data-icon="inline-end"
        className="group-aria-expanded/button:rotate-180"
      />
    </CollapsibleTrigger>
    <CollapsibleContent>
      <div className="text-muted-foreground grid gap-3 pt-2 text-sm">
        <p>
          We divide the monthly minimum wage by the average of {selected.days}{" "}
          daily prices at traditional markets. This assumes you spend the entire
          wage on one food.
        </p>
        <p>
          Only provinces with data for all eight years are included. Boundary
          changes can affect comparisons.
        </p>
        <p>
          Wage file SHA-256
          <code className="block text-xs break-all">
            {selected.sources.kemnaker.sha256}
          </code>
        </p>
        <p>
          Price file SHA-256
          <code className="block text-xs break-all">
            {selected.sources.bank_indonesia.sha256}
          </code>
        </p>
        <a
          className="w-fit underline underline-offset-4"
          href={`${repository}/blob/main/docs/demo.md`}
        >
          Check the calculation on GitHub
        </a>
      </div>
    </CollapsibleContent>
  </Collapsible>
);

const Ranking = ({ data, change }: { data: Result; change: Change }) => {
  const { selected, ranking } = data;
  const [expanded, setExpanded] = useState(false);
  const place = ranking.findIndex((r) => r.code === selected.code);
  const limit = place < 7 ? 7 : 6;
  return (
    <section aria-labelledby="rank-title" className="min-w-0">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 id="rank-title" className="text-lg font-medium tracking-tight">
          Province ranking
        </h2>
        <span className="text-muted-foreground mr-8 text-sm">kg</span>
      </div>
      <div id="ranking">
        {ranking.map((row, i) => {
          const active = row.code === selected.code;
          if (!expanded && i >= limit && !active) {
            return null;
          }
          const Icon = active ? Check : ChevronRight;
          return (
            <button
              type="button"
              key={row.code}
              className="rank"
              aria-pressed={active}
              onClick={() => change({ province: row.code })}
            >
              <span className="text-muted-foreground text-right text-xs">
                {i + 1}
              </span>
              <span className="truncate">{row.province}</span>
              <span>{amount.format(row.kg)}</span>
              <Icon aria-hidden="true" className="size-4" />
            </button>
          );
        })}
      </div>
      <Button
        className="mt-2 -ml-2.5"
        variant="ghost"
        aria-expanded={expanded}
        aria-controls="ranking"
        onClick={() => setExpanded(!expanded)}
      >
        {expanded
          ? "Show fewer provinces"
          : `Show all ${ranking.length} provinces`}
        <ChevronDown
          data-icon="inline-end"
          className="group-aria-expanded/button:rotate-180"
        />
      </Button>
    </section>
  );
};

export const App = () => {
  const [filters, setFilters] = useState(initialFilters);
  const data = explore(filters);
  const link = shareUrl(filters);
  const change = (next: Partial<Filters>) => {
    const updated = { ...filters, ...next };
    history.replaceState(null, "", shareUrl(updated));
    setFilters(updated);
  };
  return (
    <div className="mx-auto max-w-6xl px-4 md:px-7">
      <Header selected={data.selected} />
      <main className="grid gap-6 py-6 sm:gap-8 sm:py-9">
        <h1 className="text-2xl font-medium tracking-tight text-balance sm:text-3xl">
          What can a monthly minimum wage buy in Indonesia?
        </h1>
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
          <CopyButton icon={Link2} key={link} label="Copy link" text={link} />
        </div>
        <div className="grid items-start gap-8 tabular-nums lg:grid-cols-[1.7fr_1fr] lg:gap-16">
          <Trend data={data} change={change} />
          <Ranking data={data} change={change} />
        </div>
      </main>
      <footer className="text-muted-foreground py-5 text-sm">
        Built by{" "}
        <a
          className="underline underline-offset-4"
          href="https://farissaifuddin.com"
        >
          Faris Saifuddin Wafiq
        </a>
      </footer>
    </div>
  );
};
