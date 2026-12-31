"""Exercise authentication, snapshot activation, and offline MCP registration."""

from __future__ import annotations

import hashlib
import io
import json
import shutil
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import polars as pl
from huggingface_hub.errors import HfHubHTTPError

from almanak import load_catalog
from almanak.cli import main
from almanak.setup_data import CATALOG_FILE, active_data, active_file

CATALOG_TEXT = """
vault_name: almanak
storage: {hf_curated_repo: frsswq/almanak}
dimensions:
  dim_entity: {path: tables/001.parquet, primary_key: [entity_id]}
manifests:
  source_manifest: {path: tables/002.parquet, primary_key: [source_sha256]}
"""


class SetupTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        self.enterContext(patch("pathlib.Path.home", return_value=self.home))
        self.output = self.enterContext(redirect_stdout(io.StringIO()))
        self.errors = self.enterContext(redirect_stderr(io.StringIO()))
        self.token = self.enterContext(
            patch("huggingface_hub.get_token", return_value="test-token")
        )
        self.login = self.enterContext(patch("huggingface_hub.login"))
        self.api = self.enterContext(patch("huggingface_hub.HfApi"))
        self.download = self.enterContext(patch("huggingface_hub.snapshot_download"))
        self.candidate = self.home / "candidate"
        self.candidate.mkdir()
        (self.candidate / CATALOG_FILE).write_text(CATALOG_TEXT, encoding="utf-8")
        self.enterContext(
            patch(
                "huggingface_hub.hf_hub_download",
                side_effect=lambda *_, **__: str(self.candidate / CATALOG_FILE),
            )
        )
        self.catalog = load_catalog(self.candidate / CATALOG_FILE)
        self.entity = self.catalog.resolve_local_path("dim_entity", self.candidate)
        self.manifest = self.catalog.resolve_local_path("source_manifest", self.candidate)
        self.entity.parent.mkdir(parents=True, exist_ok=True)
        self.manifest.parent.mkdir(parents=True, exist_ok=True)
        pl.DataFrame({"entity_id": ["TEST"]}).write_parquet(self.entity)
        pl.DataFrame({"source_sha256": ["a" * 64]}).write_parquet(self.manifest)
        self.download.return_value = str(self.candidate)
        self.set_revision("abc123")

    def set_revision(self, revision):
        files = []
        for table in self.catalog.list_tables():
            digest = hashlib.sha256((self.candidate / table.rel_path).read_bytes()).hexdigest()
            files.append(
                SimpleNamespace(rfilename=table.rel_path, lfs=SimpleNamespace(sha256=digest))
            )
        self.api.return_value.dataset_info.return_value = SimpleNamespace(
            sha=revision, siblings=files
        )

    def test_setup_and_offline_startup(self):
        self.assertEqual(main(["mcp-setup"]), 0)
        self.login.assert_not_called()
        self.api.assert_called_once_with(token="test-token")
        self.api.return_value.dataset_info.assert_called_once_with(
            "frsswq/almanak", files_metadata=True
        )
        args = self.download.call_args.kwargs
        self.assertEqual(args["revision"], "abc123")
        self.assertEqual(args["token"], "test-token")
        self.assertCountEqual(
            args["allow_patterns"], [CATALOG_FILE, "tables/001.parquet", "tables/002.parquet"]
        )
        catalog, folder = active_data()
        self.assertEqual((catalog.tables, folder), (self.catalog.tables, self.candidate))
        self.assertNotIn("test-token", active_file().read_text() + self.output.getvalue())
        with redirect_stdout(io.StringIO()) as stdout:
            self.assertEqual(main(["mcp-config"]), 0)
        config = json.loads(stdout.getvalue())["mcpServers"]["almanak"]
        self.assertEqual(config["args"][-2:], ["--indonesia", "mcp"])
        self.assertNotIn("test-token", stdout.getvalue())
        with patch("subprocess.run") as register:
            register.return_value.returncode = 0
            self.assertEqual(main(["mcp-config", "codex", "--apply"]), 0)
            self.assertEqual(register.call_args.args[0][-2:], ["--indonesia", "mcp"])
            self.assertNotIn("test-token", str(register.call_args))
        with patch("almanak.mcp_server.run_server") as run:
            self.assertEqual(main(config["args"][-2:]), 0)
            catalog, folder = run.call_args.args
            self.assertEqual((catalog.tables, folder), (self.catalog.tables, self.candidate))
        self.token.assert_called_once()
        for source in (["--demo"], ["--catalog", "my catalog.yaml"]):
            with redirect_stdout(io.StringIO()) as stdout:
                self.assertEqual(main([*source, "mcp-config"]), 0)
            self.assertNotIn("--indonesia", stdout.getvalue())
        self.assertNotIn("test-token", self.errors.getvalue())

    def test_update_reuses_registration(self):
        self.assertEqual(main(["mcp-setup"]), 0)
        with redirect_stdout(io.StringIO()) as stdout:
            self.assertEqual(main(["mcp-config"]), 0)
        args = json.loads(stdout.getvalue())["mcpServers"]["almanak"]["args"][-2:]
        previous = self.candidate
        self.candidate = self.home / "updated"
        shutil.copytree(previous, self.candidate)
        self.set_revision("abc456")
        self.download.return_value = str(self.candidate)
        self.assertEqual(main(["mcp-setup"]), 0)
        self.assertEqual(json.loads(active_file().read_text())["revision"], "abc456")
        with patch("almanak.mcp_server.run_server") as run:
            self.assertEqual(main(args), 0)
            catalog, folder = run.call_args.args
            self.assertEqual((catalog.tables, folder), (self.catalog.tables, self.candidate))

    def test_bad_update_keeps_last_working_copy(self):
        active_file().parent.mkdir(parents=True)
        old = json.dumps({"revision": "old", "path": str(self.home / "previous")})
        active_file().write_text(old)
        self.manifest.unlink()
        self.assertEqual(main(["mcp-setup"]), 1)
        self.assertIn("Missing", self.errors.getvalue())
        self.assertEqual(active_file().read_text(), old)
        pl.DataFrame({"bad": [1]}).write_parquet(self.manifest)
        self.assertEqual(main(["mcp-setup"]), 1)
        self.assertIn("SHA-256 mismatch", self.errors.getvalue())
        self.assertEqual(active_file().read_text(), old)
        self.set_revision("wrong-schema")
        self.assertEqual(main(["mcp-setup"]), 1)
        self.assertIn("source_sha256", self.errors.getvalue())
        self.assertEqual(active_file().read_text(), old)

    def test_missing_credentials_and_interactive_login(self):
        self.token.return_value = None
        with patch("sys.stdin.isatty", return_value=False):
            self.assertEqual(main(["mcp-setup"]), 1)
        self.assertIn("HF_TOKEN", self.errors.getvalue())
        self.login.assert_not_called()
        self.download.assert_not_called()
        self.token.side_effect = [None, "new-token"]
        with patch("sys.stdin.isatty", return_value=True):
            self.assertEqual(main(["mcp-setup"]), 0)
        self.login.assert_called_once_with()
        self.assertEqual(self.download.call_args.kwargs["token"], "new-token")

    def test_access_denied(self):
        self.api.return_value.dataset_info.side_effect = HfHubHTTPError(
            "private error details", response=Mock(status_code=403, headers={})
        )
        self.assertEqual(main(["mcp-setup"]), 1)
        self.assertIn("frsswq/almanak", self.errors.getvalue())
        self.assertNotIn("private error details", self.errors.getvalue())
        self.assertFalse(active_file().exists())
        self.download.assert_not_called()

    def test_unavailable_snapshot_fails_closed(self):
        self.assertEqual(main(["--indonesia", "mcp"]), 1)
        self.assertIn("mcp-setup", self.errors.getvalue())
        self.assertEqual(main(["mcp-setup"]), 0)
        self.entity.unlink()
        self.assertEqual(main(["mcp"]), 1)
        self.assertIn("tables/001.parquet", self.errors.getvalue())
