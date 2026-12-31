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


if __name__ == "__main__":
    data = build(Path(sys.argv[1]))
    Path(__file__).with_name("snapshot.json").write_text(
        json.dumps(data, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8"
    )
