"""Build the province maps from the simplified and full geoBoundaries IDN ADM1 GeoJSON files."""

import json
import sys
from itertools import pairwise
from pathlib import Path

import duckdb

WIDTH, WEST, EAST, NORTH, SOUTH = 2192, 94.8, 141.2, 6.2, -11.2
SCALE = WIDTH / (EAST - WEST)
# The zoomed map has this many grid steps for each unit of the full map.
DETAIL = 4


def trace(ring: list, detail: int) -> list:
    scale = SCALE * detail
    points = []
    for lon, lat, *_ in ring:
        point = (round((lon - WEST) * scale), round((NORTH - lat) * scale))
        if points and point == points[-1]:
            continue
        if len(points) > 1:
            (ax, ay), (bx, by) = points[-2:]
            if (bx - ax) * (point[1] - by) == (by - ay) * (point[0] - bx):
                points.pop()
        points.append(point)
    return points


def area(points: list) -> float:
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in pairwise(points))) / 2


def build(root: Path, boundaries: dict, detail: int = 1) -> dict:
    codes = dict(
        duckdb.read_parquet(str(root / "dimensions/dim_region_bps.parquet"))
        .project("iso_3166_2, region_id")
        .fetchall()
    )
    provinces = {}
    for feature in boundaries["features"]:
        shape = feature["geometry"]
        polygons = (
            shape["coordinates"] if shape["type"] == "MultiPolygon" else [shape["coordinates"]]
        )
        rings = [
            ring for polygon in polygons if area(ring := trace(polygon[0], detail)) >= 4 * detail**2
        ]
        main = max(rings, key=area)
        path = ""
        for ring in rings:
            path += f"M{ring[0][0]} {ring[0][1]}l"
            path += " ".join(f"{b[0] - a[0]} {b[1] - a[1]}" for a, b in pairwise(ring)) + "z"
        xs, ys = zip(*main)
        provinces[codes[feature["properties"]["shapeISO"]]] = {
            "path": path.replace(" -", "-"),
            "x": round((min(xs) + max(xs)) / 2),
            "y": round((min(ys) + max(ys)) / 2),
            "small": area(main) < 1600,
        }
    if len(provinces) != 34:
        raise ValueError("Expected 34 provinces")
    return {"width": WIDTH, "height": round((NORTH - SOUTH) * SCALE), "provinces": provinces}


if __name__ == "__main__":
    root, simplified, full = map(Path, sys.argv[1:])
    result = build(root, json.loads(simplified.read_text(encoding="utf-8")))
    detailed = build(root, json.loads(full.read_text(encoding="utf-8")), DETAIL)["provinces"]
    paths = {code: province["path"] for code, province in detailed.items()}
    for name, data in {
        "map.json": result,
        "map-detail.json": {"detail": DETAIL, "paths": paths},
    }.items():
        Path(__file__).with_name(name).write_text(
            json.dumps(data, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8"
        )
