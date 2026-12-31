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


def _validate_and_register_sources(
    source_catalog: list[list[str]],
    source_index: dict[str, int],
    row_sources: list[list[str]],
    hosts: set[str],
    label: str,
    fmt: str,
    context: str,
) -> list[int]:
    ids: list[int] = []
    for sha, url in sorted(row_sources, key=lambda pair: (pair[0] or "", pair[1] or "")):
        u = urlsplit(url or "")
        if not sha or u.scheme != "https" or u.netloc not in hosts:
            raise ValueError(f"Check {context} source: {sha} / {url}")
        idx = source_index.get(sha)
        if idx is None:
            idx = len(source_catalog)
            source_index[sha] = idx
            source_catalog.append([sha, url, label, fmt])
        elif source_catalog[idx][1] != url:
            raise ValueError(f"Conflicting URL for SHA {sha}")
        if idx not in ids:
            ids.append(idx)
    if not ids:
        raise ValueError(f"Missing sources for {context}")
    return ids


def _query_side(
    con: duckdb.DuckDBPyConnection,
    root: Path,
    table: str,
    select_sql: str,
    years: list[int],
    mode: str,
) -> dict[tuple[str, int], tuple[float, bool, list[list[str]]]]:
    con.read_parquet(str(root / f"{table}.parquet")).create_view("facts", replace=True)
    if mode == "direct":
        sql = f"""
            SELECT f.region_id AS code,
                   f.year,
                   any_value(f.value) AS val,
                   count(*) AS cnt,
                   bool_or(f.partial) AS is_partial,
                   count(*) FILTER (
                     WHERE f.value IS NULL OR r.region_id IS NULL
                   ) AS invalid,
                   list(DISTINCT [f.source_sha256, m.source_origin]) AS row_sources
            FROM ({select_sql}) f
            LEFT JOIN regions r USING (region_id)
            LEFT JOIN sources m USING (source_sha256)
            WHERE f.year IN (SELECT unnest(?)) AND NOT r.is_post_2022_papua
            GROUP BY 1, 2
            ORDER BY 1, 2
        """
    else:
        sql = f"""
            SELECT CASE WHEN NOT r.is_post_2022_papua THEN f.region_id
                        WHEN f.region_id = '9200' THEN '9100' ELSE '9400' END AS code,
                   f.year,
                   sum(f.value) AS val,
                   count(*) AS cnt,
                   bool_or(f.partial) AS is_partial,
                   count(*) FILTER (
                     WHERE f.value IS NULL OR f.value < 0 OR r.region_id IS NULL
                   ) AS invalid,
                   list(DISTINCT [f.source_sha256, m.source_origin]) AS row_sources
            FROM ({select_sql}) f
            LEFT JOIN regions r USING (region_id)
            LEFT JOIN sources m USING (source_sha256)
            WHERE f.year IN (SELECT unnest(?))
            GROUP BY 1, 2
            ORDER BY 1, 2
        """
    out: dict[tuple[str, int], tuple[float, bool, list[list[str]]]] = {}
    for code, year, value, cnt, is_partial, invalid, row_sources in con.execute(sql, [years]).fetchall():
        if invalid or not row_sources:
            raise ValueError(f"Invalid rows in {table} for {code}/{year}")
        if mode == "direct" and cnt != 1:
            raise ValueError(f"Expected 1 row in {table} for {code}/{year}, got {cnt}")
        out[(code, int(year))] = (float(value), bool(is_partial), row_sources)
    return out


def _compact_year_sources(per_year: dict[int, dict[str, list[int]]], years: list[int]) -> dict[int, object]:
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
        y_start, y_end = spec["years"]
        years = list(range(y_start, y_end + 1))
        digits = int(spec["digits"])
        series: dict[str, dict[int, float | int | None]] = {
            code: {year: None for year in years} for code in region_codes
        }
        per_year_sources: dict[int, dict[str, list[int]]] = {}
        partial: list[list[object]] = []

        if spec["type"] in ("sum", "direct"):
            rows = _query_side(con, root, spec["table"], spec["select"], years, spec["type"])
            hosts = set(spec["hosts"])
            label = item["sourceLabel"]
            fmt = item["sourceFormat"]
            for (code, year), (value, is_partial, row_sources) in sorted(rows.items()):
                if code not in series:
                    raise ValueError(f"Unknown province {code} in {name}")
                ids = _validate_and_register_sources(
                    source_catalog, source_index, row_sources, hosts, label, fmt, f"{name}/{code}/{year}"
                )
                per_year_sources.setdefault(year, {})[code] = ids
                series[code][year] = round(value, digits) if digits else round(value)
                if is_partial:
                    partial.append([code, year])
        elif spec["type"] == "ratio":
            num_spec = spec["numerator"]
            den_spec = spec["denominator"]
            num_rows = _query_side(con, root, num_spec["table"], num_spec["select"], years, "sum")
            den_rows = _query_side(con, root, den_spec["table"], den_spec["select"], years, "sum")
            scale = float(spec["scale"])
            num_hosts = set(num_spec["hosts"])
            den_hosts = set(den_spec["hosts"])
            for (code, year), (num_val, num_partial, num_sources) in sorted(num_rows.items()):
                if code not in series:
                    raise ValueError(f"Unknown province {code} in {name}")
                den = den_rows.get((code, year))
                if den is None:
                    continue
                den_val, den_partial, den_sources = den
                if den_val <= 0:
                    continue
                ids = _validate_and_register_sources(
                    source_catalog,
                    source_index,
                    num_sources,
                    num_hosts,
                    num_spec["sourceLabel"],
                    num_spec["sourceFormat"],
                    f"{name}:num/{code}/{year}",
                )
                for idx in _validate_and_register_sources(
                    source_catalog,
                    source_index,
                    den_sources,
                    den_hosts,
                    den_spec["sourceLabel"],
                    den_spec["sourceFormat"],
                    f"{name}:den/{code}/{year}",
                ):
                    if idx not in ids:
                        ids.append(idx)
                per_year_sources.setdefault(year, {})[code] = ids
                ratio_val = (num_val * scale) / den_val
                series[code][year] = round(ratio_val, digits) if digits else round(ratio_val)
                if num_partial or den_partial:
                    partial.append([code, year])
        else:
            raise ValueError(f"Unknown build type {spec['type']} for {name}")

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
