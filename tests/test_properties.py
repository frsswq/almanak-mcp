"""Property-based and invariant tests for historical bug classes and edge cases."""

from __future__ import annotations

import datetime as dt
import decimal
import json
import random
import tempfile
import unittest
from collections.abc import Sequence
from pathlib import Path
from unittest.mock import patch

import duckdb
import polars as pl
from mcp.server.mcpserver.exceptions import ToolError

from almanak import load_catalog, open_vault
from almanak.catalog import Catalog, StorageConfig, TableSpec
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

        # Special float past limit or past MAX_CHARS must not raise; inside kept rows must raise.
        with self.assertRaises(ValueError):
            _rows(con.execute("SELECT 'inf'::DOUBLE AS x"), 10)
        with self.assertRaises(ValueError):
            _rows(con.execute("SELECT 'nan'::DOUBLE AS x"), 10)
        past_limit = _rows(
            con.execute("SELECT 1.0 AS x UNION ALL SELECT 'inf'::DOUBLE AS x"), 1
        )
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
            {"columns": ["d", "n", "x", "b"], "rows": [["2025-06-01", "12.34", None, True]], "truncated": False},
        )

    def test_catalog_null_sections_and_view_uniqueness_property(self):
        rng = random.Random(303)
        for trial in range(40):
            lines = [f"vault_name: v{trial}"]
            if rng.random() < 0.5:
                lines.append("storage:" if rng.random() < 0.5 else "storage:\n  hf_curated_repo: org/repo")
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
                        lines.append("    tables:\n      t1:\n        path: t1.parquet\n        join_keys:")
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

        # Directory at a table's rel_path must be skipped cleanly by Vault._register_views.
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
        vocab = ["inventory", "margin", "revenue", "growth", "cash", "debt", "audit", "risk", "missingword"]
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
