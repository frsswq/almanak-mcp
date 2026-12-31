import { useState } from "react";

import map from "../../map.json";
import { provinces } from "../../model.mjs";
import type { Result } from "./questions";

type Code = keyof typeof map.provinces;
const codes = Object.keys(map.provinces) as Code[];
const shades = [1, 2, 3, 4, 5];

export const ProvinceMap = ({
  data,
  format,
  linkTo,
  select,
}: {
  data: Result;
  format: (value: number) => string;
  linkTo: (province: string) => string;
  select: (province: string) => void;
}) => {
  const { selected, ranking } = data;
  const [hovered, setHovered] = useState<Code | null>(null);
  const values = new Map(ranking.map((row) => [row.code, row]));
  const shade = (code: string) => {
    const row = values.get(code);
    return row
      ? `var(--map-${1 + Math.floor((row.lower * 5) / ranking.length)})`
      : "var(--map-none)";
  };
  const label = (code: string) => {
    const value = values.get(code)?.value;
    return `${provinces[code as Code]}, ${typeof value === "number" ? format(value) : "no data"}`;
  };
  const top = codes.toSorted(
    (a, b) => Number(a === selected.code) - Number(b === selected.code)
  );
  const active = map.provinces[selected.code as Code];
  const tip = hovered && hovered !== selected.code ? hovered : null;
  const last = ranking.at(-1);
  return (
    <>
      <svg
        className="map"
        viewBox={`0 0 ${map.width} ${map.height}`}
        aria-label="Map of Indonesian provinces"
        onPointerLeave={() => setHovered(null)}
      >
        {top.map((code) => {
          const { path, x, y, small } = map.provinces[code];
          return (
            <a
              key={code}
              href={linkTo(code)}
              tabIndex={-1}
              aria-label={label(code)}
              aria-current={code === selected.code}
              data-small={small}
              onClick={(event) => {
                if (!(event.metaKey || event.ctrlKey || event.shiftKey)) {
                  event.preventDefault();
                  select(code);
                }
              }}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") {
                  setHovered(code);
                }
              }}
            >
              <path d={path} fill={shade(code)} />
              {small && <circle cx={x} cy={y} r="22" fill="transparent" />}
            </a>
          );
        })}
        {active.small && (
          <circle className="ring" cx={active.x} cy={active.y} r="24" />
        )}
        {tip && (
          <text
            className="tip"
            x={Math.min(Math.max(map.provinces[tip].x, 220), map.width - 240)}
            y={Math.max(map.provinces[tip].y - 34, 34)}
          >
            {label(tip)}
          </text>
        )}
      </svg>
      <div className="legend">
        {values.size < codes.length && (
          <>
            <i />
            <span className="mr-3">No data</span>
          </>
        )}
        {last && last.value !== null && <span>{format(last.value)}</span>}
        <span className="shades">
          {shades.map((step) => (
            <i key={step} />
          ))}
        </span>
        {ranking[0].value !== null && <span>{format(ranking[0].value)}</span>}
      </div>
    </>
  );
};
