import { ArrowUpRight, Check, Copy, Link2 } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { answer, foods, provinces, region, yearsFor } from "../../model.mjs";
import { ProvinceMap } from "./province-map";
import type { Question, Result, Source } from "./questions";
import { isQuestion, rupiah, tabs, views } from "./questions";

const repository = "https://github.com/frsswq/almanak-mcp";
const endpoint = `${location.origin}/mcp`;
const provinceOptions = Object.entries(provinces)
  .map(([value, label]) => ({ value, label }))
  .toSorted((a, b) => a.label.localeCompare(b.label));
const foodOptions = foods.map((value) => ({
  value,
  label: value.charAt(0).toUpperCase() + value.slice(1),
}));
interface Filters {
  question: Question;
  province: string;
  food: string;
  year: number;
}
declare module "react" {
  interface CSSProperties {
    "--length"?: string;
  }
}
type Change = (next: Partial<Filters>) => void;

const nearestYear = (question: Question, year: number) => {
  const years = yearsFor(question);
  return years.includes(year) ? year : (years.at(-1) ?? year);
};

const initialFilters = (): Filters => {
  const params = new URLSearchParams(location.search);
  const requested = params.get("question");
  const question = isQuestion(requested) ? requested : "food";
  const food = params.get("food") ?? "rice";
  let province = "3100";
  try {
    province = region(params.get("province") ?? province);
  } catch {
    province = "3100";
  }
  return {
    question,
    province,
    food: foods.includes(food) ? food : "rice",
    year: nearestYear(question, Number(params.get("year"))),
  };
};

const shareUrl = ({ question, province, food, year }: Filters) => {
  const url = new URL(location.href);
  url.hash = "";
  url.search = new URLSearchParams({
    question,
    province,
    ...(question === "food" && { food }),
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

const Header = ({
  filters,
  selected,
}: { filters: Filters } & Pick<Result, "selected">) => (
  <header className="flex items-center justify-between py-3">
    <a
      href="/"
      className="font-heading flex items-center gap-2 text-lg font-bold tracking-tight"
    >
      <img src="/mark.svg" alt="" width="24" height="24" />
      Almanak
    </a>
    <div className="flex items-center sm:gap-1">
      <Button
        variant="ghost"
        size="icon"
        render={
          <a
            href="https://www.linkedin.com/in/farissaifuddinwafiq"
            title="LinkedIn profile"
            aria-label="LinkedIn profile"
          />
        }
      >
        <img
          src="/linkedin-mark.svg"
          width="22"
          height="22"
          alt=""
          className="size-5.5"
        />
      </Button>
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
        <img
          src="/github-mark.svg"
          width="24"
          height="24"
          className="size-6"
          alt=""
        />
      </Button>
      <Dialog>
        <DialogTrigger render={<Button className="ml-2 sm:ml-1" />}>
          Connect MCP
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Connect Almanak</DialogTitle>
            <DialogDescription>
              Add this URL to your AI assistant as a Streamable HTTP server. No
              token is required.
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
              {views[filters.question].example(
                selected.province,
                selected.year,
                filters.food
              )}{" "}
              Cite the sources.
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
      <FieldLabel htmlFor={id} className="sr-only">
        {label}
      </FieldLabel>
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

const standing = ({ selected, ranking }: Result) => {
  if (selected.rank === null) {
    return "";
  }
  if (selected.rank === 1) {
    return `the highest of ${ranking.length} provinces`;
  }
  return selected.lower === 0
    ? `the lowest of ${ranking.length} provinces`
    : `number ${selected.rank} of ${ranking.length} provinces`;
};

const Answer = ({ data, filters }: { data: Result; filters: Filters }) => {
  const { selected } = data;
  const view = views[filters.question];
  return (
    <div className="answer" aria-live="polite" aria-atomic="true">
      <h2 className="text-lg font-bold">{selected.province}</h2>
      {selected.value === null ? (
        <p className="text-muted-foreground">
          No full-year figure for {selected.year}
        </p>
      ) : (
        <>
          <p className="figure">{view.format(selected.value)}</p>
          <p>
            {view.unit(filters.food)} in {selected.year}
            {selected.rank !== null && (
              <span className="text-muted-foreground">, {standing(data)}</span>
            )}
          </p>
          {"note" in selected && selected.note && (
            <p className="text-muted-foreground text-sm">{selected.note}</p>
          )}
        </>
      )}
    </div>
  );
};

const Trend = ({
  data,
  question,
  change,
}: {
  data: Result;
  question: Question;
  change: Change;
}) => {
  const { selected, trend } = data;
  const { format } = views[question];
  const max = Math.max(...trend.map((point) => point.value ?? 0), 1e-9);
  return (
    <section className="plot" aria-label={`${selected.province} by year`}>
      {trend.map(({ year, value }) => {
        const text = value === null ? "No data" : format(value);
        return (
          <button
            type="button"
            key={year}
            aria-label={`${year}, ${text}`}
            aria-pressed={year === selected.year}
            onClick={() => change({ year })}
          >
            <span className="amount">{text}</span>
            <span
              className="bar"
              style={{ "--length": `${(value ?? 0) / max}` }}
            />
            <span>
              <span className="hidden min-[30rem]:inline">20</span>
              {year % 100}
            </span>
          </button>
        );
      })}
    </section>
  );
};

const SourceList = ({
  selected,
  question,
}: Pick<Result, "selected"> & {
  question: Question;
}) => (
  <div className="sources">
    <dl>
      {selected.sources.map((item: Source) => (
        <div key={item.label}>
          <dt>{item.measure ?? "Source"}</dt>
          {item.amount !== undefined && <dd>{rupiah.format(item.amount)}</dd>}
          <dd>
            <a
              className="source"
              href={item.url}
              target="_blank"
              rel="noreferrer"
              title={item.format}
            >
              {item.label}
              <span className="sr-only"> {item.format}</span>
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </a>
          </dd>
        </div>
      ))}
    </dl>
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        Calculation and sources
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Calculation and sources</DialogTitle>
          <DialogDescription>{views[question].method}</DialogDescription>
        </DialogHeader>
        {"days" in selected && (
          <p>
            This price is the average of {selected.days} daily prices. Only
            provinces with data for all eight years are included.
          </p>
        )}
        <p>
          The map divides the provinces into five groups of similar size, from
          the lowest values to the highest.
        </p>
        {selected.sources.map((item: Source) => (
          <p key={item.sha256}>
            {item.label}, file SHA-256
            <code className="block text-xs break-all">{item.sha256}</code>
          </p>
        ))}
        <a
          className="w-fit underline underline-offset-4"
          href={`${repository}/blob/main/docs/demo.md`}
        >
          Check the calculation on GitHub
        </a>
        <p className="text-muted-foreground">
          Map outlines ©{" "}
          <a
            className="underline underline-offset-4"
            href="https://www.openstreetmap.org/copyright"
          >
            OpenStreetMap contributors
          </a>
          , through geoBoundaries. Province borders from 2017.
        </p>
      </DialogContent>
    </Dialog>
  </div>
);

export const App = () => {
  const [filters, setFilters] = useState(initialFilters);
  const { question } = filters;
  const data = answer(filters);
  const link = shareUrl(filters);
  const change: Change = (next) => {
    const updated = { ...filters, ...next };
    updated.year = nearestYear(updated.question, updated.year);
    setFilters(updated);
    history.replaceState(null, "", shareUrl(updated));
  };
  return (
    <div className="page">
      <Header filters={filters} selected={data.selected} />
      <nav className="tabs" aria-label="Questions">
        {tabs.map((tab) => (
          <button
            type="button"
            key={tab}
            aria-pressed={tab === question}
            onClick={() => change({ question: tab })}
          >
            {views[tab].tab}
          </button>
        ))}
      </nav>
      <main>
        <div className="top">
          <h1>{views[question].title}</h1>
          <div className="controls">
            {question === "food" && (
              <Picker
                label="Food"
                items={foodOptions}
                value={filters.food}
                change={(food) => change({ food })}
              />
            )}
            <Picker
              label="Province"
              items={provinceOptions}
              value={filters.province}
              change={(province) => change({ province })}
            />
            <CopyButton icon={Link2} key={link} label="Copy link" text={link} />
          </div>
        </div>
        <div className="stage">
          <ProvinceMap
            data={data}
            format={views[question].format}
            linkTo={(province) => shareUrl({ ...filters, province })}
            select={(province) => change({ province })}
          />
          <Answer data={data} filters={filters} />
        </div>
        <div className="bottom">
          <Trend data={data} question={question} change={change} />
          <SourceList selected={data.selected} question={question} />
        </div>
      </main>
    </div>
  );
};
