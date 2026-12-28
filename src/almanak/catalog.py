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
        self._by_view: dict[str, TableSpec] = {spec.view_name: spec for spec in tables.values()}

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
    raw: dict[str, Any] = yaml.safe_load(path.read_text(encoding="utf-8"))

    storage = StorageConfig(raw.get("storage", {}).get("hf_curated_repo"))

    tables: dict[str, TableSpec] = {}

    for dim_name, meta in raw.get("dimensions", {}).items():
        tables[dim_name] = TableSpec(
            qualified_name=dim_name,
            view_name=dim_name,
            rel_path=str(meta["path"]),
            category="dimension",
            domain=None,
            primary_key=tuple(meta.get("primary_key", [])),
            join_keys=tuple(meta.get("primary_key", [])),
            description=str(meta.get("description", "")),
        )

    for domain_name, domain_meta in raw.get("domains", {}).items():
        for tbl_name, meta in domain_meta.get("tables", {}).items():
            qualified = f"{domain_name}.{tbl_name}"
            view = f"{domain_name}__{tbl_name}"
            tables[qualified] = TableSpec(
                qualified_name=qualified,
                view_name=view,
                rel_path=str(meta["path"]),
                category="domain",
                domain=domain_name,
                primary_key=tuple(meta.get("primary_key", [])),
                join_keys=tuple(meta.get("join_keys", [])),
                description=str(meta.get("description", "")),
            )

    for manifest_name, meta in raw.get("manifests", {}).items():
        tables[manifest_name] = TableSpec(
            qualified_name=manifest_name,
            view_name=manifest_name,
            rel_path=str(meta["path"]),
            category="manifest",
            domain=None,
            primary_key=tuple(meta.get("primary_key", [])),
            join_keys=(),
            description=str(meta.get("description", "")),
        )

    return Catalog(
        vault_name=str(raw["vault_name"]),
        description=str(raw.get("description", "")),
        storage=storage,
        tables=tables,
        root_dir=path.resolve().parent,
    )
