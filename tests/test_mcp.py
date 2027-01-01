"""Check the public CLI and MCP tools without changing a user's MCP settings."""

from __future__ import annotations

import asyncio
import io
import json
import shlex
import sys
import tempfile
import time
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

import duckdb
import polars as pl
from almanak_mcp_core import session
from mcp import Client
from mcp.server.mcpserver.exceptions import ToolError

from almanak import open_vault
from almanak.cli import main
from almanak.mcp_server import create_server


class DeadlineTests(unittest.TestCase):
    def test_deadline_stops_a_query_and_keeps_the_connection(self):
        class Db:
            con = duckdb.connect()

        db = Db()
        self.addCleanup(db.con.close)
        db.con.execute("SET threads = 1")
        slow = "SELECT sum(hash(a.i * b.i)) FROM range({0}) a(i), range({0}) b(i)"
        for timeout in (0.05, 0.2):
            start = time.monotonic()
            message = f"more than {timeout:g} seconds"
            with self.assertRaisesRegex(ToolError, message), session(db, timeout) as cursor:
                cursor.con.execute(slow.format(40_000)).fetchall()
            self.assertLess(time.monotonic() - start, timeout + 1)
            with session(db, 30) as cursor:
                self.assertEqual(cursor.con.execute("SELECT 42").fetchone(), (42,))


class ConfigTests(unittest.TestCase):
    def test_demo_registration(self):
        commands = {
            "pi": "pi mcp add almanak-demo --",
            "codex": "codex mcp add almanak-demo --",
            "claude": "claude mcp add --scope user almanak-demo --",
            "antigravity": "agy mcp add almanak-demo --",
            "grok": "grok mcp add almanak-demo --",
            "gemini": "gemini mcp add --scope user almanak-demo",
            "opencode": "opencode mcp add almanak-demo --global --",
        }
        for client, prefix in commands.items():
            with self.subTest(client=client), patch("subprocess.run") as run:
                args = ["--demo", "mcp-config", client]
                with redirect_stdout(io.StringIO()) as out:
                    self.assertEqual(main(args), 0)
                run.assert_not_called()
                cmd = [*prefix.split(), sys.executable]
                if client == "gemini":
                    cmd.append("--")
                cmd.extend(["-P", "-m", "almanak.cli", "--demo", "mcp"])
                self.assertEqual(shlex.split(out.getvalue()), cmd)
                run.return_value.returncode = 4
                self.assertEqual(main([*args, "--apply"]), 4)
                run.assert_called_once_with(cmd, check=False)

    def test_json_settings_keep_paths(self):
        for client, key in [
            ("cursor", "mcpServers"),
            ("json", "mcpServers"),
            ("vscode", "servers"),
        ]:
            with self.subTest(client=client), redirect_stdout(io.StringIO()) as out:
                main(["--curated-dir", "my data", "mcp-config", client])
                entry = json.loads(out.getvalue())[key]["almanak"]
                self.assertEqual(entry["command"], sys.executable)
                self.assertEqual(
                    entry["args"][-5:],
                    [
                        "--catalog",
                        str(Path("catalog.yaml").resolve()),
                        "--curated-dir",
                        str(Path("my data").resolve()),
                        "mcp",
                    ],
                )

    def test_demo_query(self):
        async def check(server, mode):
            async with Client(server, mode=mode) as client:
                tools = {tool.name: tool for tool in (await client.list_tools()).tools}
                self.assertEqual(
                    set(tools),
                    {
                        "find_tables",
                        "describe_table",
                        "query",
                        "export_query",
                        "search_docs",
                        "get_source",
                    },
                )
                self.assertEqual(
                    {
                        k
                        for k, t in tools.items()
                        if not (t.annotations and t.annotations.read_only_hint)
                    },
                    {"export_query"},
                )
                result = await client.call_tool("find_tables", {"query": "orders"})
                self.assertEqual(result.structured_content["tables"][0]["table"], "shop__orders")
                schema = await client.call_tool("describe_table", {"table": "shop.orders"})
                self.assertIn("quantity", schema.structured_content["columns"])
                sql = "SELECT item, sum(quantity) FROM shop__orders GROUP BY item ORDER BY item; -- units"
                result = await client.call_tool("query", {"sql": sql})
                self.assertFalse(result.is_error, result.content)
                self.assertEqual(
                    result.structured_content["rows"], [["notebook", 2], ["pencil", 7]]
                )
                content = result.content[0]
                assert content.type == "text"
                self.assertEqual(json.loads(content.text), result.structured_content)

        def run(server, transport):
            self.assertEqual(transport, "stdio")
            asyncio.run(check(server, "auto"))
            asyncio.run(check(server, "legacy"))

        with patch("almanak.mcp_server.MCPServer.run", run):
            self.assertEqual(main(["--demo", "mcp"]), 0)


class CatalogTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        catalog = self.root / "catalog.yaml"
        catalog.write_text("""vault_name: test
domains:
  documents:
    tables:
      pages:
        path: pages.parquet
      missing:
        path: missing.parquet
manifests:
  source_manifest:
    path: manifest.parquet
""")
        self.sha = "a" * 64
        pl.DataFrame(
            {
                "ticker": ["ABC"],
                "entity_id": ["1"],
                "year": [2025],
                "doc_type": ["AR"],
                "filename": ["a.pdf"],
                "page_num": [4],
                "page_text": ["Inventory levels"],
                "source_sha256": [self.sha],
            }
        ).write_parquet(self.root / "pages.parquet")
        pl.DataFrame({"source_sha256": [self.sha], "source_name": ["a.pdf"]}).write_parquet(
            self.root / "manifest.parquet"
        )
        self.vault = open_vault(catalog_path=catalog, curated_dir=self.root)
        self.addCleanup(self.vault.close)
        self.server = create_server(self.vault, self.root / "exports")

    async def test_pages_and_sources(self):
        async with Client(self.server) as client:
            pages = await client.call_tool("search_docs", {"query": "inventory"})
            self.assertFalse(pages.is_error, pages.content)
            page = pages.structured_content["pages"][0]
            self.assertEqual(page["page_num"], 4)
            source = await client.call_tool("get_source", {"source_sha256": page["source_sha256"]})
            self.assertEqual(source.structured_content["rows"], [[self.sha, "a.pdf"]])
            missing = await client.call_tool("describe_table", {"table": "documents.missing"})
            self.assertTrue(missing.is_error)

    async def test_export_collision_keeps_the_original_file(self):
        with patch("almanak_mcp_core.uuid4") as uuid:
            uuid.return_value.hex = "collision"
            async with Client(self.server) as client:
                for fmt in ("csv", "parquet"):
                    args = {"sql": "SELECT 1 AS id", "file_format": fmt}
                    first = await client.call_tool("export_query", args)
                    path = Path(first.structured_content["file"])
                    original = path.read_bytes()
                    for sql in ("SELECT 2 AS id", "SELECT 'abc' AS txt"):
                        args["sql"] = sql
                        result = await client.call_tool("export_query", args)
                        self.assertTrue(result.is_error)
                        self.assertEqual(path.read_bytes(), original)

    async def test_read_limits_and_exports(self):
        secret = self.root / "unlisted.txt"
        secret.write_text("unlisted")
        async with Client(self.server) as client:
            for sql in (
                f"SELECT * FROM read_text('{secret}')",
                "DROP VIEW documents__pages",
                "SELECT 1; SELECT 2",
                "SET enable_external_access = true",
                f"COPY (SELECT 1) TO '{self.root}/new.csv'",
            ):
                for tool in ("query", "export_query"):
                    with self.subTest(sql=sql, tool=tool):
                        result = await client.call_tool(tool, {"sql": sql})
                        self.assertTrue(result.is_error)
            self.assertFalse((self.root / "new.csv").exists())
            self.assertFalse((self.root / "exports").exists())
            for sql in ("SELECT * FROM range(2000)", "SELECT repeat('é', 60000) AS t"):
                result = await client.call_tool("query", {"sql": sql, "limit": 5000})
                self.assertTrue(result.structured_content["truncated"])
                self.assertLessEqual(len(json.dumps(result.structured_content)), 60_000)
            for fmt, read in [("csv", pl.read_csv), ("parquet", pl.read_parquet)]:
                result = await client.call_tool(
                    "export_query",
                    {
                        "sql": "SELECT page_num FROM documents__pages",
                        "file_format": fmt,
                    },
                )
                self.assertFalse(result.is_error, result.content)
                self.assertEqual(read(result.structured_content["file"]).item(), 4)

    async def test_ergonomic_discovery_profiles_generic_docs_and_sql_hints(self):
        pl.DataFrame(
            {
                "doc_id": ["rep_2025"],
                "year": [2025],
                "page_num": [8],
                "text": ["Danantara dividend payout"],
                "source_sha256": [self.sha],
            }
        ).write_parquet(self.root / "alt_pages.parquet")
        cat = self.root / "ergo_catalog.yaml"
        cat.write_text(
            """vault_name: ergo
dimensions:
  dim_entity:
    path: dim_entity.parquet
    primary_key: [entity_id]
domains:
  documents:
    tables:
      pages:
        path: pages.parquet
        join_keys: [entity_id]
  reports:
    tables:
      alt_pages:
        path: alt_pages.parquet
manifests:
  source_manifest:
    path: manifest.parquet
""",
            encoding="utf-8",
        )
        pl.DataFrame({"entity_id": ["1"], "hq_region_id": ["3100"]}).write_parquet(
            self.root / "dim_entity.parquet"
        )
        with open_vault(catalog_path=cat, curated_dir=self.root) as vault:
            server = create_server(vault, self.root / "exports")
            async with Client(server) as client:
                # Partial match fallback prevents zero-hit dead-ends on extra entity words.
                found = await client.call_tool("find_tables", {"query": "Jakarta pages"})
                self.assertTrue(found.structured_content["partial_match"])
                self.assertIn(
                    "documents__pages", [t["table"] for t in found.structured_content["tables"]]
                )
                # describe_table includes profile stats and join targets.
                desc = (
                    await client.call_tool("describe_table", {"table": "documents.pages"})
                ).structured_content
                self.assertEqual(desc["row_count"], 1)
                self.assertEqual(desc["year_range"], [2025, 2025])
                self.assertEqual(desc["join_targets"]["entity_id"], "dim_entity")
                self.assertEqual(
                    desc["join_targets"]["source_sha256"], "get_source / source_manifest"
                )
                # search_docs works on tables using `text` + `doc_id` without `ticker`.
                alt = await client.call_tool(
                    "search_docs",
                    {"query": "danantara dividend", "table": "reports__alt_pages", "year": 2025},
                )
                self.assertFalse(alt.is_error, alt.content)
                self.assertEqual(alt.structured_content["pages"][0]["doc_id"], "rep_2025")
                bad_filter = await client.call_tool(
                    "search_docs",
                    {"query": "danantara", "table": "reports__alt_pages", "ticker": "ABC"},
                )
                self.assertTrue(bad_filter.is_error)
                self.assertIn("no 'ticker' column", bad_filter.content[0].text)
                # SQL errors include recovery hints for dotted names and missing columns.
                dot_err = await client.call_tool("query", {"sql": "SELECT * FROM documents.pages"})
                self.assertTrue(dot_err.is_error)
                self.assertIn("documents__pages", dot_err.content[0].text)
                col_err = await client.call_tool(
                    "query", {"sql": "SELECT sha256 FROM documents__pages"}
                )
                self.assertTrue(col_err.is_error)
                self.assertIn("source_sha256", col_err.content[0].text)
