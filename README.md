<img src="assets/almanak.svg" width="80" height="80" alt="" />

# Almanak MCP

Ask your AI assistant about Indonesian companies, wages, prices, and government spending.
Almanak MCP runs on your computer and can also query your own Parquet files.
Almanak connects Pi, Codex, Claude Code, Antigravity, Grok Build, and other MCP clients to DuckDB.
Your assistant can inspect tables, run read-only SQL, search document pages, trace sources, and export results.

## Try the public demo

[Open the map of Indonesia](https://almanak.farissaifuddin.com/) to compare 34 provinces, query the data with SQL, or connect the public MCP server:

- [How much food does a monthly minimum wage buy?](https://almanak.farissaifuddin.com/?question=food&province=3100&food=rice&year=2025)
- [Which provinces attract foreign investment?](https://almanak.farissaifuddin.com/?question=investment&province=7200&year=2025)
- [Where do forest and land fires burn the most?](https://almanak.farissaifuddin.com/?question=fires&province=6200&year=2015)
- [Where do the most workers lose their jobs?](https://almanak.farissaifuddin.com/?question=layoffs&province=3200&year=2025)
- [Where do the most subsidized home loans go?](https://almanak.farissaifuddin.com/?question=housing&province=3200&year=2025)
- [How much central funding reaches each province?](https://almanak.farissaifuddin.com/?question=transfers&province=3500&year=2025)
- [Compare foreign investment and layoffs across provinces](https://almanak.farissaifuddin.com/?view=compare&x=investment&y=layoffs&province=7200&year=2025)

Each result links to its official source.
You can export it as CSV or JSON with the SHA-256 hashes of the source files.
You can use the website without an account or installation.

To ask an AI assistant, add `https://almanak.farissaifuddin.com/mcp` as a Streamable HTTP server.
The public server needs no token.

```sh
codex mcp add almanak-explorer --url https://almanak.farissaifuddin.com/mcp
```

> How many kilograms of rice could one monthly minimum wage buy in Jakarta and Bali in 2025?
> Compare the two provinces and cite both sources.

The public server has five tools for a fixed sample.
[See the calculation and the MCP tools](docs/demo.md).
For SQL queries, document search, or exports, use the local server below.

## Get started

You need [uv](https://docs.astral.sh/uv/) and an MCP client.

```sh
git clone https://github.com/frsswq/almanak-mcp.git
cd almanak-mcp
```

Choose the [Indonesian data](#use-the-indonesian-data), the [offline example](#try-it-with-three-orders), or [your own files](#connect-your-data).
Replace `codex` in the examples with `pi`, `claude`, `antigravity`, `grok`, `gemini`, or `opencode` for another client.

## Use the Indonesian data

The full dataset is invite-only.
Message me and say what you want to use it for.
While you wait, [try the public demo](#try-the-public-demo).

You can use the data in two ways:

- [Hosted server](#hosted-server): the easy way. Add one URL and your key. There is nothing to download.
- [Local copy](#local-copy): download the tables from Hugging Face and run the server on your computer. You can also export files, and your queries stay private.

### Hosted server

I send you a personal key.
Keep it private.

For Claude Code:

```sh
claude mcp add --scope user --transport http almanak https://mcp.farissaifuddin.com/mcp --header "Authorization: Bearer YOUR_KEY"
```

For Codex, set `ALMANAK_KEY` to your key in the shell that starts Codex:

```sh
codex mcp add almanak --url https://mcp.farissaifuddin.com/mcp --bearer-token-env-var ALMANAK_KEY
```

For other clients, add the URL as a Streamable HTTP server with the header `Authorization: Bearer YOUR_KEY`.

Each key has a daily query limit.
The server logs your tool calls, including the SQL text, and keeps them for 90 days.

### Local copy

Sign in to Hugging Face and [request access](https://huggingface.co/datasets/frsswq/almanak).
After approval, use the same account to download the data and register your client.

```sh
uv run almanak mcp-setup
uv run almanak mcp-config codex --apply
```

Setup uses your existing Hugging Face login or prompts you to sign in.
For unattended setup, supply a read token through `HF_TOKEN`.
The command downloads the catalog tables to `~/.local/share/almanak-mcp/` and checks each file against its SHA-256 hash.
It tests the tables before it switches to the new version.
The client reads the local copy without a token.

Restart the client and ask it a question.

> Use Almanak to compare Jakarta’s monthly minimum wage in 2024 and 2025.
> Show the amounts in rupiah, calculate the percentage change, and cite the source for each year.

To check the answer, use `get_source` with each row’s `source_sha256` to identify the original workbook.

Run `uv run almanak mcp-setup` again to update the data, then restart the client.
You do not need to register the server again.
For the Indonesian data, `search_docs` searches IDX filings by default.
After setup, `mcp-config` selects the Indonesian data by default.
Use `--catalog` or `--demo` to select a different source.

## Try it with three orders

The demo uses [fictional orders](examples/orders.csv) and needs no data account.

```sh
uv run almanak --demo mcp-config codex --apply
```

Restart the client and ask it the following question.

> Use almanak-demo to find the orders table.
> How many units of each item did customers order?

You should get **2 notebooks and 7 pencils**.
The server creates the sample Parquet file in a temporary directory.
The demo uses the name `almanak-demo` so it can run alongside your own `almanak` connection.

## Connect your data

Copy [catalog.yaml](catalog.yaml) and edit the table names, file paths, and descriptions.
By default, each file path is relative to `data/curated/` beside the catalog.
To use a different directory, specify both paths as shown below.

```sh
uv run almanak --catalog /path/to/catalog.yaml --curated-dir /path/to/parquet mcp-config claude --apply
```

The command registers the server for your user account with the client's own CLI.
Omit `--apply` to print the command without changing settings.
The client starts the server over stdio using absolute paths, so you can work from another project.
Keep the Python environment and catalog in place.

| Client | Argument for `mcp-config` |
| --- | --- |
| [Pi](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/mcp.md) | `pi` |
| [Codex](https://developers.openai.com/codex/mcp/) | `codex` |
| [Claude Code](https://code.claude.com/docs/en/mcp) | `claude` |
| [Antigravity](https://antigravity.google/docs/mcp/) (requires `agy`) | `antigravity` |
| [Grok Build CLI](https://docs.grok.com/build/features/mcp-servers) | `grok` |
| [Gemini CLI](https://geminicli.com/docs/tools/mcp-server/) | `gemini` |
| [OpenCode](https://opencode.ai/docs/mcp-servers/) | `opencode` |

### Clients with JSON settings

Run one of these commands and merge the printed entry into your existing settings.
After setup, omit `--demo` to use the Indonesian data.
For your own data, replace `--demo` with `--catalog /path/to/catalog.yaml`.

| Client | Print settings | Destination |
| --- | --- | --- |
| [Cursor or Grok Build Agents Window](https://docs.grok.com/build/agents-window/mcp) | `uv run almanak --demo mcp-config cursor` | `~/.cursor/mcp.json` |
| [VS Code](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) | `uv run almanak --demo mcp-config vscode` | Your profile's `mcp.json` |
| Other local stdio clients | `uv run almanak --demo mcp-config` | Use the printed `command` and `args` |

## Local MCP tools

| Tool | What it does |
| --- | --- |
| `find_tables` | Search available tables by name, description, or column. |
| `describe_table` | Show the SQL name, column types, and keys. |
| `query` | Run one DuckDB `SELECT` and return up to 1,000 rows and 60,000 JSON characters. |
| `export_query` | Save up to one million rows to a new CSV or Parquet file in `~/almanak-exports/`. |
| `search_docs` | Find snippets and page numbers in a [document page table](#search-document-pages). |
| `get_source` | Look up a `source_sha256` value in a `source_manifest` table. |

The last two tools require the corresponding tables in your catalog.
The orders demo contains only `shop__orders`.
Check `truncated` before you use a result as a complete dataset.

Use trusted catalogs and local Parquet files.
Queries run on your computer, and your AI client can send tool results to its model provider.
Only connect data that you can share with that provider.

## About Almanak

Almanak is a collection of Indonesian statistics and company records.
It combines company filings from the Indonesia Stock Exchange with data from Statistics Indonesia, Bank Indonesia, and government ministries.
Common identifiers connect companies, industries, regions, and years across tables.
For example, analysts can group companies by the province of their headquarters and compare those groups with regional statistics.

Each fact in the lakehouse carries the SHA-256 hash of its source file.
A source manifest links that hash to the original file so analysts can trace a result back to the evidence.
This public repository provides the MCP server, the Python SDK, and fictional sample data.
Approval to download the tables does not include access to the private source archives.

## Python SDK

You can also use DuckDB and Polars directly with Python 3.11 or later.

### Run the example

From the repository root, run the following command with uv.

```sh
uv run python examples/query.py
```

The example converts three fictional orders to a temporary Parquet file.
It prints totals of 2 notebooks and 7 pencils.

### Query your own files

Install the package from this checkout with `pip install .`.
Use [catalog.yaml](catalog.yaml) as a template.
By default, the SDK reads `catalog.yaml` from the current directory and looks for files in `data/curated/` beside the catalog.
Set `curated_dir` to use another directory.

For the example catalog, put an `orders.parquet` file with the columns in [orders.csv](examples/orders.csv) in that directory.

```python
from almanak import open_vault

with open_vault(catalog_path="catalog.yaml") as vault:
    print(vault.tables())
    print(vault.load("shop.orders"))
    print(vault.scan("shop.orders").select("item").collect())
    print(vault.sql("SELECT * FROM shop__orders WHERE quantity > ?", [2]))
```

Use a dot between the domain and table in Python.
Use two underscores in SQL.
The SDK skips missing local files when it creates SQL views.
Only use trusted catalogs and SQL.

### Remote files

Add the following section at the top level of your catalog.

```yaml
storage:
  hf_curated_repo: owner/dataset
```

Replace `owner/dataset` with your Hugging Face dataset ID.
Use paths relative to the dataset root and call `open_vault(mode="hf")`.
For restricted datasets, set `HF_TOKEN` in your environment or sign in with the Hugging Face CLI.
The SDK opens each remote table when you first use it, so `SHOW TABLES` lists only the tables that you have used.
Use `vault.tables()` to list all tables.
Remote scans load the table into memory before they return a Polars LazyFrame.

### Search document pages

Call `vault.search_docs("inventory", table="documents.pages")` with a table that has one row per page.
It must contain `ticker`, `entity_id`, `year`, `doc_type`, `filename`, `page_num`, `source_sha256`, and `page_text`.
The search returns pages that contain all terms and sorts them by the number of matches.

## License

The code is available under the [MIT License](LICENSE).
The license does not cover the data.
Each source keeps its own terms, and the map outlines use the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
