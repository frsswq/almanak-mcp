"""Register or run the local Almanak MCP server."""

from __future__ import annotations

import argparse
import json
import shlex
import subprocess
import sys
from pathlib import Path

import duckdb

from almanak.catalog import load_catalog
from almanak.setup_data import active_data, active_file, run_setup

MCP_ADD_COMMANDS = {
    "pi": ["pi", "mcp", "add", "{name}", "--"],
    "codex": ["codex", "mcp", "add", "{name}", "--"],
    "claude": ["claude", "mcp", "add", "--scope", "user", "{name}", "--"],
    "antigravity": ["agy", "mcp", "add", "{name}", "--"],
    "grok": ["grok", "mcp", "add", "{name}", "--"],
    "opencode": ["opencode", "mcp", "add", "{name}", "--global", "--"],
    "gemini": ["gemini", "mcp", "add", "--scope", "user", "{name}"],
}


def cmd_mcp_config(args: argparse.Namespace) -> int:
    # Keep the active virtual environment. Resolving the Python symlink can lose it.
    # -P keeps the client's working directory off the module search path.
    name = "almanak-demo" if args.demo else "almanak"
    executable = sys.executable
    server_args = ["-P", "-m", "almanak.cli"]
    if args.demo:
        server_args.append("--demo")
    elif args.indonesia:
        server_args.append("--indonesia")
    else:
        server_args.extend(["--catalog", str(args.catalog)])
    if args.curated_dir:
        server_args.extend(["--curated-dir", str(args.curated_dir)])
    server_args.append("mcp")

    if args.client not in MCP_ADD_COMMANDS:
        if args.apply:
            print(
                "This client uses JSON. Omit --apply and merge the output into its settings.",
                file=sys.stderr,
            )
            return 2
        server = {"command": executable, "args": server_args}
        if args.client == "vscode":
            config = {"servers": {name: {"type": "stdio", **server}}}
        else:
            config = {"mcpServers": {name: server}}
        print(json.dumps(config, indent=2))
        return 0

    # Gemini expects the command before the separator.
    separator = ["--"] if args.client == "gemini" else []
    prefix = [arg.format(name=name) for arg in MCP_ADD_COMMANDS[args.client]]
    command = [*prefix, executable, *separator, *server_args]
    if not args.apply:
        print(shlex.join(command))
        return 0
    try:
        return subprocess.run(command, check=False).returncode
    except OSError as exc:
        print(f"Cannot run {command[0]}: {exc}", file=sys.stderr)
        return 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="almanak", description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument(
        "--demo", action="store_true", help="Use the three fictional sample orders."
    )
    source.add_argument("--indonesia", action="store_true", help="Use the download from mcp-setup.")
    source.add_argument("--catalog", type=Path, help="Path to a trusted YAML catalog.")
    parser.add_argument("--curated-dir", type=Path, help="Directory with local Parquet files.")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("mcp-setup", help="Download or update the gated Indonesian tables.")
    sub.add_parser("mcp", help="Run the local MCP server over stdio.")
    p_config = sub.add_parser("mcp-config", help="Print MCP client settings or register Almanak.")
    p_config.add_argument(
        "client",
        nargs="?",
        default="json",
        choices=[*MCP_ADD_COMMANDS, "cursor", "vscode", "json"],
        help="Print a shell command or JSON settings (default: json).",
    )
    p_config.add_argument(
        "--apply", action="store_true", help="Run the client's user-level registration command."
    )

    args = parser.parse_args(argv)
    if args.command == "mcp-setup":
        if args.demo or args.indonesia or args.catalog or args.curated_dir:
            parser.error("mcp-setup uses the bundled Indonesian catalog. Omit data source options.")
        return run_setup()
    if (args.demo or args.indonesia) and args.curated_dir:
        parser.error("--curated-dir cannot be used with --demo or --indonesia")
    if not (args.demo or args.catalog or args.curated_dir) and active_file().is_file():
        args.indonesia = True
    args.catalog = (args.catalog or Path("catalog.yaml")).expanduser().resolve()
    if args.curated_dir:
        args.curated_dir = args.curated_dir.expanduser().resolve()
    if args.command == "mcp-config":
        if args.apply and args.indonesia and not active_file().is_file():
            parser.error("Run 'almanak mcp-setup' first.")
        if args.apply and not (args.demo or args.indonesia) and not args.catalog.is_file():
            parser.error(f"No catalog at {args.catalog}. Use --demo to try the sample.")
        return cmd_mcp_config(args)

    from almanak.mcp_server import run_server

    try:
        if args.demo:
            from tempfile import TemporaryDirectory

            import polars as pl

            root = Path(__file__).parent / "demo"
            if not root.is_dir():
                root = Path(__file__).resolve().parents[2]
            with TemporaryDirectory() as folder:
                orders = pl.read_csv(root / "examples/orders.csv")
                orders.write_parquet(Path(folder) / "orders.parquet")
                run_server(load_catalog(root / "catalog.yaml"), Path(folder))
        elif args.indonesia:
            run_server(*active_data())
        else:
            catalog = load_catalog(args.catalog)
            run_server(catalog, args.curated_dir or catalog.default_curated_dir)
    except (OSError, ValueError, duckdb.Error) as exc:
        print(exc, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
