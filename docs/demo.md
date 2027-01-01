# How the Almanak demo works

[Open the map](https://almanak.farissaifuddin.com/) and select a question, a province, and a year.
The map covers 34 provinces and 25 research questions across 14 official domains.
Use the five tabs, one for each theme, or select **All questions** to search questions by theme.
Use the **Compare** tab to plot two statistics and see all 25 for one or two provinces.
Use the **SQL** tab to run read-only SQLite queries on the public tables in your browser.
Some figures have more than one source file.
The `source_sha256` column of an indicator has only the first one.
Join `indicator_sources` on `province_code`, `year`, and `indicator` to get all of them.
The page adds a query to the link when you run it, if the query has 4,000 characters or fewer.
If you open a link with a custom query, select **Run query** to run it.
Each statistic links to its official source.
Select **Connect MCP** to copy the setup command for your AI assistant and test the server.

| Question | Statistic | Years | Source |
| --- | --- | --- | --- |
| How much food does a monthly minimum wage buy? | Kilograms of rice, eggs, chicken, beef, or sugar | 2018-2025 | [Ministry of Manpower](https://satudata.kemnaker.go.id/), [Bank Indonesia](https://www.bi.go.id/hargapangan/) |
| Which provinces attract foreign investment? | Realized foreign direct investment in US dollars | 2014-2025 | [Ministry of Investment](https://data.bkpm.go.id/) |
| Where do forest and land fires burn the most? | Indicative burned area in hectares | 2014-2025 | Ministry of Forestry, SiPongi |
| Where do the most workers lose their jobs? | Layoffs that the ministry recorded | 2023-2025 | [Ministry of Manpower](https://satudata.kemnaker.go.id/) |
| Where do the most subsidized home loans go? | Home loans paid out under the FLPP housing subsidy program | 2014-2025 | [BP Tapera](https://opendata.tapera.go.id/) |
| How much central funding reaches each province? | Realized central-to-regional fiscal transfers (TKDD) in rupiah | 2018-2025 | [Ministry of Finance, DJPK](https://djpk.kemenkeu.go.id/) |

## Know the limits

The food question divides one month of the provincial minimum wage by the average price of one food.
It assumes the worker spends the entire wage on that food.
It does not measure household spending or the full cost of living.

Four provinces were created in Papua in 2022.
The map adds counts for these provinces to Papua or Papua Barat before calculating ratios.
For published rates and indexes, the map uses each original province’s published figure.
Separate figures for the new provinces first appear in the HDI data in 2022, JKN in 2023, and unemployment and poverty in 2024.
The food question leaves out the new provinces.

The ministry has no December 2024 layoff figure for Papua or Papua Barat.
The map shows "No data" for these provinces.
Both investment statistics use all four quarterly BKPM files for each year.
The first quarter of 2020 reports zero foreign investment in Sulawesi Barat.
The calculation keeps zero entries and rounds only the annual result.
The TKDN map counts rows in the general annual export by producer province.
It excludes the overlapping small-industry and services exports.
A missing value means the export has no rows for that province.
The CSV has no certificate numbers.
The [ministry’s national recap](https://tkdn.kemenperin.go.id/rekapitulasi) reports certificates issued, a different measure.

Bank Indonesia reports outstanding commercial and rural bank loans by reporting bank location in SEKDA II23.
The figures cannot identify where borrowers spent the funds.

The hospital rate uses the provincial totals in the [SIRS response](https://sirs.kemkes.go.id/fo/home/list_prop_noncovid?id=0).
The directory in the same response has fewer entries.
The rate does not establish how many hospitals were operating.

The map puts the provinces into five groups of similar size, from the lowest values to the highest.
Provinces with the same value are always in the same group.

## Check a food result

In [DKI Jakarta in 2025](https://almanak.farissaifuddin.com/?question=food&province=3100&food=rice&year=2025), the monthly minimum wage was Rp 5,396,761.
Bank Indonesia reported 259 daily rice prices for traditional markets.
Their mean was about Rp 16,005.60 per kilogram.
Dividing the wage by the mean gives 337.18 kg.
The page shows 337.2 kg.

1. Use the source links below the map to open the wage workbook and the price records.
2. Find the provincial wage for the selected year.
3. In the price records, use the food category for the selected province.
   Take the arithmetic mean of the reported daily values.
   Skip missing dates.
4. Divide the wage in rupiah by the unrounded mean price in rupiah per kilogram.
   Each year uses its own wage and prices.

Select **View calculation** to read the method for each question.
To check the files used, compare them with the SHA-256 hashes in the exported files, the MCP results, or the [public files](#inspect-the-code).
Publishers can update files at the same URLs.

## Query the public MCP server

Use Streamable HTTP at `https://almanak.farissaifuddin.com/mcp`.
No account or API token is required.

| Tool | Arguments | Result |
| --- | --- | --- |
| `list_provinces` | None | Province names and codes, foods, statistics, and years |
| `purchasing_power` | `province`, `food`, `year` | Selected result, sources, and eight annual values |
| `rank_provinces` | `food`, `year` | The ten highest quantities and their sources |
| `province_statistic` | `statistic`, `province`, `year` | Selected value, rank, source, and annual values |
| `rank_by_statistic` | `statistic`, `year` | All provinces with a figure, in order, and all sources |

`statistic` is any of the 24 provincial indicator IDs listed by `list_provinces` (for example `investment`, `gdp_per_capita`, `fiscal_independence`, `transfers_per_capita`, `layoffs_per_employer`, or `hospitals_per_100k`).
For example, call `province_statistic` with `{"statistic":"investment","province":"Sulawesi Tengah","year":2025}`.
Use a province name or the four-digit code from `list_provinces`.
The MCP endpoint and the JSON API share a limit of 60 requests per minute per IP address.
If the server returns HTTP 429, wait a minute before trying again.
The public server logs MCP method names, tool names, and selected query parameters for 7 days to monitor usage.

## Inspect the code

[The question registry](../demo/registry.json) defines every question, group, unit, formatter, SQL view, and DuckDB extraction query in one file.
[The snapshot builder](../demo/snapshot.py) reads this registry and writes two public files.
[One file](../demo/snapshot.json) has the wages and prices.
[The other file](../demo/indicators.json) has the annual province values and deduplicated official sources for all 24 registered indicators.
Both files include source links and SHA-256 hashes.
[The calculation](../demo/model.mjs) runs on these files, while [demo/export.mjs](../demo/export.mjs) builds the CSV and JSON downloads and [demo/meta.mjs](../demo/meta.mjs) generates per-URL OpenGraph tags and `/card.svg` summaries.
[The Cloudflare Worker](../demo/worker.mjs) serves the website HTML metadata, `/card.svg`, the JSON API, and the MCP tools.
It has no connection to the private data store and accepts no SQL on the server.

The [Vite app](../demo/web/src/app.tsx) uses React and the shadcn Nova template with UI SDK.
The browser loads the public files once and runs the same calculation as the Worker when you change a filter.
Opening the **SQL** tab lazy-loads in-browser SQLite (`@sqlite.org/sqlite-wasm`) in read-only mode (`PRAGMA query_only = ON`) over those same public tables.
Ultracite checks the app with Oxlint, Oxfmt, and the shadcn rules.

[The map builder](../demo/map.py) simplifies the 2017 province outlines from [geoBoundaries](https://www.geoboundaries.org/).
The outlines are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
The page loads [the simple outlines](../demo/map.json) first and [the detailed outlines](../demo/map-detail.json) when a visitor zooms.
Both outline files are available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).

Run the tests with [Bun](https://bun.sh/) 1.5 or later.
They use the public snapshot and require no credentials.

```sh
cd demo/web
bun install --frozen-lockfile
bun run test
```

To check and build the site, run Bun from `demo/web`.
The build writes the static site to `demo/web/dist`.
The [Worker configuration](../demo/wrangler.jsonc) points to this directory.

```sh
cd demo/web
bun --bun run check
bun --bun run build
bun --bun run deploy
```

To rebuild the public files, use an approved local copy of the Indonesian tables.
The path must contain the `dimensions`, `domains`, and `manifests` directories.
Keep the original quarterly BKPM archives for 2014-2025 in `raw/bkpm_investment/` next to `curated/`.
The builder checks each ZIP file against the source manifest before it reads the amounts.
For example, the first archive is `/path/to/raw/bkpm_investment/bkpm_2014_Q1.zip`.

```sh
uv run python demo/snapshot.py /path/to/curated
cd demo/web && bun run test
```

To rebuild the map, also download the simplified and the full ADM1 GeoJSON files for Indonesia from geoBoundaries.

```sh
uv run python demo/map.py /path/to/curated /path/to/simplified.geojson /path/to/full.geojson
```

After changing the public files, rebuild the site before deploying the Worker so that the two copies stay in sync.
A deploy removes the files of the previous build.
[The recovery script](../demo/web/public/recover.js) loads the page again if an open tab asks for one of those files.
