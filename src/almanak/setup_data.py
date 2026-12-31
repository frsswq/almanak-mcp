"""Download and activate verified snapshots of the Indonesian tables."""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import duckdb

from almanak.catalog import Catalog, load_catalog
from almanak.client import Vault

REPO = "frsswq/almanak"
# The table list is in the dataset, so only approved accounts can read it.
CATALOG_FILE = "catalog.yaml"


def active_file() -> Path:
    return Path.home() / ".local" / "share" / "almanak-mcp" / "current.json"


def _check_files(catalog: Catalog, folder: Path) -> None:
    for table in catalog.list_tables():
        if not (folder / table.rel_path).is_file():
            raise ValueError(f"Missing {table.rel_path}. Run 'almanak mcp-setup' again.")


def active_data() -> tuple[Catalog, Path]:
    """Resolve the active copy at startup, without a network request or a token."""
    pointer = active_file()
    if not pointer.is_file():
        raise ValueError("Run 'almanak mcp-setup' to download the Indonesian tables first.")
    data = json.loads(pointer.read_text(encoding="utf-8"))
    if (
        not isinstance(data, dict)
        or not isinstance(data.get("path"), str)
        or not Path(data["path"]).is_absolute()
    ):
        raise ValueError("Invalid download record. Run 'almanak mcp-setup' again.")
    folder = Path(data["path"])
    if not (folder / CATALOG_FILE).is_file():
        raise ValueError(f"Missing {CATALOG_FILE}. Run 'almanak mcp-setup' again.")
    catalog = load_catalog(folder / CATALOG_FILE)
    _check_files(catalog, folder)
    return catalog, folder


def download_data(token: str) -> None:
    from huggingface_hub import HfApi, hf_hub_download, snapshot_download

    info = HfApi(token=token).dataset_info(REPO, files_metadata=True)
    if not info.sha:
        raise ValueError("Hugging Face did not return a dataset revision.")
    pointer = active_file()
    pointer.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    cache = pointer.parent / "hf"
    catalog = load_catalog(
        hf_hub_download(
            REPO,
            CATALOG_FILE,
            repo_type="dataset",
            revision=info.sha,
            token=token,
            cache_dir=cache,
        )
    )
    hashes = {file.rfilename: file.lfs.sha256 for file in info.siblings or [] if file.lfs}
    paths = [table.rel_path for table in catalog.list_tables()]
    for path in paths:
        if not hashes.get(path):
            raise ValueError(f"Missing file or SHA-256 for {path} in revision {info.sha[:12]}.")

    print(f"Downloading {len(paths)} tables from {REPO} at {info.sha[:12]} ...")
    snapshot = snapshot_download(
        REPO,
        repo_type="dataset",
        revision=info.sha,
        token=token,
        allow_patterns=[CATALOG_FILE, *paths],
        cache_dir=cache,
        max_workers=3,
    )
    assert isinstance(snapshot, str)
    folder = Path(snapshot)
    _check_files(catalog, folder)
    for path in paths:
        with (folder / path).open("rb") as source:
            if hashlib.file_digest(source, "sha256").hexdigest() != hashes[path]:
                raise ValueError(f"SHA-256 mismatch for {path}. The download was not activated.")

    # Registering the views reads the Parquet schemas. Also check two required tables.
    with Vault(catalog, curated_dir=folder) as vault:
        for table, key in (("dim_entity", "entity_id"), ("source_manifest", "source_sha256")):
            if not vault.con.execute(
                f"SELECT {key} FROM {table} WHERE {key} IS NOT NULL LIMIT 1"
            ).fetchone():
                raise ValueError(f"No {key} values in {table}.")

    # A failed update must leave the previous revision usable.
    with TemporaryDirectory(dir=pointer.parent) as temp:
        candidate = Path(temp) / pointer.name
        candidate.write_text(
            json.dumps({"revision": info.sha, "path": str(folder)}), encoding="utf-8"
        )
        candidate.replace(pointer)
    print(f"Ready. Verified {len(paths)} tables at revision {info.sha[:12]}.")
    print("Run 'almanak mcp-config codex --apply' or restart your configured client.")


def run_setup() -> int:
    from huggingface_hub import get_token, login
    from huggingface_hub.errors import HfHubHTTPError, HTTPError

    try:
        token = get_token()
        if not token and sys.stdin.isatty():
            login()
            token = get_token()
        if not token:
            raise ValueError("Sign in with 'hf auth login' or set HF_TOKEN to a read token.")
        download_data(token)
        return 0
    except HfHubHTTPError as exc:
        if exc.response.status_code in (401, 403, 404):
            print(
                "Check that your Hugging Face account and token can read " + REPO + ".",
                file=sys.stderr,
            )
        else:
            print(
                f"Hugging Face returned HTTP {exc.response.status_code}. Try again later.",
                file=sys.stderr,
            )
    except HTTPError:
        print("Cannot reach Hugging Face. Check your connection and try again.", file=sys.stderr)
    except RuntimeError:
        print(
            "Download failed. Check your connection and run 'almanak mcp-setup' again.",
            file=sys.stderr,
        )
    except (OSError, ValueError, duckdb.Error) as exc:
        print(f"Setup failed. {exc}", file=sys.stderr)
    return 1
