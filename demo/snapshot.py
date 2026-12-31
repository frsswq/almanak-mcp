"""Build public snapshot and indicator files from an approved local Almanak vault."""

import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

import duckdb

FOODS = {"cat_1": "rice", "cat_2": "chicken", "cat_3": "beef", "cat_4": "eggs", "cat_10": "sugar"}
REGISTRY_PATH = Path(__file__).with_name("registry.json")


def build(root: Path) -> dict:
    con = duckdb.connect(config={"threads": 1})
    for alias, table in {
        "prices": "domains/bi_macro/food_price_daily",
        "wages": "domains/kemnaker_labor/ump_historical",
        "regions": "dimensions/dim_region_bps",
        "sources": "manifests/source_manifest",
    }.items():
        con.read_parquet(str(root / f"{table}.parquet")).create_view(alias)
    rows = con.execute(
        """
        WITH daily AS (
          SELECT region_id, year, commodity_id, source_sha256, sum(price_idr) AS total,
                 count(*) AS observations, count(DISTINCT date) AS days,
                 count(*) FILTER (WHERE price_idr IS NULL OR price_idr <= 0
                   OR price_idr <> round(price_idr)) AS invalid_prices
          FROM prices
          WHERE market_type_id = '1' AND unit = 'kg' AND currency_code = 'IDR'
            AND year BETWEEN 2018 AND 2025 AND region_id IS NOT NULL
            AND commodity_id IN (SELECT unnest(?))
          GROUP BY ALL
        )
        SELECT p.region_id, r.province_name, p.year, p.commodity_id, p.total,
               p.observations, p.days, p.invalid_prices, w.ump_monthly_idr, w.source_sha256, m.source_origin,
               p.source_sha256, b.source_origin
        FROM daily p JOIN wages w USING (region_id, year)
        JOIN regions r ON p.region_id = r.region_id
        JOIN sources m ON w.source_sha256 = m.source_sha256
        JOIN sources b ON p.source_sha256 = b.source_sha256
        ORDER BY 1, 3, 4
        """,
        [list(FOODS)],
    ).fetchall()
    result = {"regions": {}, "wageSources": {}, "series": {}}
    for code, name, year, item, total, n, days, invalid, wage, wh, wu, ph, pu in rows:
        if invalid or not (n == days and 200 <= days <= 366 and total > 0 and wage > 0):
            raise ValueError(f"Check observations for {code}/{year}/{item}")
        for url, host in ((wu, "satudata.kemnaker.go.id"), (pu, "www.bi.go.id")):
            u = urlsplit(url)
            if u.scheme != "https" or u.netloc != host:
                raise ValueError("Unexpected source URL")
        result["regions"][code] = name.title().replace("Dki ", "DKI ").replace("Di ", "DI ")
        if result["wageSources"].setdefault(year, [wh, wu]) != [wh, wu]:
            raise ValueError("Inconsistent wage source")
        entry = (
            result["series"]
            .setdefault(code, {})
            .setdefault(year, {"wage": wage, "source": [ph, pu], "prices": {}})
        )
        if entry["source"] != [ph, pu] or FOODS[item] in entry["prices"] or entry["wage"] != wage:
            raise ValueError("Inconsistent province record")
        entry["prices"][FOODS[item]] = [int(total), n]
    if len(result["regions"]) != 34 or len(rows) != 34 * 8 * len(FOODS):
        raise ValueError("Expected eight years of prices in 34 provinces")
    return result


def _register_sources(
    catalog: list[list[str]], index: dict[str, int], rows: list[list[str]], side: dict, context: str
) -> list[int]:
    ids: list[int] = []
    for sha, url in sorted(rows, key=lambda pair: (pair[0] or "", pair[1] or "")):
        u = urlsplit(url or "")
        if not sha or u.scheme != "https" or u.netloc not in side["hosts"]:
            raise ValueError(f"Check {context} source: {sha} / {url}")
        idx = index.setdefault(sha, len(catalog))
        if idx == len(catalog):
            catalog.append([sha, url, side["sourceLabel"], side["sourceFormat"]])
        elif catalog[idx][1] != url:
            raise ValueError(f"Conflicting URL for SHA {sha}")
        ids.append(idx)
    return ids


def _query_side(
    con: duckdb.DuckDBPyConnection, root: Path, side: dict, years: list[int], direct: bool
) -> dict[tuple[str, int], tuple[float, bool, list[list[str]]]]:
    """Read one value for each province and year.

    Direct figures cannot be added, so leave out the four provinces created in Papua in 2022.
    Add all other figures to the original province.
    """
    table = side["table"]
    con.read_parquet(str(root / f"{table}.parquet")).create_view("facts", replace=True)
    original = """CASE WHEN NOT r.is_post_2022_papua THEN f.region_id
                       WHEN f.region_id = '9200' THEN '9100' ELSE '9400' END"""
    sql = f"""
        SELECT {"f.region_id" if direct else original} AS code, f.year, sum(f.value), count(*),
               bool_or(f.partial),
               count(*) FILTER (
                 WHERE f.value IS NULL OR r.region_id IS NULL {"" if direct else "OR f.value < 0"}
               ),
               list(DISTINCT [f.source_sha256, m.source_origin])
        FROM ({side["select"]}) f
        LEFT JOIN regions r USING (region_id)
        LEFT JOIN sources m USING (source_sha256)
        WHERE f.year IN (SELECT unnest(?))
          {"AND r.is_post_2022_papua IS NOT TRUE" if direct else ""}
        GROUP BY 1, 2
        ORDER BY 1, 2
    """
    out: dict[tuple[str, int], tuple[float, bool, list[list[str]]]] = {}
    for code, year, value, count, partial, invalid, sources in con.execute(sql, [years]).fetchall():
        if invalid or (direct and count != 1):
            raise ValueError(f"Check {count} rows in {table} for {code}/{year}")
        out[(code, int(year))] = (float(value), bool(partial), sources)
    return out


def _compact_year_sources(
    per_year: dict[int, dict[str, list[int]]], years: list[int]
) -> dict[int, object]:
    """Store a flat list when every reporting province in a year shares identical sources."""
    compacted: dict[int, object] = {}
    for year in years:
        by_code = per_year.get(year, {})
        if not by_code:
            raise ValueError(f"No sources recorded for year {year}")
        unique = {tuple(ids) for ids in by_code.values()}
        if len(unique) == 1:
            compacted[year] = list(next(iter(unique)))
        else:
            compacted[year] = {code: by_code[code] for code in sorted(by_code)}
    return compacted


def build_indicators(root: Path, regions: dict) -> dict:
    """Build every registered indicator from demo/registry.json."""
    registry = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
    con = duckdb.connect(config={"threads": 1})
    con.read_parquet(str(root / "dimensions/dim_region_bps.parquet")).create_view("regions")
    con.read_parquet(str(root / "manifests/source_manifest.parquet")).create_view("sources")

    source_catalog: list[list[str]] = []
    source_index: dict[str, int] = {}
    result: dict[str, object] = {"_sources": source_catalog}
    region_codes = sorted(regions)

    for item in registry["questions"]:
        if item["kind"] != "indicator":
            continue
        name = item["id"]
        spec = item["build"]
        years = list(range(spec["years"][0], spec["years"][1] + 1))
        digits = spec["digits"] or None
        series: dict[str, dict[int, float | int | None]] = {
            code: {year: None for year in years} for code in region_codes
        }
        per_year_sources: dict[int, dict[str, list[int]]] = {}
        partial: list[list[object]] = []

        if spec["type"] == "ratio":
            sides = [spec["numerator"], spec["denominator"]]
        elif spec["type"] in ("sum", "direct"):
            sides = [{**item, **spec}]
        else:
            raise ValueError(f"Unknown build type {spec['type']} for {name}")
        first, *rest = [
            _query_side(con, root, side, years, spec["type"] == "direct") for side in sides
        ]
        for (code, year), row in first.items():
            if code not in series:
                raise ValueError(f"Unknown province {code} in {name}")
            parts = [row, *(rows[code, year] for rows in rest if (code, year) in rows)]
            if len(parts) < len(sides) or any(part[0] <= 0 for part in parts[1:]):
                continue
            ids = [
                idx
                for side, part in zip(sides, parts)
                for idx in _register_sources(
                    source_catalog, source_index, part[2], side, f"{name}/{code}/{year}"
                )
            ]
            per_year_sources.setdefault(year, {})[code] = list(dict.fromkeys(ids))
            value = row[0] if len(parts) == 1 else row[0] * float(spec["scale"]) / parts[1][0]
            series[code][year] = round(value, digits)
            if any(part[1] for part in parts):
                partial.append([code, year])

        compacted = _compact_year_sources(per_year_sources, years)
        if set(compacted) != set(years) or set(series) != set(regions):
            raise ValueError(f"Incomplete {name} data")
        result[name] = {"sources": compacted, "series": series, "partial": partial}

    return result


def write(name: str, data: dict) -> None:
    Path(__file__).with_name(name).write_text(
        json.dumps(data, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    curated = Path(sys.argv[1])
    snapshot = build(curated)
    write("snapshot.json", snapshot)
    write("indicators.json", build_indicators(curated, snapshot["regions"]))
