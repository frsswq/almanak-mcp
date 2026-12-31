"""Property-based and invariant tests for historical bug classes and edge cases."""

from __future__ import annotations

import asyncio
import datetime as dt
import decimal
import importlib.util
import io
import json
import random
import tempfile
import unittest
from collections.abc import Sequence
from contextlib import redirect_stderr
from pathlib import Path
from unittest.mock import patch

import duckdb
import polars as pl
from mcp import Client
from mcp.server.mcpserver.exceptions import ToolError

from almanak import load_catalog, open_vault
from almanak.catalog import Catalog, StorageConfig, TableSpec
from almanak.cli import main
from almanak.client import Vault
from almanak.mcp_server import MAX_CHARS, _rows, _select, _session, create_server
from almanak.setup_data import active_data, active_file


def _oracle_rows(
    fetched: Sequence[tuple[object, ...]], columns: list[str], limit: int
) -> dict[str, object]:
    """Reference per-row implementation of _rows for exact equivalence testing."""
    rows: list[object] = []
    output: dict[str, object] = {"columns": columns, "rows": rows, "truncated": False}
    remaining = MAX_CHARS - len(json.dumps(output))
    if remaining < 0:
        raise ToolError("Column names exceed the response limit. Use shorter aliases.")
    for row in fetched:
        if len(rows) == limit:
            output["truncated"] = True
            break
        data = json.dumps(row, default=str, allow_nan=False)
        remaining -= len(data) + (2 if rows else 0)
        if remaining < 0:
            output["truncated"] = True
            break
        rows.append(json.loads(data))
    return output


class PropertyTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.catalog_path = self.root / "catalog.yaml"
        self.catalog_path.write_text(
            "vault_name: prop\n"
            "domains:\n"
            "  documents:\n"
            "    tables:\n"
            "      pages:\n"
            "        path: pages.parquet\n",
            encoding="utf-8",
        )
        rng = random.Random(20261231)
        words = ["inventory", "margin", "revenue", "growth", "cash", "debt", "audit", "risk"]
        tickers = ["AAA", "BBB", "CCC", "DDD"]
        rows = []
        for i in range(120):
            if i % 15 == 0:
                text = None
            else:
                parts = [rng.choice(words) for _ in range(rng.randint(4, 18))]
                if i % 7 == 0:
                    parts[0] = parts[0].upper()
                text = "\n".join(parts[:3]) + "\r\n" + " ".join(parts[3:])
            rows.append(
                {
                    "ticker": rng.choice(tickers),
                    "entity_id": str(i % 4),
                    "year": rng.choice([2023, 2024, 2025]),
                    "doc_type": rng.choice(["AR", "FS"]),
                    "filename": f"doc_{i}.pdf",
                    "page_num": i + 1,
                    "page_text": text,
                    "source_sha256": f"{i:064x}",
                }
            )
        pl.DataFrame(rows).write_parquet(self.root / "pages.parquet")
        self.vault = open_vault(catalog_path=self.catalog_path, curated_dir=self.root)
        self.addCleanup(self.vault.close)
        create_server(self.vault, self.root / "exports")

    def test_select_sandbox_property(self):
        rng = random.Random(101)
        alphabet = ["a", "b", ";", "--", "/*", "*/", "é", "中", "🚀", " ", "1", "?", ":"]
        for _ in range(120):
            payload = "".join(rng.choice(alphabet) for _ in range(rng.randint(0, 24)))
            escaped = payload.replace("'", "''")
            prefix = rng.choice(["", "  ", "/* ; */ ", "-- ;\n"])
            suffix = rng.choice(["", ";", "; -- trailing ;", "; /* c */", "\n-- end"])
            sql = f"{prefix}SELECT '{escaped}' AS val{suffix}"
            with _session(self.vault) as session:
                wrapped = _select(session, sql, 10)
                out = _rows(session.con.execute(wrapped), 10)
                self.assertEqual(out["rows"], [[payload]])

        bad_templates = [
            "SELECT 1; SELECT 2",
            "SELECT 1; DROP VIEW documents__pages",
            "DROP VIEW documents__pages",
            "CREATE TABLE t AS SELECT 1",
            "SET threads = 4",
            "PRAGMA database_list",
            "COPY (SELECT 1) TO 'x.csv'",
            "EXPLAIN SELECT 1",
            "",
            "   ",
            "-- only a comment",
            "/* only block comment */",
            ";",
        ]
        for sql in bad_templates:
            with (
                self.subTest(sql=sql),
                _session(self.vault) as session,
                self.assertRaises(ToolError),
            ):
                _select(session, sql, 10)

    def test_rows_budget_and_oracle_equivalence_property(self):
        rng = random.Random(202)
        con = duckdb.connect(":memory:")
        self.addCleanup(con.close)

        for trial in range(60):
            nrows = rng.choice([0, 1, 5, 25, 100, 300, 1050])
            limit = rng.choice([1, 2, 10, 50, 100, 1000])
            width = rng.choice([1, 10, 80, 600, 4000])
            char = rng.choice(["a", "é", '"', "\\"])
            sql = (
                f"SELECT i AS id, repeat({char!r}, {width}) AS txt, "
                f"DATE '2025-01-01' + CAST(i % 30 AS INTEGER) AS dt, "
                f"CAST(i AS DECIMAL(10, 2)) AS amt, "
                f"CASE WHEN i % 5 = 0 THEN NULL ELSE [i, i + 1] END AS arr "
                f"FROM range({nrows}) t(i) LIMIT {limit + 1}"
            )
            fetched = con.execute(sql).fetchall()
            cols = [c[0] for c in con.execute(sql).description or []]
            expected = _oracle_rows(fetched, cols, limit)
            actual = _rows(con.execute(sql), limit)
            self.assertEqual(actual, expected, f"Mismatch on trial {trial}")
            self.assertLessEqual(len(json.dumps(actual)), MAX_CHARS)
            self.assertLessEqual(len(actual["rows"]), limit)

        # Vary the row width on both sides of the first batch and hit the budget exactly.
        for split in (1, 31, 32, 33, 64):
            sql = f"SELECT repeat('é', IF(i < {split}, 1, 100)) AS txt FROM range(80) t(i)"
            rows = con.execute(sql).fetchall()
            budget = len(json.dumps({"columns": ["txt"], "rows": rows[:split], "truncated": False}))
            for delta in (-1, 0, 1):
                with patch("almanak.mcp_server.MAX_CHARS", budget + delta):
                    output = _rows(con.execute(sql), 80)
                self.assertEqual(len(output["rows"]), split - (delta < 0))
                self.assertTrue(output["truncated"])

        # Special float past limit or past MAX_CHARS must not raise; inside kept rows must raise.
        with self.assertRaises(ValueError):
            _rows(con.execute("SELECT 'inf'::DOUBLE AS x"), 10)
        with self.assertRaises(ValueError):
            _rows(con.execute("SELECT 'nan'::DOUBLE AS x"), 10)
        past_limit = _rows(con.execute("SELECT 1.0 AS x UNION ALL SELECT 'inf'::DOUBLE AS x"), 1)
        self.assertEqual(past_limit, {"columns": ["x"], "rows": [[1.0]], "truncated": True})
        past_chars = _rows(
            con.execute(
                "SELECT repeat('a', 55000) AS s, 1.0 AS x "
                "UNION ALL SELECT repeat('b', 10000) AS s, 2.0 AS x "
                "UNION ALL SELECT 'c' AS s, 'inf'::DOUBLE AS x"
            ),
            10,
        )
        self.assertTrue(past_chars["truncated"])
        self.assertEqual(len(past_chars["rows"]), 1)
        self.assertLessEqual(len(json.dumps(past_chars)), MAX_CHARS)

        # Mixed non-JSON Python types serialize identically to oracle.
        sample = [(dt.date(2025, 6, 1), decimal.Decimal("12.34"), None, True)]
        self.assertEqual(
            _oracle_rows(sample, ["d", "n", "x", "b"], 10),
            {
                "columns": ["d", "n", "x", "b"],
                "rows": [["2025-06-01", "12.34", None, True]],
                "truncated": False,
            },
        )

    def test_catalog_null_sections_and_view_uniqueness_property(self):
        rng = random.Random(303)
        for trial in range(40):
            lines = [f"vault_name: v{trial}"]
            if rng.random() < 0.5:
                lines.append(
                    "storage:" if rng.random() < 0.5 else "storage:\n  hf_curated_repo: org/repo"
                )
            expected_tables: set[str] = set()
            if rng.random() < 0.5:
                lines.append("dimensions:")
                if rng.random() < 0.5:
                    lines.append("  dim_a:\n    path: dim_a.parquet\n    primary_key:")
                    expected_tables.add("dim_a")
            if rng.random() < 0.5:
                lines.append("domains:")
                if rng.random() < 0.5:
                    lines.append("  d1:")
                    if rng.random() < 0.5:
                        lines.append("    tables:")
                    else:
                        lines.append(
                            "    tables:\n      t1:\n        path: t1.parquet\n        join_keys:"
                        )
                        expected_tables.add("d1.t1")
            if rng.random() < 0.5:
                lines.append("manifests:")
                if rng.random() < 0.5:
                    lines.append("  m1:\n    path: m1.parquet")
                    expected_tables.add("m1")
            cat_file = self.root / f"gen_{trial}.yaml"
            cat_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
            cat = load_catalog(cat_file)
            self.assertEqual(set(cat.tables), expected_tables)
            for spec in cat.list_tables():
                self.assertEqual(cat.get_table(spec.qualified_name), spec)
                self.assertEqual(cat.get_table(spec.view_name), spec)

        # Colliding SQL view names must fail closed by construction.
        collision_yaml = self.root / "collision.yaml"
        collision_yaml.write_text(
            "vault_name: col\n"
            "dimensions:\n  a__b:\n    path: a.parquet\n"
            "domains:\n  a:\n    tables:\n      b:\n        path: b.parquet\n",
            encoding="utf-8",
        )
        with self.assertRaises(ValueError):
            load_catalog(collision_yaml)

        with self.assertRaises(ValueError):
            Catalog(
                "x",
                "",
                StorageConfig(),
                {
                    "a": TableSpec("a", "dup", "a.parquet", "dimension", None, (), (), ""),
                    "b": TableSpec("b", "dup", "b.parquet", "manifest", None, (), (), ""),
                },
                self.root,
            )

        for bad_yaml in ("", "null", "- a\n- b\n", "description: missing vault name\n"):
            p = self.root / "bad.yaml"
            p.write_text(bad_yaml, encoding="utf-8")
            with self.assertRaises(ValueError):
                load_catalog(p)

        # Directory at a table's rel_path must be skipped cleanly by Vault.
        dir_root = self.root / "dir_case"
        (dir_root / "fake.parquet").mkdir(parents=True)
        pl.DataFrame({"id": [1]}).write_parquet(dir_root / "real.parquet")
        dir_cat = dir_root / "catalog.yaml"
        dir_cat.write_text(
            "vault_name: dir\n"
            "domains:\n  d:\n    tables:\n"
            "      fake:\n        path: fake.parquet\n"
            "      real:\n        path: real.parquet\n",
            encoding="utf-8",
        )
        with open_vault(catalog_path=dir_cat, curated_dir=dir_root) as v:
            self.assertEqual(v.sql("SELECT id FROM d__real").to_dicts(), [{"id": 1}])

    def test_search_docs_oracle_and_metamorphic_property(self):
        rng = random.Random(404)
        vocab = [
            "inventory",
            "margin",
            "revenue",
            "growth",
            "cash",
            "debt",
            "audit",
            "risk",
            "missingword",
        ]
        for _ in range(40):
            terms = [rng.choice(vocab) for _ in range(rng.randint(1, 3))]
            query = " ".join(t.upper() if rng.random() < 0.5 else t for t in terms)
            ticker = rng.choice([None, "AAA", "bbb", "CCC"])
            year = rng.choice([None, 2023, 2024, 2025])
            doc_type = rng.choice([None, "AR", "fs"])
            limit = rng.randint(1, 15)

            actual = self.vault.search_docs(
                query, ticker=ticker, year=year, doc_type=doc_type, limit=limit
            )
            self.assertLessEqual(actual.height, limit)
            scores = actual["match_score"].to_list()
            self.assertEqual(scores, sorted(scores, reverse=True))

            # Metamorphic: case-insensitivity and duplicated terms produce identical scores & page order.
            dup_query = f"{query.lower()} {terms[0].upper()}"
            dup_res = self.vault.search_docs(
                dup_query, ticker=ticker, year=year, doc_type=doc_type, limit=limit
            )
            self.assertEqual(actual.to_dicts(), dup_res.to_dicts())

            # Order invariance for page set and scores when terms are reversed (snippet uses terms[0]).
            rev_query = " ".join(reversed(terms))
            rev_res = self.vault.search_docs(
                rev_query, ticker=ticker, year=year, doc_type=doc_type, limit=limit
            )
            self.assertEqual(
                actual.drop("snippet").to_dicts(),
                rev_res.drop("snippet").to_dicts(),
            )

    def test_active_data_fails_closed_on_malformed_pointers(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            with patch("pathlib.Path.home", return_value=home):
                pointer = active_file()
                pointer.parent.mkdir(parents=True)
                for payload in (
                    "{bad json",
                    "[]",
                    "{}",
                    json.dumps({"path": "relative/path"}),
                    json.dumps({"path": 123}),
                    json.dumps({"path": str(home / "does-not-exist")}),
                ):
                    pointer.write_text(payload, encoding="utf-8")
                    with self.assertRaises(ValueError):
                        active_data()

    def test_search_filter_matches_lower_for_every_character(self):
        # Exhaustive: these are the only characters outside ASCII that LOWER makes ASCII.
        found = self.vault.con.execute(
            "SELECT list(i ORDER BY i) FROM range(128, 1114112) t(i) "
            "WHERE i NOT BETWEEN 55296 AND 57343 AND unicode(LOWER(CHR(i::INTEGER))) < 128"
        ).fetchone()
        self.assertEqual(found, ([0x130, 0x212A],))

        rng = random.Random(505)
        letters = ["i", "I", "İ", "ı", "k", "K", "\u212a", "s", "S", "ſ", "a", ".", "-", "_", " "]
        pages = ["".join(rng.choices(letters, k=rng.randint(0, 12))) for _ in range(600)]
        # Equal keys: only the file name and hash can decide the order.
        pl.DataFrame(
            {
                "ticker": ["AAA"] * 600,
                "entity_id": ["1"] * 600,
                "year": [2025] * 600,
                "doc_type": ["AR"] * 600,
                "filename": [f"{rng.randrange(40)}.pdf" for _ in pages],
                "page_num": [1] * 600,
                "page_text": pages,
                "source_sha256": rng.sample([f"{i:064x}" for i in range(600)], 600),
            }
        ).write_parquet(self.root / "pages.parquet", row_group_size=50)
        with open_vault(catalog_path=self.catalog_path, curated_dir=self.root) as vault:
            for _ in range(80):
                term = "".join(rng.choices("iks.-_a", k=rng.randint(2, 4)))
                hits = vault.search_docs(term, limit=600)
                expected = vault.con.execute(
                    "SELECT source_sha256, LOWER(page_text) FROM documents__pages "
                    "WHERE CONTAINS(LOWER(page_text), ?) ORDER BY 1",
                    [term],
                ).fetchall()
                self.assertEqual(
                    sorted(hits.select("source_sha256", "match_score").rows()),
                    [(sha, text.count(term)) for sha, text in expected],
                    term,
                )
                keys = hits.select(-pl.col("match_score"), "filename", "source_sha256").rows()
                self.assertEqual(keys, sorted(keys))

    def test_remote_tables_open_only_when_a_query_names_them(self):
        rng = random.Random(707)
        names = ["dim", "dim_region", "Region", "a.b", 'q"t', "d__dim"]
        tables = {}
        for i, name in enumerate(names):
            pl.DataFrame({"id": [i]}).write_parquet(self.root / f"{i}.parquet")
            tables[name] = TableSpec(name, name, f"{i}.parquet", "manifest", None, (), (), "")
        catalog = Catalog("x", "", StorageConfig("owner/data"), tables, self.root)

        def local(_self, name, **_):
            return str(self.root / tables[name].rel_path)

        def opened(vault):
            rows = vault.con.execute("SELECT table_name FROM information_schema.tables")
            return {row[0] for row in rows.fetchall()}

        with (
            patch("huggingface_hub.get_token", return_value=None),
            patch.object(Catalog, "resolve_uri", local),
        ):
            for _ in range(60):
                with Vault(catalog, mode="hf") as vault:
                    used = set()
                    self.assertEqual(opened(vault), used)
                    for name in rng.choices(names, k=4):
                        used.add(name)
                        expected = [{"id": names.index(name)}]
                        if rng.random() < 0.3:
                            self.assertEqual(vault.load(name).to_dicts(), expected)
                        else:
                            quoted = rng.choice([name, name.upper()]).replace('"', '""')
                            result = vault.sql(f'SELECT id FROM "{quoted}" WHERE id >= ?', [0])
                            self.assertEqual(result.to_dicts(), expected)
                        self.assertEqual(opened(vault), used)
            with Vault(catalog, mode="hf") as vault:
                vault.con.execute("BEGIN")
                vault.load("dim")
                vault.con.execute("ROLLBACK")
                self.assertEqual(vault.load("dim").to_dicts(), [{"id": 0}])

    def test_remote_access_errors_tell_the_user_to_sign_in(self):
        spec = TableSpec("t", "t", "t.parquet", "manifest", None, (), (), "")
        catalog = Catalog("x", "", StorageConfig("owner/data"), {"t": spec}, self.root)
        with (
            patch("huggingface_hub.get_token", return_value=None),
            Vault(catalog, mode="hf") as vault,
        ):
            for status in (401, 403, 404, 429, 500):
                error = duckdb.HTTPException("raw")
                error.status_code = status
                with patch.object(Vault, "_create_view", side_effect=error):
                    if status in (401, 403):
                        with self.assertRaisesRegex(PermissionError, "hf auth login.*owner/data"):
                            vault.load("t")
                    else:
                        with self.assertRaises(duckdb.HTTPException):
                            vault.load("t")

    def test_catalog_tables_never_replace_each_other(self):
        rng = random.Random(606)
        names = ["a", "A", "b", "a__b", "A__b", "a.b"]
        for trial in range(150):
            views, lines = [], ["vault_name: v"]
            for section in ("dimensions", "manifests"):
                picked = rng.sample(names, rng.randint(0, 2))
                views += picked
                lines.append(f"{section}:")
                lines += [f"  {name}: {{path: {name}.parquet}}" for name in picked]
            if domain := rng.choice(["", "a", "A"]):
                views.append(f"{domain}__b")
                lines.append(f"domains: {{{domain}: {{tables: {{b: {{path: b.parquet}}}}}}}}")
            path = self.root / "names.yaml"
            path.write_text("\n".join(lines), encoding="utf-8")
            qualified = [
                v.replace("__b", ".b") if i == len(views) - 1 and domain else v
                for i, v in enumerate(views)
            ]
            if len({v.lower() for v in views}) == len(views) == len(set(qualified)):
                self.assertEqual(len(load_catalog(path).tables), len(views), trial)
            else:
                with self.assertRaises(ValueError, msg=lines):
                    load_catalog(path)

    def test_bad_catalogs_and_files_give_a_message(self):
        path = self.root / "bad.yaml"
        for body in (
            "[",
            "dimensions: [a]",
            "dimensions: {a: }",
            "dimensions: {a: {}}",
            "domains: {a: {tables: 3}}",
            "storage: 3",
            "dimensions: {1: {path: a}}",
        ):
            path.write_text(f"vault_name: v\n{body}\n", encoding="utf-8")
            with self.subTest(body=body), self.assertRaisesRegex(ValueError, "Invalid catalog"):
                load_catalog(path)
        (self.root / "pages.parquet").write_bytes(b"not parquet")
        with redirect_stderr(io.StringIO()) as errors:
            args = ["--catalog", str(self.catalog_path), "--curated-dir", str(self.root), "mcp"]
            self.assertEqual(main(args), 1)
        self.assertIn("pages.parquet", errors.getvalue())

    def test_catalog_names_round_trip_or_fail_before_open(self):
        for name in ("a", "quoted name", "a__b", "a.b"):
            for section in ("dimensions", "manifests"):
                self.catalog_path.write_text(
                    f"vault_name: v\n{section}:\n  {name}: {{path: x}}\n  '{name}': {{path: y}}\n"
                )
                with self.subTest(name=name, section=section), self.assertRaises(ValueError):
                    load_catalog(self.catalog_path)

            # A SQL alias can also be another table's qualified name.
            for second in (f"{name}__b", f"{name}__other"):
                self.catalog_path.write_text(
                    f"vault_name: v\ndomains:\n  {name}: {{tables: {{b.c: {{path: x}}}}}}\n"
                    f"  {second}: {{tables: {{c: {{path: y}}}}}}\n"
                )
                if second == f"{name}__b":
                    with self.assertRaises(ValueError):
                        load_catalog(self.catalog_path)
                else:
                    catalog = load_catalog(self.catalog_path)
                    for table in catalog.list_tables():
                        self.assertIs(catalog.get_table(table.view_name), table)
                        self.assertIs(catalog.get_table(table.qualified_name), table)

    def test_folder_names_are_not_patterns(self):
        pages = (self.root / "pages.parquet").read_bytes()
        for name in ("my [data]", "a*b", "a?b", "[a]b", "it's"):
            for folder in (name, "acb", "ab"):  # The patterns above also match the last two.
                (self.root / folder).mkdir(exist_ok=True)
                (self.root / folder / "pages.parquet").write_bytes(pages)
            folder = self.root / name
            with (
                self.subTest(name=name),
                open_vault(catalog_path=self.catalog_path, curated_dir=folder) as vault,
            ):
                create_server(vault)
                sql = vault.sql("SELECT count(*) FROM documents__pages").item()
                self.assertEqual(sql, 120)
                self.assertEqual(vault.load("documents.pages").height, 120)
                self.assertEqual(vault.scan("documents.pages").collect().height, 120)

    def test_each_export_gives_a_full_file_or_a_reason(self):
        values = [
            "1::HUGEINT",
            "1.5::DECIMAL(38, 2)",
            "INTERVAL 1 DAY",
            "'x'::BLOB",
            "'101'::BIT",
            "MAP {1: 2}",
            "[1]",
            "{'a': 1}",
            "uuid()",
            "TIME '10:00'",
            "NULL",
            "'nan'::DOUBLE",
            "1::BIGNUM",
            "MAP {DATE '2025-01-01': 1}",
        ]
        folder = self.root / "types"
        server = create_server(
            open_vault(catalog_path=self.catalog_path, curated_dir=self.root), folder
        )

        async def check():
            async with Client(server) as client:
                files = 0
                for value in values:
                    sql = f"SELECT {value} AS v FROM range(3)"
                    result = await client.call_tool("query", {"sql": sql})
                    if result.is_error:
                        self.assertIn("query: ", result.content[0].text, value)
                    for file_format, read in (("csv", pl.read_csv), ("parquet", pl.read_parquet)):
                        args = {"sql": sql, "file_format": file_format}
                        result = await client.call_tool("export_query", args)
                        if result.is_error:
                            self.assertIn("export_query: ", result.content[0].text, value)
                        else:
                            files += 1
                            self.assertEqual(read(result.structured_content["file"]).height, 3)
                self.assertGreater(files, len(values))
                self.assertEqual(len(list(folder.iterdir())), files)

        asyncio.run(check())

    def test_snapshot_keeps_totals_and_rejects_unknown_provinces(self):
        path = Path(__file__).parents[1] / "demo/snapshot.py"
        spec = importlib.util.spec_from_file_location("snapshot", path)
        assert spec and spec.loader
        snapshot = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(snapshot)
        rng = random.Random(707)
        old, new = ["3100", "9100", "9400"], ["9200", "9500", "9600", "9700"]
        con = duckdb.connect()
        self.addCleanup(con.close)
        con.execute(
            "CREATE TABLE regions AS SELECT unnest(?) AS region_id, unnest(?) AS is_post_2022_papua",
            [old + new, [False] * 3 + [True] * 4],
        )
        con.execute("CREATE TABLE sources AS SELECT 'x' AS source_sha256, 'u' AS source_origin")
        side = {
            "table": "facts",
            "select": "SELECT *, 'x' AS source_sha256, false AS partial FROM facts",
        }
        for trial in range(40):
            values = {code: rng.randint(0, 99) for code in rng.sample(old + new, rng.randint(1, 7))}
            bad = trial % 4 == 0
            rows = {**values, "9999": 1} if bad else values
            pl.DataFrame(
                {"region_id": list(rows), "year": [2025] * len(rows), "value": list(rows.values())}
            ).write_parquet(self.root / "facts.parquet")
            for direct in (True, False):
                if bad:
                    with self.assertRaises(ValueError):
                        snapshot._query_side(con, self.root, side, [2025], direct)
                    continue
                out = snapshot._query_side(con, self.root, side, [2025], direct)
                expected = {c: v for c, v in values.items() if c in old}
                if not direct:
                    for code in set(values) & set(new):
                        home = "9100" if code == "9200" else "9400"
                        expected[home] = expected.get(home, 0) + values[code]
                self.assertEqual({code: row[0] for (code, _), row in out.items()}, expected)
