import { ArrowUpRight, ChevronRight, CircleAlert, Link2 } from "lucide-react";
import { Fragment } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";

import { exportComparison, exportDossier } from "../../export.mjs";
import { commonYears, compare, dossier } from "../../model.mjs";
import { CopyButton } from "./copy-button";
import { ExportDialog } from "./export-dialog";
import { GroupedSearchPicker, Picker, SearchPicker } from "./picker";
import type { Filters, Question, Source } from "./questions";
import {
  allQuestions,
  cardUrl,
  foodOptions,
  nearestYear,
  provinceOptions,
  questionGroups,
  shareUrl,
  sourceName,
  views,
} from "./questions";
import { ScatterPlot } from "./scatter-plot";

type Change = (next: Partial<Filters>) => void;
type Row = ReturnType<typeof dossier>["items"][number];

const compareProvinceOptions = [
  { value: "none", label: "No second province" },
  ...provinceOptions,
];
const scaleOptions = [
  { value: "linear", label: "Linear" },
  { value: "log", label: "Logarithmic" },
];

const Figure = ({ row }: { row: Row }) => {
  const { value, rank } = row.selected;
  if (value === null) {
    return <span className="text-muted-foreground">No data</span>;
  }
  const percent = row.pctChange === null ? null : Math.round(row.pctChange);
  return (
    <>
      <span className="font-medium">
        {views[row.question as Question].format(value)}
      </span>
      <span className="text-muted-foreground ml-2 text-xs max-md:hidden">
        #{rank} of {row.coverage}
        {percent !== null &&
          `, ${percent > 0 ? "+" : ""}${percent}% from ${row.year - 1}`}
      </span>
    </>
  );
};

const publishers = (sources: Source[]) => [
  ...new Map(sources.map((item) => [sourceName(item), item])).values(),
];

const ProvinceTable = ({
  filters,
  food,
  change,
}: {
  filters: Filters;
  food: string;
  change: Change;
}) => {
  const { province, compareProvince, year } = filters;
  const first = dossier({ province, year, food });
  const second =
    compareProvince === "none" || compareProvince === province
      ? null
      : dossier({ province: compareProvince, year, food });
  const firstByQuestion = new Map(
    first.items.map((item) => [item.question, item])
  );
  const secondByQuestion = second
    ? new Map(second.items.map((item) => [item.question, item]))
    : null;
  const columnCount = second ? 4 : 3;

  return (
    <section className="flex flex-col gap-4" aria-label="All statistics">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="workbench-controls w-full md:w-lg">
          <SearchPicker
            label="Province"
            value={province}
            items={provinceOptions}
            change={(value) => change({ province: value })}
          />
          <SearchPicker
            label="Compare with"
            value={compareProvince}
            items={compareProvinceOptions}
            change={(value) => change({ compareProvince: value })}
          />
        </div>
        <ExportDialog
          triggerLabel="Export table"
          title="Export table"
          description={`The file has all ${allQuestions.length} statistics with links to the official sources.`}
          bundle={() =>
            exportDossier({
              province,
              compareProvince: second ? compareProvince : "",
              year,
              food,
            })
          }
        />
      </div>
      <div className="data-table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Statistic</th>
              <th>{first.province}</th>
              {second && <th>{second.province}</th>}
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {questionGroups.map((group) => (
              <Fragment key={group.id}>
                <tr className="group-row">
                  <th colSpan={columnCount} scope="colgroup">
                    {group.label}
                  </th>
                </tr>
                {group.items.map(({ value: question }) => {
                  const row = firstByQuestion.get(question);
                  if (!row) {
                    return null;
                  }
                  const other = secondByQuestion?.get(question);
                  return (
                    <tr
                      key={question}
                      className="link-row"
                      onClick={() =>
                        change({ mode: "map", question, food, year: row.year })
                      }
                    >
                      <td>
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 font-medium"
                        >
                          {views[question].measure(food)}
                          {row.year !== year && `, ${row.year}`}
                          <ChevronRight
                            aria-hidden="true"
                            className="text-muted-foreground size-4"
                          />
                        </button>
                      </td>
                      <td>
                        <Figure row={row} />
                      </td>
                      {other && (
                        <td>
                          <Figure row={other} />
                        </td>
                      )}
                      <td onClick={(event) => event.stopPropagation()}>
                        <div className="flex gap-4">
                          {publishers(row.selected.sources).map((item) => (
                            <a
                              key={item.sha256}
                              className="source"
                              href={item.url}
                              target="_blank"
                              rel="noreferrer"
                              title={`${item.format} file`}
                            >
                              {sourceName(item)}
                              <ArrowUpRight
                                aria-hidden="true"
                                className="size-3.5"
                              />
                            </a>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </Fragment>
            ))}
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
  const { x, y, xFood, yFood, year } = filters;
  const sharedYears = commonYears(x, y);
  const activeYear =
    sharedYears.length > 0 ? nearestYear(sharedYears, year) : null;
  const comparison =
    activeYear === null
      ? null
      : compare({ x, y, xFood, yFood, year: activeYear });
  const link = shareUrl(
    activeYear === null ? filters : { ...filters, year: activeYear }
  );
  const yFoodOrDefault = y === "food" ? yFood : filters.food;
  const tableFood = x === "food" ? xFood : yFoodOrDefault;

  return (
    <div className="workbench-stack">
      <div className="workbench-head">
        <h1>Compare two statistics</h1>
        <div className="flex items-center gap-2">
          {activeYear !== null && (
            <ExportDialog
              triggerLabel="Export chart data"
              title="Export chart data"
              description="The file has both statistics for all 34 provinces with links to the official sources."
              bundle={() =>
                exportComparison({ x, y, xFood, yFood, year: activeYear })
              }
              imageUrl={cardUrl({ ...filters, year: activeYear })}
            />
          )}
          <CopyButton icon={Link2} key={link} label="Copy link" text={link} />
        </div>
      </div>

      <div className="workbench-controls">
        <GroupedSearchPicker
          label="X axis"
          value={x}
          groups={questionGroups}
          change={(value) => change({ x: value as Question })}
        />
        {x === "food" && (
          <Picker
            label="X axis food"
            value={xFood}
            items={foodOptions}
            change={(value) => change({ xFood: value })}
          />
        )}
        <GroupedSearchPicker
          label="Y axis"
          value={y}
          groups={questionGroups}
          change={(value) => change({ y: value as Question })}
        />
        {y === "food" && (
          <Picker
            label="Y axis food"
            value={yFood}
            items={foodOptions}
            change={(value) => change({ yFood: value })}
          />
        )}
        {sharedYears.length > 0 && (
          <Picker
            label="Year"
            value={String(activeYear)}
            items={sharedYears.map((value) => ({
              value: String(value),
              label: String(value),
            }))}
            change={(value) => change({ year: Number(value) })}
          />
        )}
        <Picker
          label="Scale"
          value={filters.scale}
          items={scaleOptions}
          change={(value) => change({ scale: value as Filters["scale"] })}
        />
      </div>

      {comparison ? (
        <ScatterPlot
          points={comparison.points}
          filters={{ ...filters, year: comparison.year }}
          linkTo={(province) =>
            shareUrl({ ...filters, year: comparison.year, province })
          }
          select={(province) => change({ province })}
        />
      ) : (
        <Alert>
          <CircleAlert />
          <AlertDescription>
            These two statistics have no overlapping year. Choose another
            statistic on either axis.
          </AlertDescription>
        </Alert>
      )}

      <ProvinceTable
        filters={{ ...filters, year: activeYear ?? filters.year }}
        food={tableFood}
        change={change}
      />
    </div>
  );
};
