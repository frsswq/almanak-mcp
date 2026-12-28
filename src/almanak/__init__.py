"""Public API for Almanak."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from almanak.catalog import Catalog, StorageConfig, TableSpec, load_catalog

if TYPE_CHECKING:
    from almanak.client import Vault, open_vault

__all__ = [
    "Catalog",
    "StorageConfig",
    "TableSpec",
    "Vault",
    "load_catalog",
    "open_vault",
]


def __getattr__(name: str) -> Any:
    if name in {"Vault", "open_vault"}:
        from almanak import client

        return getattr(client, name)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
