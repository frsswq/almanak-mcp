<img src="assets/almanak.svg" width="80" height="80" alt="" />

# Almanak

*Indonesia, in facts and figures.*

Almanak is a private data lakehouse for research on Indonesia.
It brings official statistics, company filings, and other primary sources together so analysts can compare data across companies, industries, regions, and years.

## How Almanak organizes the data

The data lake keeps the original files separate from the Parquet tables prepared for analysis.
Almanak checks each table against its catalog and uses common identifiers to connect records across sources.
For example, analysts can group companies by the province of their headquarters and compare those groups with regional statistics.

Each fact in a table carries the SHA-256 hash of its source file.
A source manifest links that hash to the original file so analysts can trace a result back to the evidence.

## Python SDK

This repository contains the SDK and a fictional sample dataset.
The private data lake requires separate access.

Use DuckDB SQL and Polars to query Parquet files from a YAML catalog.
The SDK runs on Python 3.11 or later.

## Run the example

From the repository root, run the following command with uv.

```sh
uv run python examples/query.py
```

The example converts three fictional orders to a temporary Parquet file.
It prints totals of 2 notebooks and 7 pencils.

## Query your own files

Install the package from this checkout with `pip install .`.
Use [catalog.yaml](catalog.yaml) as a template.
By default, the SDK reads `catalog.yaml` from the current directory and looks for files in `data/curated/` beside the catalog.
Set `curated_dir` to use another directory.

For the example catalog, put an `orders.parquet` file with the columns in [orders.csv](examples/orders.csv) in that directory.

```python
from almanak import open_vault

with open_vault(catalog_path="catalog.yaml") as vault:
    print(vault.tables())
    print(vault.load("shop.orders"))
    print(vault.scan("shop.orders").select("item").collect())
    print(vault.sql("SELECT * FROM shop__orders WHERE quantity > ?", [2]))
```

Use a dot between the domain and table in Python.
Use two underscores in SQL.
The SDK skips missing local files when it creates SQL views.
Only use trusted catalogs and SQL.

## Remote files

Install with `pip install '.[hf]'`.
Add the following section at the top level of your catalog.

```yaml
storage:
  hf_curated_repo: owner/dataset
```

Replace `owner/dataset` with your Hugging Face dataset ID.
Use paths relative to the dataset root and call `open_vault(mode="hf")`.
For restricted datasets, set `HF_TOKEN` in your environment or sign in with the Hugging Face CLI.
Remote scans load the table into memory before they return a Polars LazyFrame.

## Search document pages

Call `vault.search_docs("inventory", table="documents.pages")` with a table that has one row per page.
It must contain `ticker`, `entity_id`, `year`, `doc_type`, `filename`, `page_num`, `source_sha256`, and `page_text`.
The search returns pages that contain all terms and sorts them by the number of matches.
