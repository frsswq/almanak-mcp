"""Catalog loader and URI resolver for local and Hugging Face Parquet tiers."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

import yaml

VaultMode = Literal["local", "hf"]


@dataclass(frozen=True)
class StorageConfig:
    hf_curated_repo: str | None = None


@dataclass(frozen=True)
class TableSpec:
    qualified_name: str
    view_name: str
    rel_path: str
    category: Literal["dimension", "domain", "manifest"]
    domain: str | None
    primary_key: tuple[str, ...]
    join_keys: tuple[str, ...]
    description: str


class Catalog:
    """Machine-readable registry loaded from catalog.yaml."""

    def __init__(
        self,
        vault_name: str,
        description: str,
        storage: StorageConfig,
        tables: dict[str, TableSpec],
        root_dir: Path,
    ) -> None:
        self.vault_name = vault_name
        self.description = description
        self.storage = storage
        self.tables = tables
        self.root_dir = root_dir
        self._by_view: dict[str, TableSpec] = {}
        for spec in tables.values():
            if spec.view_name in self._by_view:
                raise ValueError(f"Duplicate SQL view name '{spec.view_name}'.")
            self._by_view[spec.view_name] = spec

    @property
    def default_curated_dir(self) -> Path:
        return self.root_dir / "data" / "curated"

    def list_tables(self, category: str | None = None) -> list[TableSpec]:
        specs = list(self.tables.values())
        if category is not None:
            specs = [spec for spec in specs if spec.category == category]
        return specs

    def get_table(self, name: str) -> TableSpec:
        if name in self.tables:
            return self.tables[name]
        if name in self._by_view:
            return self._by_view[name]
        available = ", ".join(sorted(self.tables.keys()))
        raise KeyError(f"Unknown table '{name}'. Available tables: {available}")

    def resolve_local_path(self, name: str, curated_dir: Path | None = None) -> Path:
        spec = self.get_table(name)
        base = curated_dir if curated_dir is not None else self.default_curated_dir
        return base / spec.rel_path

    def resolve_uri(
        self,
        name: str,
        mode: VaultMode = "local",
        curated_dir: Path | None = None,
    ) -> str:
        spec = self.get_table(name)
        if mode == "hf":
            if not self.storage.hf_curated_repo:
                raise ValueError("Set storage.hf_curated_repo for remote access.")
            return f"hf://datasets/{self.storage.hf_curated_repo}/{spec.rel_path}"
        return str(self.resolve_local_path(name, curated_dir=curated_dir))


def load_catalog(catalog_path: Path | str | None = None) -> Catalog:
    path = Path(catalog_path) if catalog_path is not None else Path.cwd() / "catalog.yaml"
    raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict) or not raw.get("vault_name"):
        raise ValueError(f"Invalid catalog in {path}.")

    storage = StorageConfig((raw.get("storage") or {}).get("hf_curated_repo"))
    tables: dict[str, TableSpec] = {}

    def add(
        qualified: str,
        view: str,
        meta: dict[str, Any],
        category: Literal["dimension", "domain", "manifest"],
        domain: str | None = None,
        join_key_field: str | None = None,
    ) -> None:
        tables[qualified] = TableSpec(
            qualified_name=qualified,
            view_name=view,
            rel_path=str(meta["path"]),
            category=category,
            domain=domain,
            primary_key=tuple(meta.get("primary_key") or ()),
            join_keys=tuple(meta.get(join_key_field) or ()) if join_key_field else (),
            description=str(meta.get("description", "")),
        )

    for dim_name, meta in (raw.get("dimensions") or {}).items():
        add(dim_name, dim_name, meta, "dimension", join_key_field="primary_key")

    for domain_name, domain_meta in (raw.get("domains") or {}).items():
        for tbl_name, meta in ((domain_meta or {}).get("tables") or {}).items():
            add(
                f"{domain_name}.{tbl_name}",
                f"{domain_name}__{tbl_name}",
                meta,
                "domain",
                domain=domain_name,
                join_key_field="join_keys",
            )

    for manifest_name, meta in (raw.get("manifests") or {}).items():
        add(manifest_name, manifest_name, meta, "manifest")

    return Catalog(
        vault_name=str(raw["vault_name"]),
        description=str(raw.get("description", "")),
        storage=storage,
        tables=tables,
        root_dir=path.resolve().parent,
    )
