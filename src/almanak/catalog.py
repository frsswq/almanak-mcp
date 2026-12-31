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
        views = {spec.view_name: spec for spec in tables.values()}
        # SQL names ignore case, so two views that differ only in case replace each other.
        if len({view.lower() for view in views}) != len(tables):
            raise ValueError("Two catalog tables have the same SQL view name.")
        for name in views.keys() & tables.keys():
            if views[name] is not tables[name]:
                raise ValueError(f"SQL view '{name}' names another catalog table.")
        self._lookup = tables | views

    @property
    def default_curated_dir(self) -> Path:
        return self.root_dir / "data" / "curated"

    def list_tables(self, category: str | None = None) -> list[TableSpec]:
        specs = list(self.tables.values())
        if category is not None:
            specs = [spec for spec in specs if spec.category == category]
        return specs

    def get_table(self, name: str) -> TableSpec:
        if name in self._lookup:
            return self._lookup[name]
        available = ", ".join(sorted(self.tables))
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


class _CatalogLoader(yaml.SafeLoader):
    def construct_mapping(self, node, deep=False):
        # PyYAML otherwise keeps only the last occurrence of a key.
        keys = set()
        for key, _ in node.value:
            if key.tag == "tag:yaml.org,2002:merge":
                continue
            name = self.construct_object(key)
            if name in keys:
                raise yaml.YAMLError(f"Duplicate key {name!r} at {key.start_mark}")
            keys.add(name)
        return super().construct_mapping(node, deep)


def load_catalog(catalog_path: Path | str | None = None) -> Catalog:
    path = Path(catalog_path) if catalog_path is not None else Path.cwd() / "catalog.yaml"
    try:
        return _parse_catalog(
            yaml.load(path.read_text(encoding="utf-8"), Loader=_CatalogLoader), path
        )
    except (yaml.YAMLError, AttributeError, KeyError, TypeError) as exc:
        raise ValueError(f"Invalid catalog in {path}. {type(exc).__name__}: {exc}") from exc


def _parse_catalog(raw: Any, path: Path) -> Catalog:
    if not isinstance(raw, dict) or not raw.get("vault_name"):
        raise ValueError(f"Invalid catalog in {path}.")

    tables: dict[str, TableSpec] = {}

    def add(
        name: str,
        meta: dict[str, Any],
        category: Literal["dimension", "domain", "manifest"],
        domain: str | None = None,
        join_key_field: str = "",
    ) -> None:
        qualified = name if domain is None else f"{domain}.{name}"
        if qualified in tables:
            raise ValueError(f"Duplicate table '{qualified}' in {path}.")
        tables[qualified] = TableSpec(
            qualified_name=qualified,
            view_name=name if domain is None else f"{domain}__{name}",
            rel_path=str(meta["path"]),
            category=category,
            domain=domain,
            primary_key=tuple(meta.get("primary_key") or ()),
            join_keys=tuple(meta.get(join_key_field) or ()),
            description=str(meta.get("description", "")),
        )

    for name, meta in (raw.get("dimensions") or {}).items():
        add(name, meta, "dimension", join_key_field="primary_key")
    for domain, domain_meta in (raw.get("domains") or {}).items():
        for name, meta in ((domain_meta or {}).get("tables") or {}).items():
            add(name, meta, "domain", domain, "join_keys")
    for name, meta in (raw.get("manifests") or {}).items():
        add(name, meta, "manifest")

    return Catalog(
        vault_name=str(raw["vault_name"]),
        description=str(raw.get("description", "")),
        storage=StorageConfig((raw.get("storage") or {}).get("hf_curated_repo")),
        tables=tables,
        root_dir=path.resolve().parent,
    )
