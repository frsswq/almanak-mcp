# Local hardening checks

The baseline is commit `84d94ec`.
The largest change was in MCP responses with wide rows.
DuckDB now returns a small first batch to Python.
The server estimates the next batch size from the remaining response space and stops when the next row does not fit.

## Timings

All times are in milliseconds.
The first call for each input and the warm calls use the same process.
The operating system can cache files.
These measurements exclude startup, network calls and data downloads.

| Input | Before, first | After, first | Before, warm | After, warm |
| --- | ---: | ---: | ---: | ---: |
| Search for `inventory cash` | 46.31 | 50.77 | 31.76 | 30.60 |
| Search for `assets` | 54.02 | 47.90 | 55.73 | 48.22 |
| Search for `absent` | 22.29 | 20.69 | 22.18 | 22.30 |
| MCP rows with 16 characters | 1.49 | 1.38 | 0.962 | 0.833 |
| MCP rows with 4,096 characters | 14.29 | 1.75 | 10.12 | 0.984 |
| Public SQL tables | 26.93 | 19.03 | 0.621 | 0.395 |

Each column gives the median of five runs on CPUs 2 and 3.
Each warm Python result is the median of seven calls per run.
The warm SQL table time covers 10,000 cache lookups per run.
The machine had Python 3.14.11, DuckDB 2.0.1, Polars 2.2.0 and Node.js 26.15.1.

Search used 10,000 synthetic pages with distinct text.
The terms matched 10%, 100% and 0% of pages, respectively.
Each SQL response test requested 1,000 rows with one additional row to detect truncation.
The SQL table test used the public snapshot.
The first two-term search took longer and the warm miss changed little.
Small timing differences varied between runs.
Parquet reads and text scans still limit search speed.
The SQL table measurement excludes SQLite initialization and inserts.

All six output hashes matched between versions.
The JavaScript hash covers the tables, answers for province 3100 and exports for every question, supported year and applicable food.
The export includes every province.

## Size

| Physical lines | Before | After | Change |
| --- | ---: | ---: | ---: |
| Production | 6,371 | 6,296 | -75 |
| Tests | 1,710 | 1,925 | +215 |

Counts include comments and blank lines.
Production includes the SDK, demo scripts, Worker, app source, HTML, recovery script and Vite configuration.
Tests include Python and Node test files.
The counts exclude generated UI components, dependencies, lockfiles, snapshots, registry data, assets, docs and build output.
The response batching and catalog validation added code.
Sharing picker logic and removing duplicate SQL types, export sorting and URL construction saved more lines.

## Correctness

- DuckDB search uses ASCII query terms.
  Removing a match removes the same number of bytes and characters, even when the surrounding text contains Unicode.
  Tests compare scores with independent substring counts and check all non-ASCII Unicode scalar values for mappings to ASCII.
- The MCP response budget includes two characters for each separator.
  The first batch uses the two brackets already present in the empty response.
  Tests compare the complete result with a row-by-row implementation and check exact size boundaries around batch changes.
- Duplicate YAML keys previously hid earlier definitions.
  Two tables named `a.b.c` and `a__b.c` could also share the lookup name `a__b.c` when the first domain was `a` and the second was `a__b`.
  The loader now rejects duplicate keys and ambiguous names before opening files.
- An export with an existing file name could delete the previous file during cleanup.
  Cleanup now starts only after exclusive creation succeeds.
  Forced collisions preserved the original CSV and Parquet bytes.
- A one-item array could pass as a statistic ID, and an object with a `toString` field could cause an exception.
  Both statistic tools now return input errors.
  Tests cover all 24 IDs with four invalid input types.
- Logarithmic ticks could exceed a one-label limit or repeat at adjacent floating-point values.
  Linear ticks could exceed the maximum or fail when a step rounded to zero.
  The bounded check covered 60,128 linear and logarithmic cases across decimal exponents from -323 through 307.
- Tests compare the source order, publisher names, sequence numbers and hashes with the public snapshot for every indicator row.
  The SQLite test checks row counts for all five tables and exports from all four starter queries.

## Regression coverage and limits

The review covered 47 commits.
Existing property tests cover remote table access and sign-in errors, search filters, catalog collisions, SQL response limits, export types, province totals, ranking, citations, shared links, HTML rewriting, redirects and recovery after deployment.
The new checks extend those tests to the failures above, rate wording, picker placement, short screens, zoom overlays, wide tables and code samples.
The header icons from the early spacing fix no longer exist.
The tests rejected the old rate wording and temporary changes that restored the picker, layout and SQL export faults.

The Python suite passed 26 tests and the Node suites passed 28.
Ruff, ty for the SDK, TypeScript, Oxlint, Oxfmt and a temporary Vite production build passed.
A separate comparison of 305 server-rendered cases gave identical HTML.
CSS and picker checks inspect source rules.
They do not establish pixel placement, focus behavior or pointer behavior in a browser.
The checks used local Worker requests and simulated remote storage.
They did not access the private dataset or a live deployment.

## Run the checks

Use the existing Python environment and web dependencies.
Run these commands from the repository root.

```bash
.venv/bin/python -m unittest discover -s tests
node --test --test-concurrency=1 demo/worker.test.mjs demo/web/views.test.mjs
ruff check src tests demo/*.py
ruff format --check src tests demo/*.py
ty check src
(
  cd demo/web
  node_modules/.bin/tsc --noEmit -p tsconfig.app.json
  node_modules/.bin/oxlint views.test.mjs src
  node_modules/.bin/oxfmt --check views.test.mjs src
)
```

## Reproduce the benchmark

Run the following Bash block from the repository root.
It compares the baseline with the current checkout and removes its temporary copy on exit.
Each line gives the input, first time, warm time and SHA-256 digest.

```bash
set -eu
export OMP_NUM_THREADS=2 MKL_NUM_THREADS=2 OPENBLAS_NUM_THREADS=2
export POLARS_MAX_THREADS=2 RAYON_NUM_THREADS=2 PYTHONDONTWRITEBYTECODE=1
root=$PWD
base=$(mktemp -d)
trap 'rm -rf "$base"' EXIT
git archive 84d94ec src demo | tar -x -C "$base"
for round in {1..5}; do
  for tree in "$base" "$root"; do
    cd "$tree"
    echo "$round $tree"
    PYTHONPATH="$tree/src" nice -n 19 taskset -c 2,3 "$root/.venv/bin/python" - <<'PY'
from hashlib import sha256
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory
from time import perf_counter_ns

from almanak import open_vault
from almanak.mcp_server import _rows

with TemporaryDirectory() as folder:
    path = Path(folder) / "catalog.yaml"
    path.write_text("vault_name: v\ndomains: {documents: {tables: {pages: {path: p.parquet}}}}")
    with open_vault(catalog_path=path, curated_dir=folder) as vault:
        vault.con.execute("SET threads=2")
        vault.con.execute("""
            COPY (SELECT 'AAA' ticker, 'abc' entity_id, 2025 AS year, 'AR' doc_type,
                'a.pdf' filename, i AS page_num, i::VARCHAR source_sha256,
                repeat('Total assets grew by ' || i::VARCHAR || ' percent. ',60) ||
                CASE WHEN i%10=0 THEN 'Inventory cash' ELSE 'Profit' END page_text
                FROM range(10000) t(i)) TO ? (FORMAT PARQUET)
        """, [folder + "/p.parquet"])
    with open_vault(catalog_path=path, curated_dir=folder) as vault:
        vault.con.execute("SET threads=2")
        for query in ["inventory cash", "assets", "absent", 16, 4096]:
            times, digests = [], set()
            for i in range(8):
                start = perf_counter_ns()
                if isinstance(query, str):
                    output = vault.search_docs(query).to_dicts()
                else:
                    sql = f"SELECT i, repeat('x',{query}) AS txt FROM range(1001) t(i)"
                    output = _rows(vault.con.execute(sql), 1000)
                times.append((perf_counter_ns() - start) / 1e6)
                digests.add(sha256(repr(output).encode()).hexdigest())
            assert len(digests) == 1
            print(query, times[0], median(times[1:]), digests.pop())
PY
    nice -n 19 taskset -c 2,3 node --input-type=module <<'JS'
import { createHash } from "node:crypto";
import { publicTables, questions, foods, yearsFor, answer } from "./demo/model.mjs";
import { exportQuestion } from "./demo/export.mjs";

const hash = createHash("sha256");
let start = performance.now();
const rows = publicTables();
const first = performance.now() - start;
hash.update(JSON.stringify(rows));
start = performance.now();
for (let i = 0; i < 10000; i++) if (rows !== publicTables()) throw Error();
const cached = performance.now() - start;
for (const question of questions) for (const year of yearsFor(question)) {
  for (const food of question === "food" ? foods : ["rice"]) {
    const query = {question, year, food, province: "3100"};
    hash.update(JSON.stringify(answer(query)));
    hash.update(JSON.stringify(exportQuestion(query)));
  }
}
console.log("tables", first, cached, hash.digest("hex"));
JS
  done
done
```
