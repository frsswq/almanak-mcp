# How the Almanak demo works

[Open the comparison](https://almanak.farissaifuddin.com/) and select a food, province, and year.
The result estimates how many kilograms of that food a worker could buy with one month of the provincial minimum wage.
It assumes the worker spends the entire wage on that food.
It does not measure household spending or the full cost of living.

## Check a result

In [DKI Jakarta in 2025](https://almanak.farissaifuddin.com/?province=3100&food=rice&year=2025), the monthly minimum wage was Rp 5,396,761.
Bank Indonesia reported 259 daily rice prices for traditional markets.
Their mean was about Rp 16,005.60 per kilogram.
Dividing the wage by the mean gives 337.18 kg.
The chart shows 337.2 kg.

1. Select **Sources** to find the wage workbook from the [Ministry of Manpower](https://satudata.kemnaker.go.id/) and the price records from [Bank Indonesia](https://www.bi.go.id/hargapangan/).
2. Find the provincial wage for the selected year.
3. In the price records, use the food category for the selected province.
   Take the arithmetic mean of the reported daily values.
   Skip missing dates.
4. Divide the wage in rupiah by the unrounded mean price in rupiah per kilogram.
   Each year uses its own wage and prices.

The sample covers rice, eggs, chicken, beef, and sugar in the 34 provinces with data for every year from 2018 through 2025.
It excludes four newer provinces.
Changes in provincial boundaries can affect comparisons over time.
Open **Source hashes and coverage** to check the SHA-256 hashes of the files used for the calculation.
Publishers can update files at the same URLs.

## Query the public MCP server

Use Streamable HTTP at `https://almanak.farissaifuddin.com/mcp`.
No account or API token is required.

| Tool | Arguments | Result |
| --- | --- | --- |
| `list_provinces` | None | Province names and codes, foods, and years |
| `purchasing_power` | `province`, `food`, `year` | Selected result, sources, and eight annual values |
| `rank_provinces` | `food`, `year` | The ten highest quantities and their sources |

For example, call `purchasing_power` with `{"province":"Bali","food":"eggs","year":2025}`.
Use a province name or the four-digit code from `list_provinces`.
The MCP endpoint and the JSON API share a limit of 60 requests per minute per IP address.
If the server returns HTTP 429, wait a minute before trying again.

## Inspect the code

[The snapshot builder](../demo/snapshot.py) joins wage and price records by province and year.
It saves one annual price sum and observation count per food, plus wages, source links, and hashes.
[The calculation](../demo/model.mjs) runs on this [public snapshot](../demo/snapshot.json).
[The Cloudflare Worker](../demo/worker.mjs) serves both the website API and the MCP tools.
It has no connection to the private data store and accepts no SQL.

The [Vite app](../demo/web/src/app.tsx) uses React and the shadcn Nova template with UI SDK.
The browser loads the public snapshot once and runs the same calculation as the Worker when you change a filter.
Ultracite checks the app with Oxlint, Oxfmt, and the shadcn rules.

Run the tests from the repository root with Node.js 22.12 or later.
They use the public snapshot and require no credentials.

```sh
node --test demo/worker.test.mjs
```

To build the site, use Node.js 26 and npm from the repository root.
The build writes the static site to `demo/web/dist`.
The [Worker configuration](../demo/wrangler.jsonc) points to this directory.

```sh
cd demo/web
npm ci
npm run check
npm run build
cd ../..
```

To rebuild the snapshot, use an approved local copy of the Indonesian tables.
The path must contain the `dimensions`, `domains`, and `manifests` directories.

```sh
uv run python demo/snapshot.py /path/to/curated
node --test demo/worker.test.mjs
```

After changing the snapshot, rebuild the site before deploying the Worker so that the two copies stay in sync.
