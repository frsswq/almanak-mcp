import { ArrowUpRight, Link2 } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { exportComparison, exportDossier } from "../../export.mjs";
import { commonYears, compare, dossier } from "../../model.mjs";
import { CopyButton } from "./copy-button";
import { ExportDialog } from "./export-dialog";
import type { Filters, Question, Source } from "./questions";
import {
  cardUrl,
  foodOptions,
  provinceOptions,
  questionOptions,
  shareUrl,
  shortHash,
  views,
} from "./questions";

type Change = (next: Partial<Filters>) => void;
type Comparison = ReturnType<typeof compare>;
type DossierData = ReturnType<typeof dossier>;

const compareProvinceOptions = [
  { value: "none", label: "No second province" },
  ...provinceOptions,
];

const Picker = ({
  label,
  value,
  items,
  onChange,
  className,
}: {
  label: string;
  value: string;
  items: { value: string; label: string }[];
  onChange: (value: string) => void;
  className?: string;
}) => {
  const id = useId();
  return (
    <Field className={className}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        items={items}
        value={value}
        onValueChange={(next) => {
          if (next) {
            onChange(next);
          }
        }}
      >
        <SelectTrigger id={id} className="w-full">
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

const axisLabel = (question: Question, food: string) =>
  question === "food" ? `Wage buys ${food} (kg)` : views[question].label;

const scaleValue = (value: number, mode: "linear" | "log") =>
  mode === "log" ? Math.log10(value) : value;

const niceStep = (rawMax: number) => {
  const rough = rawMax / 4;
  const mag = 10 ** Math.floor(Math.log10(Math.max(rough, 1e-9)));
  const norm = rough / mag;
  if (norm <= 1) {
    return mag;
  }
  if (norm <= 2) {
    return 2 * mag;
  }
  if (norm <= 5) {
    return 5 * mag;
  }
  return 10 * mag;
};

const buildTicks = (min: number, max: number, mode: "linear" | "log") => {
  if (mode === "log") {
    const start = Math.floor(Math.log10(Math.max(min, 1e-6)));
    const end = Math.ceil(Math.log10(Math.max(max, 1e-6)));
    const ticks: number[] = [];
    for (let exp = start; exp <= end; exp += 1) {
      ticks.push(10 ** exp);
    }
    return ticks.slice(0, 6);
  }
  const step = niceStep(max);
  const ticks: number[] = [0];
  for (let v = step; v <= max * 1.05; v += step) {
    ticks.push(v);
  }
  return ticks;
};

const formatDelta = (pct: number | null) => {
  if (pct === null) {
    return null;
  }
  const rounded = Math.round(pct);
  if (rounded === 0) {
    return "0%";
  }
  return `${rounded > 0 ? "+" : ""}${rounded}%`;
};

const pointPriority = (
  code: string,
  hovered: string | null,
  primary: string,
  secondary: string
) => {
  if (code === hovered) {
    return 3;
  }
  if (code === primary) {
    return 2;
  }
  if (code === secondary) {
    return 1;
  }
  return 0;
};

const pointFill = (
  isPrimary: boolean,
  isSecondary: boolean,
  isHovered: boolean
) => {
  if (isPrimary) {
    return "var(--chart-1)";
  }
  if (isSecondary || isHovered) {
    return "var(--foreground)";
  }
  return "var(--chart-2)";
};

const ScatterPlot = ({
  comparison,
  filters,
  activeYear,
  primaryLabel,
  secondaryLabel,
  hovered,
  setHovered,
  onSelect,
}: {
  comparison: Comparison;
  filters: Filters;
  activeYear: number;
  primaryLabel: string;
  secondaryLabel: string | null;
  hovered: string | null;
  setHovered: (code: string | null) => void;
  onSelect: (code: string) => void;
}) => {
  const plottable = comparison.points.filter((pt) => {
    const xv = pt.x.value;
    const yv = pt.y.value;
    if (xv === null || yv === null) {
      return false;
    }
    return !(filters.scale === "log" && (xv <= 0 || yv <= 0));
  });

  const width = 920;
  const height = 400;
  const pad = { top: 24, right: 28, bottom: 52, left: 82 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const rawMinX = Math.min(...plottable.map((p) => p.x.value ?? 1), 1);
  const rawMaxX = Math.max(...plottable.map((p) => p.x.value ?? 1), 1);
  const rawMinY = Math.min(...plottable.map((p) => p.y.value ?? 1), 1);
  const rawMaxY = Math.max(...plottable.map((p) => p.y.value ?? 1), 1);

  const minX =
    filters.scale === "log" ? Math.log10(Math.max(rawMinX, 1e-3)) : 0;
  const maxX =
    filters.scale === "log"
      ? Math.log10(Math.max(rawMaxX, 1e-2))
      : rawMaxX * 1.05;
  const minY =
    filters.scale === "log" ? Math.log10(Math.max(rawMinY, 1e-3)) : 0;
  const maxY =
    filters.scale === "log"
      ? Math.log10(Math.max(rawMaxY, 1e-2))
      : rawMaxY * 1.05;

  const spanX = Math.max(maxX - minX, 1e-9);
  const spanY = Math.max(maxY - minY, 1e-9);

  const toX = (val: number) =>
    pad.left + ((scaleValue(val, filters.scale) - minX) / spanX) * plotW;
  const toY = (val: number) =>
    pad.top + plotH - ((scaleValue(val, filters.scale) - minY) / spanY) * plotH;

  const xTicks = buildTicks(rawMinX, rawMaxX, filters.scale).filter((t) => {
    const pos = toX(t);
    return pos >= pad.left - 1 && pos <= width - pad.right + 1;
  });
  const yTicks = buildTicks(rawMinY, rawMaxY, filters.scale).filter((t) => {
    const pos = toY(t);
    return pos >= pad.top - 1 && pos <= height - pad.bottom + 1;
  });

  const sortedPlot = plottable.toSorted(
    (a, b) =>
      pointPriority(
        a.code,
        hovered,
        filters.province,
        filters.compareProvince
      ) -
      pointPriority(b.code, hovered, filters.province, filters.compareProvince)
  );

  const focusCode = hovered ?? filters.province;
  const focusPoint = comparison.points.find((pt) => pt.code === focusCode);

  return (
    <section className="scatter-panel" aria-label="Cross-domain scatter plot">
      <div className="scatter-readout">
        {focusPoint && (
          <>
            <span className="font-bold">{focusPoint.province}</span>
            <span className="text-muted-foreground">
              {axisLabel(filters.x, filters.xFood)}:{" "}
              <strong className="text-foreground font-medium">
                {focusPoint.x.value === null
                  ? "No data"
                  : views[filters.x].format(focusPoint.x.value)}
              </strong>
              {focusPoint.x.rank === null ? "" : ` (#${focusPoint.x.rank})`}
            </span>
            <span className="text-muted-foreground">
              {axisLabel(filters.y, filters.yFood)}:{" "}
              <strong className="text-foreground font-medium">
                {focusPoint.y.value === null
                  ? "No data"
                  : views[filters.y].format(focusPoint.y.value)}
              </strong>
              {focusPoint.y.rank === null ? "" : ` (#${focusPoint.y.rank})`}
            </span>
          </>
        )}
      </div>
      <svg
        className="scatter-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Scatter plot of ${axisLabel(filters.x, filters.xFood)} versus ${axisLabel(filters.y, filters.yFood)} in ${activeYear}`}
        onPointerLeave={() => setHovered(null)}
      >
        {yTicks.map((tick) => {
          const yPos = toY(tick);
          return (
            <g key={`y-${tick}`}>
              <line
                x1={pad.left}
                y1={yPos}
                x2={width - pad.right}
                y2={yPos}
                className="scatter-grid"
              />
              <text
                x={pad.left - 10}
                y={yPos + 4}
                textAnchor="end"
                className="scatter-tick"
              >
                {views[filters.y].shortFormat(tick)}
              </text>
            </g>
          );
        })}
        {xTicks.map((tick) => {
          const xPos = toX(tick);
          return (
            <g key={`x-${tick}`}>
              <line
                x1={xPos}
                y1={pad.top}
                x2={xPos}
                y2={height - pad.bottom}
                className="scatter-grid"
              />
              <text
                x={xPos}
                y={height - pad.bottom + 18}
                textAnchor="middle"
                className="scatter-tick"
              >
                {views[filters.x].shortFormat(tick)}
              </text>
            </g>
          );
        })}
        <line
          x1={pad.left}
          y1={height - pad.bottom}
          x2={width - pad.right}
          y2={height - pad.bottom}
          className="scatter-axis"
        />
        <line
          x1={pad.left}
          y1={pad.top}
          x2={pad.left}
          y2={height - pad.bottom}
          className="scatter-axis"
        />
        <text
          x={pad.left + plotW / 2}
          y={height - 10}
          textAnchor="middle"
          className="scatter-label"
        >
          {axisLabel(filters.x, filters.xFood)}
          {filters.scale === "log" ? " (log10)" : ""}
        </text>
        <text
          x={18}
          y={pad.top + plotH / 2}
          textAnchor="middle"
          transform={`rotate(-90 18 ${pad.top + plotH / 2})`}
          className="scatter-label"
        >
          {axisLabel(filters.y, filters.yFood)}
          {filters.scale === "log" ? " (log10)" : ""}
        </text>
        {sortedPlot.map((pt) => {
          const cx = toX(pt.x.value ?? 0);
          const cy = toY(pt.y.value ?? 0);
          const isPrimary = pt.code === filters.province;
          const isSecondary = pt.code === filters.compareProvince;
          const isHovered = pt.code === hovered;
          const size = isPrimary || isSecondary || isHovered ? 11 : 8;
          return (
            <g
              key={pt.code}
              className="scatter-point"
              onClick={() => onSelect(pt.code)}
              onPointerEnter={() => setHovered(pt.code)}
            >
              <rect
                x={cx - size / 2}
                y={cy - size / 2}
                width={size}
                height={size}
                fill={pointFill(isPrimary, isSecondary, isHovered)}
                stroke="var(--background)"
                strokeWidth={isPrimary || isSecondary ? 1.5 : 1}
              />
              {(isPrimary || isSecondary || isHovered) && (
                <text
                  x={Math.min(
                    Math.max(cx, pad.left + 56),
                    width - pad.right - 56
                  )}
                  y={Math.max(cy - 12, pad.top + 14)}
                  textAnchor="middle"
                  className="scatter-tag"
                >
                  {pt.province}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="text-muted-foreground flex flex-wrap items-center gap-4 text-xs">
        <span className="inline-flex items-center gap-1.5">
          <span className="bg-chart-1 inline-block size-2.5" />
          {primaryLabel}
        </span>
        {secondaryLabel && (
          <span className="inline-flex items-center gap-1.5">
            <span className="bg-foreground inline-block size-2.5" />
            {secondaryLabel}
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span className="bg-chart-2 inline-block size-2.5" />
          Other provinces
        </span>
      </div>
    </section>
  );
};

const DossierCell = ({
  question,
  value,
  rank,
  coverage,
  pctChange,
}: {
  question: Question;
  value: number | null;
  rank: number | null;
  coverage: number;
  pctChange: number | null;
}) => {
  if (value === null) {
    return <span className="text-muted-foreground">No data</span>;
  }
  const delta = formatDelta(pctChange);
  return (
    <div className="flex flex-wrap items-baseline gap-2">
      <span className="font-medium">
        {views[question].format(value)} {question === "food" ? "kg" : ""}
      </span>
      {rank !== null && (
        <span className="text-muted-foreground text-xs">
          #{rank} of {coverage}
        </span>
      )}
      {delta && (
        <span className="text-muted-foreground text-xs">{delta} YoY</span>
      )}
    </div>
  );
};

const DossierSection = ({
  primaryDossier,
  secondaryDossier,
  filters,
  activeYear,
  change,
}: {
  primaryDossier: DossierData;
  secondaryDossier: DossierData | null;
  filters: Filters;
  activeYear: number;
  change: Change;
}) => {
  const dossierSources: Source[] = [
    ...primaryDossier.items.flatMap((item) => item.selected.sources),
    ...(secondaryDossier
      ? secondaryDossier.items.flatMap((item) => item.selected.sources)
      : []),
  ];

  return (
    <section className="flex flex-col gap-3" aria-label="Province dossier">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">
            {secondaryDossier
              ? `${primaryDossier.province} vs. ${secondaryDossier.province}`
              : `${primaryDossier.province} across all six domains`}
          </h2>
          <p className="text-muted-foreground text-sm">
            Select any row to open its full map and yearly trend.
          </p>
        </div>
        <ExportDialog
          triggerLabel="Export dossier"
          title="Export province dossier"
          description="Download all six official indicators for the selected province view with SHA-256 provenance."
          bundle={() =>
            exportDossier({
              province: filters.province,
              compareProvince:
                filters.compareProvince === "none"
                  ? ""
                  : filters.compareProvince,
              year: activeYear,
              food: filters.food,
            })
          }
          sources={dossierSources}
        />
      </div>
      <div className="data-table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Indicator</th>
              <th>Year</th>
              <th>{primaryDossier.province}</th>
              {secondaryDossier && <th>{secondaryDossier.province}</th>}
              <th>Official source</th>
            </tr>
          </thead>
          <tbody>
            {primaryDossier.items.map((item, idx) => {
              const q = item.question as Question;
              const other = secondaryDossier?.items[idx];
              const [firstSrc] = item.selected.sources;
              return (
                <tr
                  key={q}
                  className="dossier-row"
                  onClick={() =>
                    change({ mode: "map", question: q, year: item.year })
                  }
                >
                  <td>
                    <button
                      type="button"
                      className="text-left font-medium underline-offset-4 hover:underline"
                    >
                      {q === "food"
                        ? `Wage buys ${filters.food}`
                        : views[q].label}
                    </button>
                  </td>
                  <td className="text-muted-foreground tabular-nums">
                    {item.year}
                  </td>
                  <td className="tabular-nums">
                    <DossierCell
                      question={q}
                      value={item.selected.value}
                      rank={item.selected.rank}
                      coverage={item.coverage}
                      pctChange={item.pctChange}
                    />
                  </td>
                  {secondaryDossier && other && (
                    <td className="tabular-nums">
                      <DossierCell
                        question={q}
                        value={other.selected.value}
                        rank={other.selected.rank}
                        coverage={other.coverage}
                        pctChange={other.pctChange}
                      />
                    </td>
                  )}
                  <td
                    onClick={(event) => event.stopPropagation()}
                    className="text-xs"
                  >
                    {firstSrc && (
                      <div className="flex items-center gap-2">
                        <a
                          href={firstSrc.url}
                          target="_blank"
                          rel="noreferrer"
                          className="decoration-input inline-flex items-center gap-1 underline underline-offset-4 hover:decoration-current"
                        >
                          {firstSrc.label.replace(/ \(\d+\/\d+\)$/u, "")}
                          <ArrowUpRight aria-hidden="true" className="size-3" />
                        </a>
                        <span
                          className="text-muted-foreground font-mono"
                          title={firstSrc.sha256}
                        >
                          {shortHash(firstSrc.sha256)}
                        </span>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};

export const CompareView = ({
  filters,
  change,
}: {
  filters: Filters;
  change: Change;
}) => {
  const [hovered, setHovered] = useState<string | null>(null);
  const shared = commonYears(filters.x, filters.y);
  const activeYear = shared.includes(filters.year)
    ? filters.year
    : (shared.at(-1) ?? filters.year);
  const comparison = compare({
    x: filters.x,
    y: filters.y,
    xFood: filters.xFood,
    yFood: filters.yFood,
    year: activeYear,
  });
  const primaryDossier = dossier({
    province: filters.province,
    year: activeYear,
    food: filters.food,
  });
  const secondaryDossier =
    filters.compareProvince !== "none" &&
    filters.compareProvince !== filters.province
      ? dossier({
          province: filters.compareProvince,
          year: activeYear,
          food: filters.food,
        })
      : null;

  const focusPoint = comparison.points.find(
    (pt) => pt.code === (hovered ?? filters.province)
  );
  const selectedSources: Source[] = focusPoint
    ? [...focusPoint.x.sources, ...focusPoint.y.sources]
    : [];
  const link = shareUrl({ ...filters, year: activeYear });
  const yearItems = shared.map((y) => ({ value: String(y), label: String(y) }));

  return (
    <div className="workbench-stack">
      <div className="workbench-head">
        <div>
          <h1>
            {axisLabel(filters.x, filters.xFood)} vs.{" "}
            {axisLabel(filters.y, filters.yFood)}
          </h1>
          <p className="text-muted-foreground text-sm">
            {comparison.complete} of 34 provinces have both figures in{" "}
            {activeYear}. Click a square to inspect that province.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <fieldset
            className="inline-flex rounded-lg border p-0.5"
            aria-label="Axis scale"
          >
            <Button
              size="sm"
              variant={filters.scale === "linear" ? "secondary" : "ghost"}
              onClick={() => change({ scale: "linear" })}
            >
              Linear
            </Button>
            <Button
              size="sm"
              variant={filters.scale === "log" ? "secondary" : "ghost"}
              onClick={() => change({ scale: "log" })}
            >
              Log
            </Button>
          </fieldset>
          <ExportDialog
            title="Export cross-domain comparison"
            description={`Download all 34 provinces for ${axisLabel(filters.x, filters.xFood)} and ${axisLabel(filters.y, filters.yFood)} in ${activeYear}, including official SHA-256 hashes.`}
            bundle={() =>
              exportComparison({
                x: filters.x,
                y: filters.y,
                xFood: filters.xFood,
                yFood: filters.yFood,
                year: activeYear,
              })
            }
            sources={selectedSources}
            svgCardUrl={cardUrl({ ...filters, year: activeYear })}
          />
          <CopyButton icon={Link2} key={link} label="Copy link" text={link} />
        </div>
      </div>

      <div className="compare-controls">
        <Picker
          label="X axis"
          value={filters.x}
          items={questionOptions}
          onChange={(val) => {
            const nextX = val as Question;
            const nextYears = commonYears(nextX, filters.y);
            change({
              x: nextX,
              year: nextYears.includes(activeYear)
                ? activeYear
                : (nextYears.at(-1) ?? activeYear),
            });
          }}
        />
        {filters.x === "food" && (
          <Picker
            label="X food"
            value={filters.xFood}
            items={foodOptions}
            onChange={(xFood) => change({ xFood })}
          />
        )}
        <Picker
          label="Y axis"
          value={filters.y}
          items={questionOptions}
          onChange={(val) => {
            const nextY = val as Question;
            const nextYears = commonYears(filters.x, nextY);
            change({
              y: nextY,
              year: nextYears.includes(activeYear)
                ? activeYear
                : (nextYears.at(-1) ?? activeYear),
            });
          }}
        />
        {filters.y === "food" && (
          <Picker
            label="Y food"
            value={filters.yFood}
            items={foodOptions}
            onChange={(yFood) => change({ yFood })}
          />
        )}
        <Picker
          label="Year"
          value={String(activeYear)}
          items={yearItems}
          onChange={(val) => change({ year: Number(val) })}
        />
        <Picker
          label="Province"
          value={filters.province}
          items={provinceOptions}
          onChange={(province) => change({ province })}
        />
        <Picker
          label="Compare with"
          value={filters.compareProvince}
          items={compareProvinceOptions}
          onChange={(compareProvince) => change({ compareProvince })}
        />
      </div>

      <ScatterPlot
        comparison={comparison}
        filters={filters}
        activeYear={activeYear}
        primaryLabel={primaryDossier.province}
        secondaryLabel={secondaryDossier?.province ?? null}
        hovered={hovered}
        setHovered={setHovered}
        onSelect={(province) => change({ province })}
      />

      <DossierSection
        primaryDossier={primaryDossier}
        secondaryDossier={secondaryDossier}
        filters={filters}
        activeYear={activeYear}
        change={change}
      />
    </div>
  );
};
