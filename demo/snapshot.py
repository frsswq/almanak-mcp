"""Build a public sample from an approved local Almanak snapshot."""

import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

import duckdb

FOODS = {"cat_1": "rice", "cat_2": "chicken", "cat_3": "beef", "cat_4": "eggs", "cat_10": "sugar"}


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


INDICATORS = {
    "investment": (
        "domains/bkpm_investment/realization_province_annual",
        """SELECT region_id, year, total_investasi_usd AS value, source_sha256,
                  quarters_reported < 4 AS partial
           FROM facts WHERE status_penanaman_modal = 'PMA'""",
        range(2014, 2026),
        "data.bkpm.go.id",
        0,
        False,
    ),
    "fires": (
        "domains/sipongi_fires/burned_area_province",
        """SELECT region_id, year, burned_area_ha AS value, source_sha256, false AS partial
           FROM facts""",
        range(2014, 2026),
        "opsroom.sipongidata.my.id",
        2,
        False,
    ),
    "layoffs": (
        "domains/kemnaker_labor/phk_layoffs",
        """SELECT region_id, year, layoffs_ytd AS value, source_sha256, false AS partial
           FROM facts WHERE month = 12""",
        range(2023, 2026),
        "satudata.kemnaker.go.id",
        0,
        False,
    ),
    "housing": (
        "domains/bp_tapera/flpp_by_geography",
        """SELECT region_id, year, units AS value, source_sha256, false AS partial
           FROM facts""",
        range(2014, 2026),
        "opendata.tapera.go.id",
        0,
        False,
    ),
    "transfers": (
        "domains/kemenkeu_djpk/tkdd_province",
        """SELECT region_id, year, realization_idr AS value, source_sha256, false AS partial
           FROM facts WHERE line_order = 0""",
        range(2018, 2026),
        "djpk.kemenkeu.go.id",
        0,
        True,
    ),
}


def build_indicators(root: Path, regions: dict) -> dict:
    """Total each statistic by year, with provinces created in 2022 in their original province."""
    con = duckdb.connect(config={"threads": 1})
    con.read_parquet(str(root / "dimensions/dim_region_bps.parquet")).create_view("regions")
    con.read_parquet(str(root / "manifests/source_manifest.parquet")).create_view("sources")
    result = {}
    for name, (table, facts, years, host, digits, per_province) in INDICATORS.items():
        con.read_parquet(str(root / f"{table}.parquet")).create_view("facts", replace=True)
        rows = con.execute(
            f"""
            SELECT CASE WHEN NOT r.is_post_2022_papua THEN f.region_id
                        WHEN f.region_id = '9200' THEN '9100' ELSE '9400' END AS code,
                   f.year, sum(f.value), bool_or(f.partial), count(*) FILTER (
                     WHERE f.value IS NULL OR f.value < 0 OR r.region_id IS NULL),
                   list(DISTINCT [f.source_sha256, m.source_origin] ORDER BY f.source_sha256)
            FROM ({facts}) f LEFT JOIN regions r USING (region_id)
            LEFT JOIN sources m USING (source_sha256)
            WHERE f.year IN (SELECT unnest(?)) GROUP BY 1, 2 ORDER BY 1, 2
            """,
            [list(years)],
        ).fetchall()
        sources, partial = {}, []
        series = {code: {year: None for year in years} for code in sorted(regions)}
        for code, year, value, is_partial, invalid, row_sources in rows:
            if invalid or not row_sources:
                raise ValueError(f"Check {name} for {code}/{year}")
            for sha, url in row_sources:
                u = urlsplit(url or "")
                if not sha or u.scheme != "https" or u.netloc != host:
                    raise ValueError(f"Check {name} source for {code}/{year}")
            if per_province:
                sources.setdefault(year, {})[code] = row_sources
            else:
                if len(row_sources) != 1:
                    raise ValueError(f"Check {name} for {code}/{year}")
                if sources.setdefault(year, row_sources[0]) != row_sources[0]:
                    raise ValueError(f"Inconsistent {name} source in {year}")
            series[code][year] = round(float(value), digits) if digits else round(value)
            if is_partial:
                partial.append([code, year])
        if set(sources) != set(years) or set(series) != set(regions):
            raise ValueError(f"Incomplete {name} data")
        result[name] = {"sources": sources, "series": series, "partial": partial}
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
