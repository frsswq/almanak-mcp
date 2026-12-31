import { ArrowUpRight, Link2 } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { exportQuestion } from "../../export.mjs";
import { answer, yearsFor } from "../../model.mjs";
import { CopyButton } from "./copy-button";
import { ExportDialog } from "./export-dialog";
import { Picker, QuestionTabPicker, SearchPicker } from "./picker";
import { ProvinceMap } from "./province-map";
import type { Filters, Question, Result, Source } from "./questions";
import {
  cardUrl,
  foodOptions,
  initialFilters,
  nearestYear,
  provinceOptions,
  questionGroups,
  rupiah,
  shareUrl,
  sourceName,
  tabs,
  views,
  workbenchTabs,
  yearOptions,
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
      <Tooltip type="label">
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              className="max-[22rem]:hidden"
              render={
                <a
                  href="https://www.linkedin.com/in/farissaifuddinwafiq"
                  aria-label="LinkedIn profile"
                />
              }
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
        </TooltipTrigger>
        <TooltipContent>LinkedIn profile</TooltipContent>
      </Tooltip>
      <Tooltip type="label">
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              render={
                <a href={repository} aria-label="View source on GitHub" />
              }
            />
          }
        >
          <img
            src="/github-mark.svg"
            width="24"
            height="24"
            alt=""
            className="size-6"
          />
        </TooltipTrigger>
        <TooltipContent>View source on GitHub</TooltipContent>
      </Tooltip>
      <Button
        className="ml-2 sm:ml-1"
        variant={mode === "mcp" || mode === "sql" ? "secondary" : "default"}
        aria-pressed={mode === "mcp"}
        onClick={openMcp}
      >
        Connect MCP
      </Button>
    </div>
  </header>
);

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
          {view.shortEmpty(selected.year)}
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
  const points = trend.map(({ year, value }) => ({
    year,
    value,
    text: value === null ? "No data" : format(value),
    amount: value === null ? "No data" : format(value).replace("Rp ", ""),
  }));
  // Amounts share one row, so long ones collide on a phone before the bars do.
  const longest = Math.max(...points.map((point) => point.amount.length));
  return (
    <section
      className="plot"
      aria-label={`${selected.province} by year`}
      data-dense={trend.length > 8}
      data-long={trend.length * longest > 48}
    >
      {points.map(({ year, value, text, amount }) => (
        <button
          type="button"
          key={year}
          aria-label={`${year}, ${text}`}
          aria-pressed={year === selected.year}
          onClick={() => change({ year })}
        >
          <span className="amount">{amount}</span>
          <span
            className="bar"
            style={{ "--length": `${(value ?? 0) / max}` }}
          />
          <span>
            <span className="century">20</span>
            {year % 100}
          </span>
        </button>
      ))}
    </section>
  );
};

const SourceLink = ({ item, text }: { item: Source; text: string }) => (
  <a
    className="source"
    href={item.url}
    target="_blank"
    rel="noreferrer"
    title={`${item.format} file`}
  >
    {text}
    <span className="sr-only"> {item.format} file</span>
    <ArrowUpRight aria-hidden="true" className="size-3.5" />
  </a>
);

const groupSourcesByPublisher = (sources: Source[]) => {
  const grouped = new Map<string, Source[]>();
  for (const item of sources) {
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

const SourceList = ({
  selected,
  filters,
}: Pick<Result, "selected"> & {
  filters: Filters;
}) => {
  const { question } = filters;
  const sources: Source[] = selected.sources;
  const hasMeasures = sources.some((item) => Boolean(item.measure));
  const grouped = hasMeasures ? [] : groupSourcesByPublisher(sources);

  return (
    <div className="sources">
      <dl>
        {hasMeasures
          ? sources.map((item) => (
              <div key={item.sha256}>
                <dt>{item.measure ?? "Source"}</dt>
                {item.amount !== undefined && (
                  <dd>{rupiah.format(item.amount)}</dd>
                )}
                <dd>
                  <SourceLink item={item} text={item.label} />
                </dd>
              </div>
            ))
          : grouped.map(([publisher, items]) => (
              <div key={publisher}>
                <dt>{items.length > 1 ? publisher : "Source"}</dt>
                <dd className="flex flex-wrap gap-4">
                  {items.length > 1 ? (
                    items.map((item, index) => (
                      <SourceLink
                        key={item.sha256}
                        item={item}
                        text={`File ${index + 1}`}
                      />
                    ))
                  ) : (
                    <SourceLink item={items[0]} text={publisher} />
                  )}
                </dd>
              </div>
            ))}
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <ExportDialog
          title={`Export ${views[question].label.toLowerCase()} (${selected.year})`}
          description="The file has all 34 provinces with links to the official sources."
          bundle={() =>
            exportQuestion({
              question,
              province: filters.province,
              food: filters.food,
              year: selected.year,
            })
          }
          imageUrl={cardUrl(filters)}
        />
        <Dialog>
          <DialogTrigger render={<Button variant="outline" />}>
            View calculation
          </DialogTrigger>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Calculation</DialogTitle>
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
  const isCustomQuestion = !views[question].featured;

  const change: Change = (next) => {
    const updated = { ...filters, ...next };
    const available = yearOptions(updated);
    if (available.length > 0) {
      updated.year = nearestYear(available, updated.year);
    }
    setFilters(updated);
    history.replaceState(null, "", shareUrl(updated));
  };

  useEffect(() => {
    if (mode === "compare") {
      document.title = `${views[filters.x].measure(filters.xFood)} vs. ${views[filters.y].measure(filters.yFood)} (${filters.year}) - Almanak`;
      return;
    }
    if (mode === "sql") {
      document.title = "Query Indonesian data with SQL - Almanak";
      return;
    }
    if (mode === "mcp") {
      document.title = "Connect MCP to your AI assistant - Almanak";
      return;
    }
    document.title = `${data.selected.province} - ${views[question].label} (${data.selected.year}) - Almanak`;
  }, [
    mode,
    question,
    filters.x,
    filters.y,
    filters.xFood,
    filters.yFood,
    filters.year,
    data.selected.province,
    data.selected.year,
  ]);

  return (
    <div className="page" data-mode={mode}>
      <Header
        mode={mode}
        openMcp={() =>
          change({
            mode: "mcp",
            tool:
              question === "food" ? "purchasing_power" : "province_statistic",
          })
        }
      />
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
          <QuestionTabPicker
            value={question}
            active={mode === "map" && isCustomQuestion}
            triggerLabel={
              isCustomQuestion ? (
                views[question].tab
              ) : (
                <>
                  All<span className="max-md:hidden"> questions</span>
                </>
              )
            }
            groups={questionGroups}
            change={(next) => change({ mode: "map", question: next })}
          />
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
                    hideLabel
                    items={foodOptions}
                    value={filters.food}
                    change={(food) => change({ food })}
                  />
                )}
                <SearchPicker
                  label="Province"
                  hideLabel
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

        <Suspense fallback={null}>
          {mode === "compare" && (
            <CompareView filters={filters} change={change} />
          )}
          {mode === "sql" && <SqlView filters={filters} change={change} />}
          {mode === "mcp" && <McpView filters={filters} change={change} />}
        </Suspense>
      </main>
    </div>
  );
};
