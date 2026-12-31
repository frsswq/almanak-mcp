import { ArrowUpRight, Link2 } from "lucide-react";
import { lazy, Suspense, useEffect, useId, useState } from "react";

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

import { exportQuestion } from "../../export.mjs";
import { answer, commonYears, yearsFor } from "../../model.mjs";
import { CopyButton } from "./copy-button";
import { ExportDialog } from "./export-dialog";
import { ProvinceMap } from "./province-map";
import type { Filters, Question, Result, Source } from "./questions";
import {
  cardUrl,
  foodOptions,
  initialFilters,
  nearestYear,
  provinceOptions,
  rupiah,
  shareUrl,
  shortHash,
  tabs,
  views,
  workbenchTabs,
} from "./questions";

const CompareView = lazy(async () => {
  const mod = await import("./compare-view");
  return { default: mod.CompareView };
});
const McpView = lazy(async () => {
  const mod = await import("./mcp-view");
  return { default: mod.McpView };
});
const SqlView = lazy(() => import("./sql-view"));

const repository = "https://github.com/frsswq/almanak-mcp";

declare module "react" {
  interface CSSProperties {
    "--length"?: string;
  }
}
type Change = (next: Partial<Filters>) => void;

const Header = ({
  mode,
  openMcp,
}: {
  mode: Filters["mode"];
  openMcp: () => void;
}) => (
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
        className="max-[22rem]:hidden"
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
      <Button
        className="ml-2 sm:ml-1"
        variant={mode === "mcp" || mode === "sql" ? "secondary" : "default"}
        onClick={openMcp}
      >
        Connect MCP
      </Button>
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
    <section
      className="plot"
      aria-label={`${selected.province} by year`}
      data-dense={trend.length > 8}
    >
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
              <span className="century">20</span>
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
  filters,
}: Pick<Result, "selected"> & {
  filters: Filters;
}) => {
  const { question } = filters;
  const displayedSources = selected.sources.slice(0, 2);
  const extraCount = selected.sources.length - displayedSources.length;

  return (
    <div className="sources">
      <dl>
        {displayedSources.map((item: Source) => (
          <div key={item.sha256}>
            <dt>{item.measure ?? "Source"}</dt>
            {item.amount !== undefined && <dd>{rupiah.format(item.amount)}</dd>}
            <dd>
              <a
                className="source"
                href={item.url}
                target="_blank"
                rel="noreferrer"
                title={`${item.format} file (${item.sha256})`}
              >
                {item.label}
                <span className="sr-only"> {item.format} file</span>
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </a>
            </dd>
          </div>
        ))}
        {extraCount > 0 && (
          <div>
            <dt>Additional files</dt>
            <dd className="text-muted-foreground text-xs leading-7">
              +{extraCount} source files
            </dd>
          </div>
        )}
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <ExportDialog
          title={`Export ${views[question].label.toLowerCase()} (${selected.year})`}
          description="Download all 34 provinces with official source links and SHA-256 verification hashes."
          bundle={() =>
            exportQuestion({
              question,
              province: filters.province,
              food: filters.food,
              year: selected.year,
            })
          }
          sources={selected.sources}
          svgCardUrl={cardUrl(filters)}
        />
        <Dialog>
          <DialogTrigger render={<Button variant="outline" />}>
            View calculation
          </DialogTrigger>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Calculation and provenance</DialogTitle>
              <DialogDescription>{views[question].method}</DialogDescription>
            </DialogHeader>
            {"days" in selected && (
              <p>
                This price is the average of {selected.days} daily prices. Only
                provinces with data for all eight years are included.
              </p>
            )}
            <p>
              The map divides the provinces into five groups of similar size,
              from the lowest values to the highest.
            </p>
            <div className="flex flex-col gap-1.5">
              <h3 className="text-muted-foreground text-xs font-medium">
                Source SHA-256 hashes
              </h3>
              <ul className="flex max-h-40 [scrollbar-width:thin] flex-col gap-1 overflow-y-auto">
                {selected.sources.map((item: Source) => (
                  <li
                    key={item.sha256}
                    className="bg-muted flex items-center justify-between gap-2 rounded-md px-2.5 py-1 text-xs"
                  >
                    <span className="truncate">
                      {item.label}:{" "}
                      <code className="text-muted-foreground font-mono">
                        {shortHash(item.sha256)}
                      </code>
                    </span>
                    <CopyButton
                      text={item.sha256}
                      label={`Copy SHA-256 for ${item.label}`}
                      size="icon-sm"
                    />
                  </li>
                ))}
              </ul>
            </div>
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
    </div>
  );
};

export const App = () => {
  const [filters, setFilters] = useState(initialFilters);
  const { mode, question } = filters;

  const mapYear = nearestYear(yearsFor(question), filters.year);
  const data = answer({
    question,
    province: filters.province,
    food: filters.food,
    year: mapYear,
  });
  const link = shareUrl({
    ...filters,
    year: mode === "map" ? mapYear : filters.year,
  });

  const change: Change = (next) => {
    const updated = { ...filters, ...next };
    const available =
      updated.mode === "compare"
        ? commonYears(updated.x, updated.y)
        : yearsFor(updated.question);
    updated.year = nearestYear(available, updated.year);
    setFilters(updated);
    history.replaceState(null, "", shareUrl(updated));
  };

  useEffect(() => {
    if (mode === "compare") {
      document.title = `${views[filters.x].label} vs. ${views[filters.y].label} (${filters.year}) - Almanak`;
      return;
    }
    if (mode === "sql") {
      document.title = "SQL workbench - Almanak";
      return;
    }
    if (mode === "mcp") {
      document.title = "Live MCP server - Almanak";
      return;
    }
    document.title = `${data.selected.province} - ${views[question].label} (${data.selected.year}) - Almanak`;
  }, [
    mode,
    question,
    filters.x,
    filters.y,
    filters.year,
    data.selected.province,
    data.selected.year,
  ]);

  return (
    <div className="page" data-mode={mode}>
      <Header mode={mode} openMcp={() => change({ mode: "mcp" })} />
      <nav className="tabs" aria-label="Views">
        <div className="tab-group">
          {tabs.map((tab) => (
            <button
              type="button"
              key={tab}
              aria-pressed={mode === "map" && tab === question}
              onClick={() => change({ mode: "map", question: tab })}
            >
              {views[tab].tab}
            </button>
          ))}
        </div>
        <div className="tab-group">
          {workbenchTabs.map((item) => (
            <button
              type="button"
              key={item.id}
              aria-pressed={mode === item.id}
              onClick={() => change({ mode: item.id })}
            >
              {item.label}
            </button>
          ))}
        </div>
      </nav>

      <main>
        {mode === "map" && (
          <>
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
                <CopyButton
                  icon={Link2}
                  key={link}
                  label="Copy link"
                  text={link}
                />
              </div>
            </div>
            <div className="stage">
              <ProvinceMap
                data={data}
                format={views[question].format}
                linkTo={(province) =>
                  shareUrl({ ...filters, mode: "map", province, year: mapYear })
                }
                select={(province) => change({ province })}
              />
              <Answer data={data} filters={filters} />
            </div>
            <div className="bottom">
              <Trend data={data} question={question} change={change} />
              <SourceList
                selected={data.selected}
                filters={{ ...filters, year: mapYear }}
              />
            </div>
          </>
        )}

        {mode === "compare" && (
          <Suspense
            fallback={
              <p className="text-muted-foreground text-sm">
                Loading comparison view...
              </p>
            }
          >
            <CompareView filters={filters} change={change} />
          </Suspense>
        )}

        {mode === "sql" && (
          <Suspense
            fallback={
              <p className="text-muted-foreground text-sm">
                Loading SQL workbench...
              </p>
            }
          >
            <SqlView />
          </Suspense>
        )}

        {mode === "mcp" && (
          <Suspense
            fallback={
              <p className="text-muted-foreground text-sm">
                Loading MCP runner...
              </p>
            }
          >
            <McpView filters={filters} />
          </Suspense>
        )}
      </main>
    </div>
  );
};
