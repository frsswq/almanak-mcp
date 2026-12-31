import type { KeyboardEvent } from "react";
import { useLayoutEffect, useRef, useState } from "react";

import type { compare } from "../../model.mjs";
import { linearTicks, logTicks } from "../../ticks.mjs";
import type { Filters } from "./questions";
import { views } from "./questions";

declare module "react" {
  interface CSSProperties {
    "--tip-x"?: string;
    "--tip-y"?: string;
  }
}

const pad = { top: 36, right: 20, bottom: 46, left: 62 };
const steps: Record<string, number> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
};

type Points = ReturnType<typeof compare>["points"];

const scaleFor = (
  values: number[],
  isLog: boolean,
  [start, end]: [number, number],
  maxTicks: number
) => {
  let min = 0;
  let max = Math.max(...values, 1e-9) * 1.05;
  if (isLog) {
    const low = Math.log10(Math.min(...values));
    const high = Math.log10(Math.max(...values));
    const margin = Math.max((high - low) * 0.05, 0.05);
    min = low - margin;
    max = high + margin;
  }
  return {
    ticks: isLog
      ? logTicks(10 ** min, 10 ** max, maxTicks)
      : linearTicks(max, maxTicks),
    position: (value: number) =>
      start +
      (((isLog ? Math.log10(value) : value) - min) / (max - min)) *
        (end - start),
  };
};

const onKeyDown = (event: KeyboardEvent<Element>, index: number) => {
  const step = steps[event.key];
  if (step) {
    event.preventDefault();
    const siblings =
      event.currentTarget.parentElement?.querySelectorAll<SVGAElement>("a");
    siblings?.[index + step]?.focus();
  }
};

const hiddenNote = (count: number, isLog: boolean) => {
  const reason = isLog
    ? "no data, or a zero that a log scale cannot show"
    : "no data";
  return count === 1
    ? `1 province is not on the chart. It has ${reason}.`
    : `${count} provinces are not on the chart. They have ${reason}.`;
};

export const ScatterPlot = ({
  points,
  filters,
  linkTo,
  select,
}: {
  points: Points;
  filters: Filters;
  linkTo: (province: string) => string;
  select: (province: string) => void;
}) => {
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { width, height } = size;
  const [active, setActive] = useState<string | null>(null);

  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) {
      return;
    }
    const measure = () =>
      setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const isLog = filters.scale === "log";
  const visible = points
    .flatMap(({ code, province, x, y }) => {
      if (x.value === null || y.value === null) {
        return [];
      }
      return isLog && (x.value <= 0 || y.value <= 0)
        ? []
        : [{ code, province, x: x.value, y: y.value }];
    })
    .toSorted((a, b) => a.x - b.x || a.y - b.y);
  const hidden = points.length - visible.length;

  const isNarrow = width < 640;
  const right = width - pad.right;
  const bottom = height - pad.bottom;
  const xView = views[filters.x];
  const yView = views[filters.y];
  const xName = xView.measure(filters.xFood);
  const yName = yView.measure(filters.yFood);
  const xScale = scaleFor(
    visible.map((point) => point.x),
    isLog,
    [pad.left, right],
    isNarrow ? 4 : 7
  );
  const yScale = scaleFor(
    visible.map((point) => point.y),
    isLog,
    [bottom, pad.top],
    5
  );
  const placed = visible.map((point) => ({
    ...point,
    left: xScale.position(point.x),
    top: yScale.position(point.y),
  }));
  const find = (code: string | null) =>
    placed.find((point) => point.code === code);

  const primary = find(filters.province);
  const secondary =
    filters.compareProvince === filters.province
      ? undefined
      : find(filters.compareProvince);
  const tip = find(active);
  const tabStop = primary?.code ?? placed[0]?.code;
  const isCrowded =
    primary &&
    secondary &&
    Math.abs(primary.left - secondary.left) < 140 &&
    Math.abs(primary.top - secondary.top) < 24;

  return (
    <div className="flex flex-col gap-2">
      <div className="scatter" ref={frame}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            aria-label={`${yName} and ${xName} by province, ${filters.year}`}
            onPointerLeave={() => setActive(null)}
          >
            {yScale.ticks.map((tick) => {
              const y = yScale.position(tick);
              return (
                <g key={tick} aria-hidden="true">
                  <line
                    className="grid"
                    x1={pad.left}
                    x2={right}
                    y1={y}
                    y2={y}
                  />
                  <text x={pad.left - 8} y={y + 4} textAnchor="end">
                    {yView.shortFormat(tick)}
                  </text>
                </g>
              );
            })}
            {xScale.ticks.map((tick) => {
              const x = xScale.position(tick);
              return (
                <g key={tick} aria-hidden="true">
                  <line
                    className="grid"
                    x1={x}
                    x2={x}
                    y1={pad.top}
                    y2={bottom}
                  />
                  <text x={x} y={bottom + 18} textAnchor="middle">
                    {xView.shortFormat(tick)}
                  </text>
                </g>
              );
            })}
            <text className="axis" x={0} y={14}>
              {yName}
            </text>
            <text className="axis" x={right} y={height - 6} textAnchor="end">
              {xName}
            </text>
            <g>
              {placed.map((point, index) => (
                <a
                  key={point.code}
                  className="point"
                  href={linkTo(point.code)}
                  tabIndex={point.code === tabStop ? 0 : -1}
                  aria-label={`${point.province}, ${xName} ${xView.format(point.x)}, ${yName} ${yView.format(point.y)}`}
                  aria-current={point.code === filters.province}
                  onClick={(event) => {
                    if (!(event.metaKey || event.ctrlKey || event.shiftKey)) {
                      event.preventDefault();
                      select(point.code);
                    }
                  }}
                  onKeyDown={(event) => onKeyDown(event, index)}
                  onFocus={() => setActive(point.code)}
                  onBlur={() => setActive(null)}
                  onPointerEnter={() => setActive(point.code)}
                >
                  <rect
                    x={point.left - 10}
                    y={point.top - 10}
                    width="20"
                    height="20"
                    fill="transparent"
                  />
                  <rect
                    className="mark"
                    x={point.left - 4.5}
                    y={point.top - 4.5}
                    width="9"
                    height="9"
                  />
                </a>
              ))}
            </g>
            {[secondary, primary].map(
              (point) =>
                point && (
                  <g
                    key={point.code}
                    className={point === primary ? "tag primary" : "tag"}
                    aria-hidden="true"
                  >
                    <rect
                      x={point.left - 6}
                      y={point.top - 6}
                      width="12"
                      height="12"
                    />
                    <text
                      x={Math.min(
                        Math.max(point.left, pad.left + 60),
                        right - 60
                      )}
                      y={
                        point === secondary && isCrowded
                          ? point.top + 22
                          : point.top - 12
                      }
                      textAnchor="middle"
                    >
                      {point.province}
                    </text>
                  </g>
                )
            )}
            {tip && (
              <rect
                className="ring"
                x={tip.left - 8}
                y={tip.top - 8}
                width="16"
                height="16"
              />
            )}
          </svg>
        )}
        {tip && (
          <div
            className="scatter-tip"
            aria-hidden="true"
            data-side={tip.left < width / 2 ? "right" : "left"}
            style={{
              "--tip-x": `${tip.left}px`,
              "--tip-y": `${Math.min(tip.top, bottom - 40)}px`,
            }}
          >
            <p className="font-medium">{tip.province}</p>
            <p>
              {xName}: {xView.format(tip.x)}
            </p>
            <p>
              {yName}: {yView.format(tip.y)}
            </p>
          </div>
        )}
      </div>
      {hidden > 0 && (
        <p className="text-muted-foreground text-xs">
          {hiddenNote(hidden, isLog)}
        </p>
      )}
    </div>
  );
};
