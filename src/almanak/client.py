"""Zero-ETL DuckDB and Polars consumer SDK for Almanak."""

from __future__ import annotations

import glob
import re
from pathlib import Path
from typing import Any, Self

import duckdb
import polars as pl

from almanak.catalog import Catalog, TableSpec, VaultMode, load_catalog


def _identifier(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _sql_quote(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def _any_case(term: str) -> str:
    """Match the same text as LOWER(text). Only İ and the Kelvin sign also become ASCII letters."""
    extra = {"i": "İ", "k": "\u212a"}
    return "".join(
        f"[{c}{c.upper()}{extra.get(c, '')}]" if c.isalpha() else re.escape(c) for c in term
    )


def _relation_to_polars(rel: duckdb.DuckDBPyRelation) -> pl.DataFrame:
    """Convert a DuckDB relation to Polars via the Arrow C Stream interface without pyarrow."""
    arrow_out = pl.from_arrow(rel)
    if isinstance(arrow_out, pl.Series):
        return arrow_out.struct.unnest()
    return arrow_out


class Vault:
    """Zero-ETL analytical client over local or Hugging Face Parquet."""

    def __init__(
        self,
        catalog: Catalog,
        *,
        mode: VaultMode = "local",
        curated_dir: Path | None = None,
        hf_token: str | None = None,
    ) -> None:
        self.catalog = catalog
        self.mode = mode
        self.curated_dir = curated_dir if curated_dir is not None else catalog.default_curated_dir
        self.con = duckdb.connect(database=":memory:")
        if mode == "hf":
            from huggingface_hub import get_token

            if token := hf_token or get_token():
                self.con.execute(
                    "CREATE OR REPLACE SECRET almanak_hf "
                    f"(TYPE huggingface, TOKEN {_sql_quote(token)});"
                )
        self._register_views()

    def _register_views(self) -> None:
        for spec in self.catalog.list_tables():
            uri = self.catalog.resolve_uri(
                spec.qualified_name,
                mode=self.mode,
                curated_dir=self.curated_dir,
            )
            if self.mode == "local":
                if not Path(uri).is_file():
                    continue
                uri = glob.escape(uri)
            self.con.execute(
                f"CREATE OR REPLACE VIEW {_identifier(spec.view_name)} AS SELECT * FROM read_parquet({_sql_quote(uri)});"
            )

    def tables(self) -> list[TableSpec]:
        return self.catalog.list_tables()

    def load(self, table_name: str) -> pl.DataFrame:
        spec = self.catalog.get_table(table_name)
        if self.mode == "local":
            path = self.catalog.resolve_local_path(
                spec.qualified_name, curated_dir=self.curated_dir
            )
            return pl.read_parquet(path, glob=False)
        return _relation_to_polars(self.con.sql(f"SELECT * FROM {_identifier(spec.view_name)}"))

    def scan(self, table_name: str) -> pl.LazyFrame:
        if self.mode != "local":
            return self.load(table_name).lazy()
        path = self.catalog.resolve_local_path(table_name, curated_dir=self.curated_dir)
        return pl.scan_parquet(path, glob=False)

    def sql(self, query: str, params: list[Any] | None = None) -> pl.DataFrame:
        rel = self.con.sql(query) if params is None else self.con.sql(query, params=params)
        return _relation_to_polars(rel)

    def search_docs(
        self,
        query: str,
        *,
        table: str = "documents.pages",
        ticker: str | None = None,
        year: int | None = None,
        doc_type: str | None = None,
        limit: int = 10,
    ) -> pl.DataFrame:
        """Find terms in a table of document pages."""
        if limit < 1:
            raise ValueError("limit must be >= 1.")
        terms = list(
            dict.fromkeys(t.lower() for t in re.findall(r"[A-Za-z0-9_.\-/]+", query) if len(t) >= 2)
        )
        if not terms:
            raise ValueError("Search query must contain at least one 2+ character term.")

        view = _identifier(self.catalog.get_table(table).view_name)
        meta_clauses: list[str] = []
        meta_params: list[Any] = []
        if ticker:
            # DuckDB can skip row groups for an IN list, but not for UPPER(ticker).
            meta_clauses.append(
                f"ticker IN (SELECT DISTINCT ticker FROM {view} WHERE UPPER(ticker) = ?)"
            )
            meta_params.append(ticker.upper())
        if year is not None:
            meta_clauses.append("year = ?")
            meta_params.append(year)
        if doc_type:
            meta_clauses.append("UPPER(doc_type) = ?")
            meta_params.append(doc_type.upper())

        for term in terms:
            # A pattern that starts with [iIİ] scans slowly, so first look for the rest of the term.
            meta_clauses.append(
                "CASE WHEN regexp_matches(page_text, ?) THEN regexp_matches(page_text, ?) "
                "ELSE false END"
            )
            meta_params.extend([_any_case(term.lstrip("i") or term), _any_case(term)])

        score_parts = [
            "(LENGTH(lower_text) - LENGTH(REPLACE(lower_text, ?, ''))) / ?" for _ in terms
        ]
        score_params: list[Any] = []
        for term in terms:
            score_params.extend([term, len(term)])

        sql = f"""
            WITH candidates AS (
                SELECT
                    ticker, entity_id, year, doc_type, filename, page_num, source_sha256,
                    page_text, LOWER(page_text) AS lower_text
                FROM {view}
                WHERE {" AND ".join(meta_clauses)}
            )
            SELECT
                ticker, entity_id, year, doc_type, filename, page_num, source_sha256,
                CAST({" + ".join(score_parts)} AS INTEGER) AS match_score,
                TRIM(
                    SUBSTR(
                        REPLACE(REPLACE(page_text, CHR(10), ' '), CHR(13), ' '),
                        GREATEST(1, INSTR(lower_text, ?) - 100),
                        280
                    )
                ) AS snippet
            FROM candidates
            ORDER BY match_score DESC, year DESC, ticker, page_num, filename, source_sha256
            LIMIT ?
        """
        all_params = [*meta_params, *score_params, terms[0], limit]
        return _relation_to_polars(self.con.sql(sql, params=all_params))

    def close(self) -> None:
        self.con.close()

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()


def open_vault(
    *,
    curated_dir: Path | str | None = None,
    mode: VaultMode = "local",
    catalog_path: Path | str | None = None,
    hf_token: str | None = None,
) -> Vault:
    catalog = load_catalog(catalog_path)
    resolved_dir = Path(curated_dir) if curated_dir is not None else catalog.default_curated_dir
    return Vault(catalog, mode=mode, curated_dir=resolved_dir, hf_token=hf_token)
