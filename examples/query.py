from pathlib import Path
from tempfile import TemporaryDirectory

import polars as pl

from almanak import open_vault

root = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as folder:
    orders = pl.read_csv(root / "examples/orders.csv")
    orders.write_parquet(Path(folder) / "orders.parquet")
    with open_vault(catalog_path=root / "catalog.yaml", curated_dir=folder) as vault:
        result = vault.sql(
            "SELECT item, sum(quantity)::BIGINT AS units FROM shop__orders GROUP BY item ORDER BY item"
        )
        print(result)
