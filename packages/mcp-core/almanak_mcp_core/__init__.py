"""Shared tool registration and read-only DuckDB execution for both Almanak servers."""

from __future__ import annotations

import copy
import glob
import threading
from collections.abc import Callable, Generator
from contextlib import contextmanager, nullcontext
from pathlib import Path
from typing import Any, Literal, Protocol, TypeVar
from uuid import uuid4

import duckdb
import polars as pl
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations

MAX_ROWS = 1_000
MAX_EXPORT = 1_000_000
MAX_CHARS = 60_000
READ_ONLY = ToolAnnotations(
    read_only_hint=True, destructive_hint=False, idempotent_hint=True, open_world_hint=False
)
WRITES_NEW_FILE = ToolAnnotations(
    read_only_hint=False, destructive_hint=False, idempotent_hint=False, open_world_hint=False
)


class Vault(Protocol):
    con: duckdb.DuckDBPyConnection

    def sql(self, query: str) -> pl.DataFrame: ...


V = TypeVar("V", bound=Vault)


@contextmanager
def session(vault: V, timeout: float = 30) -> Generator[V]:
    """Give each request its own cursor and deadline."""
    current = copy.copy(vault)
    current.con = vault.con.cursor()
    expired = threading.Event()

    def stop() -> None:
        expired.set()
        current.con.interrupt()

    timer = threading.Timer(timeout, stop)
    timer.daemon = True
    timer.start()
    try:
        yield current
    except (duckdb.Error, pl.exceptions.PolarsError, OSError, TypeError, ValueError) as exc:
        if expired.is_set():
            raise ToolError(
                f"The query took more than {timeout:g} seconds. Add filters or aggregate the data."
            ) from exc
        raise ToolError(str(exc)) from exc
    finally:
        timer.cancel()
        timer.join()
        current.con.close()


def select(session: Vault, sql: str, limit: int) -> str:
    statements = session.con.extract_statements(sql)
    if len(statements) != 1 or statements[0].type != duckdb.StatementType.SELECT:
        raise ToolError("Use one read-only SELECT statement.")
    # Drop the terminator before adding a limit. DuckDB token positions are byte offsets.
    text = statements[0].query
    encoded = text.encode()
    for offset, kind in duckdb.tokenize(text):
        if kind == duckdb.token_type.operator and encoded[offset : offset + 1] == b";":
            text = encoded[:offset].decode()
            break
    return f"SELECT * FROM (\n{text}\n) LIMIT {limit + 1}"


class Service:
    """Use the same limits, file permissions and transport with either catalog adapter."""

    def __init__(
        self,
        vault: Any,
        *,
        export_dir: Path | None = None,
        timeout_s: float = 30,
        remote: bool = False,
    ):
        self.vault = vault
        self.remote = remote
        self.export_dir = export_dir or Path.home() / "almanak-exports"
        self.timeout_s = timeout_s
        self._query_lock = threading.RLock() if remote else nullcontext()
        paths = set()
        self.tables = {}
        for spec in vault.tables():
            path = vault.catalog.resolve_local_path(spec.qualified_name, vault.curated_dir)
            if path.is_file():
                self.tables[spec.view_name] = spec
                absolute = str(path.absolute())
                paths.update((absolute, glob.escape(absolute), str(path.resolve())))
        con = vault.con
        con.execute("SET threads = 2")
        con.execute("SET memory_limit = ?", ["512MB" if remote else "2GB"])
        con.execute("SET temp_directory = ''")
        con.execute("SET python_enable_replacements = false")
        con.execute("SET allowed_paths = ?", [sorted(paths)])
        con.execute("SET enable_external_access = false")
        con.execute("SET lock_configuration = true")
        self.columns: dict[str, list[tuple[str, str]]] = {}
        for view, column, dtype in con.execute(
            "SELECT table_name, column_name, data_type FROM duckdb_columns() "
            "WHERE NOT internal ORDER BY table_name, column_index"
        ).fetchall():
            self.columns.setdefault(view, []).append((column, dtype))

    def close(self) -> None:
        self.vault.close()

    @contextmanager
    def _session(self) -> Generator[Any]:
        with self._query_lock, session(self.vault, self.timeout_s) as cursor:
            yield cursor

    def _result(self, result: duckdb.DuckDBPyConnection, limit: int) -> dict[str, Any]:
        raise NotImplementedError

    def _sql_error(self, error: ToolError, sql: str) -> str:
        return str(error)

    def query(self, sql: str, limit: int = 100) -> dict[str, Any]:
        """Run one DuckDB SELECT. Return up to 1,000 rows. Check truncated before reporting totals."""
        limit = max(1, min(limit, MAX_ROWS))
        try:
            with self._session() as cursor:
                return self._result(cursor.con.execute(select(cursor, sql, limit)), limit)
        except ToolError as exc:
            raise ToolError(self._sql_error(exc, sql)) from exc

    def export_query(
        self, sql: str, file_format: Literal["csv", "parquet"] = "csv"
    ) -> dict[str, Any]:
        """Save up to one million rows from a SELECT to a new file on the user's computer."""
        if self.remote:
            raise ToolError("Exports are only available over stdio.")
        if file_format not in ("csv", "parquet"):
            raise ToolError("Use csv or parquet.")
        try:
            with self._session() as cursor:
                result = cursor.sql(select(cursor, sql, MAX_EXPORT))
                rows = result.head(MAX_EXPORT)
                if file_format == "csv" and any(
                    t.is_nested() or t == pl.Binary for t in rows.dtypes
                ):
                    raise ToolError("Use Parquet for nested and binary columns.")
                self.export_dir.mkdir(parents=True, exist_ok=True)
                path = self.export_dir / f"almanak_{uuid4().hex}.{file_format}"
                output = path.open("xb")
                try:
                    with output:
                        if file_format == "csv":
                            rows.write_csv(output)
                        else:
                            rows.write_parquet(output)
                except BaseException:
                    path.unlink(missing_ok=True)
                    raise
        except ToolError as exc:
            raise ToolError(self._sql_error(exc, sql)) from exc
        return {
            "file": str(path),
            "row_count": rows.height,
            "truncated": result.height > MAX_EXPORT,
            "columns": rows.columns,
        }

    def server(
        self,
        instructions: str,
        *,
        find_tables: Callable,
        describe_table: Callable,
        search_docs: Callable,
        get_source: Callable,
        descriptions: dict[str, str] | None = None,
        version: str = "",
    ) -> MCPServer:
        """Bind the actual service methods, including guest metering overrides."""
        server = MCPServer(
            "almanak",
            title="Almanak",
            instructions=instructions,
            version=version,
            log_level="WARNING",
        )
        for name, tool in {
            "find_tables": find_tables,
            "describe_table": describe_table,
            "query": self.query,
            "search_docs": search_docs,
            "get_source": get_source,
        }.items():
            server.tool(
                name=name, annotations=READ_ONLY, description=(descriptions or {}).get(name)
            )(tool)
        if not self.remote:
            server.tool(
                annotations=WRITES_NEW_FILE, description=(descriptions or {}).get("export_query")
            )(self.export_query)
        return server
