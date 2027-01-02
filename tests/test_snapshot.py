"""Exercise the public investment calculation without a private vault."""

import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

import polars as pl

from demo import snapshot


class InvestmentSnapshotTests(unittest.TestCase):
    def test_quarterly_sources_and_precision(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder) / "curated"
            raw = Path(folder) / "raw" / "bkpm_investment"
            raw.mkdir(parents=True)
            for name in ("domains/bkpm_investment", "dimensions", "manifests"):
                (root / name).mkdir(parents=True)
            pl.DataFrame({"region_id": ["5100"], "is_post_2022_papua": [False]}).write_parquet(
                root / "dimensions/dim_region_bps.parquet"
            )
            pl.DataFrame({"region_id": ["5100"], "province_raw": ["Bali"]}).write_parquet(
                root / "domains/bkpm_investment/realization_granular.parquet"
            )
            manifest = []
            for quarter, usd in enumerate(("0", "0.000166", "0.000166", "0.000166"), 1):
                path = raw / f"bkpm_2025_Q{quarter}.zip"
                csv = (
                    "periode,provinsi,status_penanaman_modal,investasi_us_ribu,investasi_rp_juta,tki\n"
                    f"2025 - Triwulan {quarter},Bali,PMA,{usd},1,1\n"
                )
                if quarter == 1:
                    csv += "2025 - Triwulan 1,Bali,PMDN,10,6,1\n"
                with ZipFile(path, "w") as archive:
                    archive.writestr("report.csv", csv)
                manifest.append(
                    {
                        "rel_path": f"bkpm_investment/{path.name}",
                        "source_type": "bkpm_quarterly_zip",
                        "source_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                        "source_origin": f"https://data.bkpm.go.id/{quarter}",
                    }
                )
            pl.DataFrame(manifest).write_parquet(root / "manifests/source_manifest.parquet")
            questions = [
                item
                for item in json.loads(snapshot.REGISTRY_PATH.read_text())["questions"]
                if item["id"] in ("investment", "investment_per_job")
            ]
            for item in questions:
                item["build"]["years"] = [2025, 2025]
            registry = root / "registry.json"
            registry.write_text(json.dumps({"questions": questions}))
            with patch.object(snapshot, "REGISTRY_PATH", registry):
                data = snapshot.build_indicators(root, {"5100": "Bali"})
                # USD 0.498 rounds to 0. Rounding each quarter to cents first gives 0.51.
                self.assertEqual(data["investment"]["series"]["5100"][2025], 0)
                self.assertEqual(data["investment_per_job"]["series"]["5100"][2025], 2_000_000)
                for item in questions:
                    refs = data[item["id"]]["sources"][2025]
                    self.assertEqual(
                        {data["_sources"][idx][0] for idx in refs},
                        {row["source_sha256"] for row in manifest},
                    )
                (raw / "bkpm_2025_Q2.zip").write_bytes(b"changed")
                with self.assertRaisesRegex(ValueError, "source hash.*2025_Q2"):
                    snapshot.build_indicators(root, {"5100": "Bali"})


class PublishedIndicatorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        registry = json.loads(snapshot.REGISTRY_PATH.read_text())
        cls.questions = {item["id"]: item for item in registry["questions"]}
        cls.data = json.loads(snapshot.REGISTRY_PATH.with_name("indicators.json").read_text())

    def test_tkdn_uses_only_the_general_export(self):
        item = self.questions["tkdn_certificates"]
        # A product can appear twice in the general file. Neither subset adds a row.
        with snapshot.duckdb.connect(config={"threads": 1}) as con:
            con.execute("CREATE TABLE facts(region_id VARCHAR, year INT, kind VARCHAR, source_sha256 VARCHAR)")
            for count in (0, 1, 2, 7):
                con.execute("DELETE FROM facts")
                con.execute("INSERT INTO facts SELECT '3200', 2025, 'tkdn', 'general' FROM range(?)", [count])
                for kind in ("tkdn_ik", "jasa"):
                    con.execute("INSERT INTO facts VALUES ('3200', 2025, ?, 'subset'), (NULL, 2025, 'tkdn', 'general')", [kind])
                    rows = con.execute(item["build"]["select"]).fetchall()
                    self.assertEqual(rows, [("3200", 2025, 1, "general")] * count)

        self.assertEqual(item["unit"], "records")
        data = self.data[item["id"]]
        # Row counts from the three annual CSVs, excluding their headers.
        for year, count in (("2024", 35660), ("2025", 26806), ("2026", 19827)):
            self.assertEqual(sum(row[year] or 0 for row in data["series"].values()), count)
            (source,) = data["sources"][year]
            self.assertTrue(self.data["_sources"][source][1].endswith(f"?kind=tkdn&thn={year}"))
