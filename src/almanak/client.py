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
        self._remote: dict[str, str] = {}
        for spec in catalog.list_tables():
            uri = catalog.resolve_uri(spec.qualified_name, mode=mode, curated_dir=self.curated_dir)
            if mode == "hf":
                self._remote[spec.view_name] = uri
            elif Path(uri).is_file():
                self._create_view(spec.view_name, glob.escape(uri))

    def _create_view(self, view: str, uri: str) -> None:
        self.con.execute(
            f"CREATE VIEW {_identifier(view)} AS SELECT * FROM read_parquet({_sql_quote(uri)});"
        )

    def _open_remote(self, query: str) -> None:
        """Create the missing views that a query names. Each new view reads a remote file."""
        text = query.replace('""', '"').lower()
        named = [
            view
            for view in self._remote
            if re.search(rf"(?<!\w){re.escape(view.lower())}(?!\w)", text)
        ]
        if not named:
            return
        # Ask DuckDB each time, because a rollback can remove a view.
        rows = self.con.execute("SELECT LOWER(table_name) FROM information_schema.tables")
        existing = {row[0] for row in rows.fetchall()}
        for view in named:
            if view.lower() in existing:
                continue
            try:
                self._create_view(view, self._remote[view])
            except duckdb.HTTPException as exc:
                if exc.status_code not in (401, 403):
                    raise
                repo = self.catalog.storage.hf_curated_repo
                raise PermissionError(
                    f"Hugging Face refused access to {repo}. Run 'hf auth login' or set a valid "
                    "HF_TOKEN. If the dataset is restricted, request access at "
                    f"https://huggingface.co/datasets/{repo}."
                ) from exc

    def tables(self) -> list[TableSpec]:
        return self.catalog.list_tables()

    def load(self, table_name: str) -> pl.DataFrame:
        spec = self.catalog.get_table(table_name)
        if self.mode == "local":
            path = self.catalog.resolve_local_path(
                spec.qualified_name, curated_dir=self.curated_dir
            )
            return pl.read_parquet(path, glob=False)
        return self.sql(f"SELECT * FROM {_identifier(spec.view_name)}")

    def scan(self, table_name: str) -> pl.LazyFrame:
        if self.mode != "local":
            return self.load(table_name).lazy()
        path = self.catalog.resolve_local_path(table_name, curated_dir=self.curated_dir)
        return pl.scan_parquet(path, glob=False)

    def sql(self, query: str, params: list[Any] | None = None) -> pl.DataFrame:
        if self._remote:
            self._open_remote(query)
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

        spec = self.catalog.get_table(table)
        view = _identifier(spec.view_name)
        if self._remote:
            self._open_remote(f"SELECT 1 FROM {view}")
        col_names = [row[0] for row in self.con.execute(f"DESCRIBE {view}").fetchall()]
        col_set = set(col_names)
        text_col = "page_text" if "page_text" in col_set else ("text" if "text" in col_set else "")
        if not text_col:
            raise ValueError(f"Table {table!r} has no page_text or text column.")
        text_id = _identifier(text_col)

        meta_clauses: list[str] = []
        meta_params: list[Any] = []
        if ticker:
            if "ticker" not in col_set:
                raise ValueError(
                    f"Table {spec.view_name!r} has no 'ticker' column; omit the ticker filter."
                )
            # DuckDB can skip row groups for an IN list, but not for UPPER(ticker).
            meta_clauses.append(
                f"ticker IN (SELECT DISTINCT ticker FROM {view} WHERE UPPER(ticker) = ?)"
            )
            meta_params.append(ticker.upper())
        if year is not None:
            if "year" not in col_set:
                raise ValueError(
                    f"Table {spec.view_name!r} has no 'year' column; omit the year filter."
                )
            meta_clauses.append("year = ?")
            meta_params.append(year)
        if doc_type:
            if "doc_type" not in col_set:
                raise ValueError(
                    f"Table {spec.view_name!r} has no 'doc_type' column; omit the doc_type filter."
                )
            meta_clauses.append("UPPER(doc_type) = ?")
            meta_params.append(doc_type.upper())

        for term in terms:
            # RE2 scans slowly when the first character class includes İ.
            suffix = term.lstrip("i")
            if suffix and suffix != term:
                meta_clauses.append(
                    f"CASE WHEN regexp_matches({text_id}, ?) THEN regexp_matches({text_id}, ?) "
                    "ELSE false END"
                )
                meta_params.append(_any_case(suffix))
            else:
                meta_clauses.append(f"regexp_matches({text_id}, ?)")
            meta_params.append(_any_case(term))

        # Terms are ASCII, so the bytes removed also count the characters removed.
        score = " + ".join(
            "(strlen(lower_text) - strlen(REPLACE(lower_text, ?, ''))) / ?" for _ in terms
        )
        score_params = [param for term in terms for param in (term, len(term))]

        preferred_meta = [
            "ticker",
            "entity_id",
            "doc_id",
            "pub_id",
            "publication_id",
            "decree_id",
            "institution",
            "title",
            "year",
            "doc_type",
            "filename",
            "page_num",
            "source_sha256",
        ]
        selected_meta = [c for c in preferred_meta if c in col_set]
        meta_select = ", ".join(_identifier(c) for c in selected_meta)
        meta_prefix = f"{meta_select}, " if meta_select else ""

        order_parts = ["match_score DESC"]
        if "year" in col_set:
            order_parts.append("year DESC")
        for col in (
            "ticker",
            "doc_id",
            "pub_id",
            "publication_id",
            "decree_id",
            "page_num",
            "filename",
            "source_sha256",
        ):
            if col in col_set:
                order_parts.append(_identifier(col))

        sql = f"""
            WITH candidates AS (
                SELECT
                    {meta_prefix}{text_id} AS _doc_text,
                    LOWER({text_id}) AS lower_text
                FROM {view}
                WHERE {" AND ".join(meta_clauses)}
            )
            SELECT
                {meta_prefix}CAST({score} AS INTEGER) AS match_score,
                TRIM(
                    SUBSTR(
                        REPLACE(REPLACE(_doc_text, CHR(10), ' '), CHR(13), ' '),
                        GREATEST(1, INSTR(lower_text, ?) - 100),
                        280
                    )
                ) AS snippet
            FROM candidates
            ORDER BY {", ".join(order_parts)}
            LIMIT ?
        """
        all_params = [*meta_params, *score_params, terms[0], limit]
        return self.sql(sql, all_params)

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
    folder = Path(curated_dir) if curated_dir is not None else None
    return Vault(load_catalog(catalog_path), mode=mode, curated_dir=folder, hf_token=hf_token)
