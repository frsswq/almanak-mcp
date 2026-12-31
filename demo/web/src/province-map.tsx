import { Maximize, Minus, Plus } from "lucide-react";
import type { PointerEvent } from "react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import map from "../../map.json";
import { provinces } from "../../model.mjs";
import type { Result } from "./questions";

declare module "react" {
  interface CSSProperties {
    "--zoom"?: number;
  }
}

type Code = keyof typeof map.provinces;
const codes = Object.keys(map.provinces) as Code[];
type DetailedMap = typeof import("../../map-detail.json");
const loadDetailedMap = async (): Promise<DetailedMap> => {
  const loaded = await import("../../map-detail.json");
  return loaded.default;
};
const shades = [1, 2, 3, 4, 5];
const maxZoom = 8;
const dragThreshold = 4;

interface Point {
  x: number;
  y: number;
}
interface View extends Point {
  zoom: number;
}
const fullView: View = { x: 0, y: 0, zoom: 1 };
const center: Point = { x: map.width / 2, y: map.height / 2 };

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

// Frame points use map units at zoom 1, measured from the top left of the map.
const framePoint = (svg: SVGSVGElement, clientX: number, clientY: number) => {
  const { left, top, width, height } = svg.getBoundingClientRect();
  const scale = Math.min(width / map.width, height / map.height);
  return {
    x: (clientX - left - (width - map.width * scale) / 2) / scale,
    y: (clientY - top - (height - map.height * scale) / 2) / scale,
  };
};

// Zoom by a factor and move the place under one frame point to another.
const moveView = (view: View, from: Point, to: Point, factor = 1): View => {
  const zoom = clamp(view.zoom * factor, 1, maxZoom);
  return {
    zoom,
    x: clamp(
      view.x + from.x / view.zoom - to.x / zoom,
      0,
      map.width - map.width / zoom
    ),
    y: clamp(
      view.y + from.y / view.zoom - to.y / zoom,
      0,
      map.height - map.height / zoom
    ),
  };
};

const toFrame = (view: View, { x, y }: Point): Point => ({
  x: (x - view.x) * view.zoom,
  y: (y - view.y) * view.zoom,
});

const midpoint = (points: Point[]): Point => ({
  x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
  y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
});

const spread = ([a, b]: Point[]) =>
  b ? Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1) : 1;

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
  const [view, setView] = useState(fullView);
  const [detailed, setDetailed] = useState<DetailedMap | null>(null);
  const [shown, setShown] = useState(selected.code);
  const frame = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const pressed = useRef<Point>({ x: 0, y: 0 });
  const dragged = useRef(false);
  const { zoom } = view;
  const isZoomed = zoom > 1;
  const active = map.provinces[selected.code as Code];

  // Keep a province that was selected outside the map in view.
  if (shown !== selected.code) {
    setShown(selected.code);
    const point = toFrame(view, active);
    if (
      point.x < 0 ||
      point.x > map.width ||
      point.y < 0 ||
      point.y > map.height
    ) {
      setView(moveView(view, point, center));
    }
  }

  // Only visitors who zoom load the detailed outlines.
  useEffect(() => {
    if (!isZoomed || detailed) {
      return;
    }
    let isCurrent = true;
    const load = async () => {
      try {
        const loaded = await loadDetailedMap();
        if (isCurrent) {
          setDetailed(loaded);
        }
      } catch {
        // The simple outlines stay on the map. The next zoom tries again.
      }
    };
    void load();
    return () => {
      isCurrent = false;
    };
  }, [isZoomed, detailed]);

  useEffect(() => {
    const svg = frame.current;
    if (!svg) {
      return;
    }
    const onWheel = (event: WheelEvent) => {
      const isPinch = event.ctrlKey || event.metaKey;
      const page = document.documentElement;
      // Do not take the wheel from a page that scrolls.
      if (!isPinch && page.scrollHeight > page.clientHeight) {
        return;
      }
      event.preventDefault();
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 33 : 1;
      const delta = clamp(event.deltaY * lines, -100, 100);
      const isTrackpadPinch = isPinch && Math.abs(delta) < 50;
      const factor = Math.exp(-delta * (isTrackpadPinch ? 0.01 : 0.003));
      const point = framePoint(svg, event.clientX, event.clientY);
      setView((current) => moveView(current, point, point, factor));
    };
    // Stop the browser from scrolling or zooming the page during a pinch.
    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length > 1 && event.cancelable) {
        event.preventDefault();
      }
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    svg.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      svg.removeEventListener("wheel", onWheel);
      svg.removeEventListener("touchmove", onTouchMove);
    };
  }, []);

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) {
      return;
    }
    if (pointers.current.size === 0) {
      pressed.current = { x: event.clientX, y: event.clientY };
      dragged.current = false;
    }
    pointers.current.set(
      event.pointerId,
      framePoint(event.currentTarget, event.clientX, event.clientY)
    );
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const touching = pointers.current;
    if (!touching.has(event.pointerId) || (zoom === 1 && touching.size === 1)) {
      return;
    }
    if (!dragged.current) {
      const { x, y } = pressed.current;
      const distance = Math.hypot(event.clientX - x, event.clientY - y);
      if (touching.size === 1 && distance < dragThreshold) {
        return;
      }
      dragged.current = true;
      setHovered(null);
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const before = [...touching.values()].slice(0, 2);
    touching.set(
      event.pointerId,
      framePoint(event.currentTarget, event.clientX, event.clientY)
    );
    const after = [...touching.values()].slice(0, 2);
    setView((current) =>
      moveView(
        current,
        midpoint(before),
        midpoint(after),
        spread(after) / spread(before)
      )
    );
  };
  const release = (event: PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(event.pointerId);
  };
  const zoomBy = (factor: number) =>
    setView((current) =>
      moveView(
        current,
        // The first step goes to the selected province.
        current.zoom === 1 ? active : center,
        center,
        factor
      )
    );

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
  const tip = hovered && hovered !== selected.code ? hovered : null;
  // A ring marks a small province until its own outline is large enough.
  const needsRing = (small: boolean) => small && zoom < 3;
  const last = ranking.at(-1);
  return (
    <>
      <svg
        ref={frame}
        className="map"
        viewBox={`${view.x} ${view.y} ${map.width / zoom} ${map.height / zoom}`}
        aria-label="Map of Indonesian provinces"
        data-zoomed={isZoomed}
        style={{ "--zoom": zoom }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={(event) => {
          release(event);
          setHovered(null);
        }}
        onDragStart={(event) => event.preventDefault()}
        onClickCapture={(event) => {
          if (dragged.current && event.detail > 0) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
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
              data-small={needsRing(small)}
              onClick={(event) => {
                if (!(event.metaKey || event.ctrlKey || event.shiftKey)) {
                  event.preventDefault();
                  setShown(code);
                  select(code);
                }
              }}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse" && event.buttons === 0) {
                  setHovered(code);
                }
              }}
            >
              {isZoomed && detailed ? (
                <path
                  d={detailed.paths[code]}
                  fill={shade(code)}
                  transform={`scale(${1 / detailed.detail})`}
                />
              ) : (
                <path d={path} fill={shade(code)} />
              )}
              {small && (
                <circle cx={x} cy={y} r={22 / zoom} fill="transparent" />
              )}
            </a>
          );
        })}
        {needsRing(active.small) && (
          <circle className="ring" cx={active.x} cy={active.y} r="24" />
        )}
        {tip && (
          <text
            className="tip"
            x={clamp(
              map.provinces[tip].x,
              view.x + 220 / zoom,
              view.x + (map.width - 240) / zoom
            )}
            y={clamp(
              map.provinces[tip].y - 34 / zoom,
              view.y + 34 / zoom,
              view.y + (map.height - 12) / zoom
            )}
          >
            {label(tip)}
          </text>
        )}
      </svg>
      <div className="zoom">
        <Button
          variant="outline"
          size="icon"
          aria-label="Zoom in"
          title="Zoom in"
          disabled={zoom >= maxZoom}
          onClick={() => zoomBy(2)}
        >
          <Plus />
        </Button>
        <Button
          variant="outline"
          size="icon"
          aria-label="Zoom out"
          title="Zoom out"
          disabled={zoom === 1}
          onClick={() => zoomBy(0.5)}
        >
          <Minus />
        </Button>
        <Button
          variant="outline"
          size="icon"
          aria-label="Show the full map"
          title="Show the full map"
          disabled={zoom === 1}
          onClick={() => setView(fullView)}
        >
          <Maximize />
        </Button>
      </div>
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
