import { ArrowUpRight, CheckCircle2, Play, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { answer, explore, statistics, yearsFor } from "../../model.mjs";
import { CopyButton } from "./copy-button";
import type { Filters, Statistic } from "./questions";
import { foodOptions, provinceOptions, shortHash, views } from "./questions";

const repository = "https://github.com/frsswq/almanak-mcp";

type ToolName =
  | "purchasing_power"
  | "rank_provinces"
  | "province_statistic"
  | "rank_by_statistic"
  | "list_provinces";

type ClientId =
  | "codex"
  | "claude"
  | "pi"
  | "antigravity"
  | "cursor"
  | "vscode"
  | "curl";

const toolOptions: { value: ToolName; label: string }[] = [
  { value: "purchasing_power", label: "purchasing_power" },
  { value: "rank_provinces", label: "rank_provinces" },
  { value: "province_statistic", label: "province_statistic" },
  { value: "rank_by_statistic", label: "rank_by_statistic" },
  { value: "list_provinces", label: "list_provinces" },
];

const statOptions = (Object.keys(statistics) as Statistic[]).map((value) => ({
  value,
  label: views[value].label,
}));

const clientOptions: { value: ClientId; label: string }[] = [
  { value: "codex", label: "Codex" },
  { value: "claude", label: "Claude Code" },
  { value: "pi", label: "Pi" },
  { value: "antigravity", label: "Antigravity" },
  { value: "cursor", label: "Cursor" },
  { value: "vscode", label: "VS Code" },
  { value: "curl", label: "curl" },
];

interface Receipt {
  url: string;
  sha256: string;
  label: string;
}

interface RunState {
  status: number;
  elapsedMs: number;
  parity: "match" | "mismatch" | "skipped";
  requestJson: string;
  responseJson: string;
  receipts: Receipt[];
  error?: string;
}

const collectReceipts = (node: unknown, out: Map<string, Receipt>) => {
  if (!node || typeof node !== "object") {
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      collectReceipts(item, out);
    }
    return;
  }
  const record = node as Record<string, unknown>;
  if (
    typeof record.sha256 === "string" &&
    typeof record.url === "string" &&
    !out.has(record.sha256)
  ) {
    out.set(record.sha256, {
      sha256: record.sha256,
      url: record.url,
      label:
        typeof record.label === "string"
          ? record.label
          : new URL(record.url).hostname,
    });
  }
  for (const val of Object.values(record)) {
    collectReceipts(val, out);
  }
};

const parityChecks: Record<
  ToolName,
  (args: Record<string, unknown>, payload: Record<string, unknown>) => boolean
> = {
  purchasing_power: (args, payload) => {
    const { selected } = explore({
      province: String(args.province),
      food: String(args.food),
      year: Number(args.year),
    });
    const got = payload.selected as Record<string, unknown> | undefined;
    return (
      got?.kg === Number(selected.kg.toFixed(2)) &&
      got?.monthly_wage_idr === selected.monthly_wage_idr
    );
  },
  rank_provinces: (args, payload) => {
    const [top] = explore({
      province: "3100",
      food: String(args.food),
      year: Number(args.year),
    }).ranking;
    const results = payload.results as Record<string, unknown>[] | undefined;
    const [first] = results ?? [];
    return first?.code === top.code && first?.kg === Number(top.kg.toFixed(2));
  },
  province_statistic: (args, payload) => {
    const { selected } = answer({
      question: String(args.statistic) as Statistic,
      province: String(args.province),
      year: Number(args.year),
    });
    const got = payload.selected as Record<string, unknown> | undefined;
    return got?.value === selected.value && got?.rank === selected.rank;
  },
  rank_by_statistic: (args, payload) => {
    const { ranking } = answer({
      question: String(args.statistic) as Statistic,
      province: "3100",
      year: Number(args.year),
    });
    const results = payload.results as Record<string, unknown>[] | undefined;
    const [first] = results ?? [];
    const [top] = ranking;
    return results?.length === ranking.length && first?.code === top?.code;
  },
  list_provinces: () => true,
};

const verifyParity = (
  tool: ToolName,
  args: Record<string, unknown>,
  structured: unknown
): "match" | "mismatch" | "skipped" => {
  if (!structured || typeof structured !== "object") {
    return "skipped";
  }
  try {
    return parityChecks[tool](args, structured as Record<string, unknown>)
      ? "match"
      : "mismatch";
  } catch {
    return "mismatch";
  }
};

const clientSnippet = (client: ClientId, endpoint: string, rpcBody: string) => {
  const templates: Record<ClientId, string> = {
    codex: `codex mcp add almanak-explorer --url ${endpoint}`,
    claude: `claude mcp add --transport http almanak-explorer ${endpoint}`,
    pi: `pi mcp add almanak-explorer --url ${endpoint}`,
    antigravity: `agy mcp add almanak-explorer --url ${endpoint}`,
    cursor: JSON.stringify(
      { mcpServers: { "almanak-explorer": { url: endpoint } } },
      null,
      2
    ),
    vscode: JSON.stringify(
      { servers: { "almanak-explorer": { type: "http", url: endpoint } } },
      null,
      2
    ),
    curl: `curl -sS -X POST ${endpoint} \\\n  -H 'Content-Type: application/json' \\\n  -d '${rpcBody}'`,
  };
  return templates[client];
};

const Picker = ({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: string;
  items: { value: string; label: string }[];
  onChange: (value: string) => void;
}) => {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        items={items}
        value={value}
        onValueChange={(next) => {
          if (next) {
            onChange(next);
          }
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent
          align="start"
          alignItemWithTrigger={false}
          className="[scrollbar-width:thin]"
        >
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
};

const McpConsole = ({
  pane,
  setPane,
  prettyRpc,
  result,
}: {
  pane: "response" | "request";
  setPane: (pane: "response" | "request") => void;
  prettyRpc: string;
  result: RunState | null;
}) => {
  const shown =
    pane === "request"
      ? prettyRpc
      : result?.responseJson ||
        "// Click Run tool to call POST /mcp and inspect the live JSON-RPC response.";

  return (
    <section className="mcp-console" aria-label="JSON-RPC inspector">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <fieldset className="inline-flex rounded-lg border p-0.5">
          <Button
            size="sm"
            variant={pane === "response" ? "secondary" : "ghost"}
            onClick={() => setPane("response")}
          >
            Response
          </Button>
          <Button
            size="sm"
            variant={pane === "request" ? "secondary" : "ghost"}
            onClick={() => setPane("request")}
          >
            Request
          </Button>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {result && (
            <>
              <span className="text-muted-foreground font-mono">
                HTTP {result.status || "ERR"} ({result.elapsedMs} ms)
              </span>
              {result.parity === "match" && (
                <span className="text-foreground inline-flex items-center gap-1 font-medium">
                  <CheckCircle2
                    aria-hidden="true"
                    className="text-chart-1 size-3.5"
                  />
                  Matches browser model
                </span>
              )}
              {result.parity === "mismatch" && (
                <span className="text-destructive inline-flex items-center gap-1 font-medium">
                  <TriangleAlert aria-hidden="true" className="size-3.5" />
                  Value mismatch
                </span>
              )}
            </>
          )}
          <CopyButton
            text={
              pane === "request" ? prettyRpc : result?.responseJson || prettyRpc
            }
            label="Copy JSON payload"
            size="icon-sm"
          />
        </div>
      </div>

      {result?.error && (
        <p className="text-destructive text-sm">{result.error}</p>
      )}

      <pre className="code-block">
        <code>{shown}</code>
      </pre>

      {result && result.receipts.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="text-muted-foreground text-xs font-medium">
            Verified sources in response ({result.receipts.length})
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {result.receipts.slice(0, 6).map((receipt) => (
              <li
                key={receipt.sha256}
                className="bg-muted flex items-center justify-between gap-2 rounded-lg px-3 py-2"
              >
                <div className="min-w-0">
                  <a
                    href={receipt.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium underline underline-offset-2"
                  >
                    {receipt.label}
                    <ArrowUpRight aria-hidden="true" className="size-3" />
                  </a>
                  <p
                    className="text-muted-foreground truncate font-mono text-xs"
                    title={receipt.sha256}
                  >
                    sha256:{shortHash(receipt.sha256)}
                  </p>
                </div>
                <CopyButton
                  text={receipt.sha256}
                  label={`Copy SHA-256 for ${receipt.label}`}
                  size="icon-sm"
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};

const ClientConnect = ({
  client,
  setClient,
  snippet,
  examplePrompt,
}: {
  client: ClientId;
  setClient: (client: ClientId) => void;
  snippet: string;
  examplePrompt: string;
}) => (
  <section className="flex flex-col gap-3" aria-label="Connect an AI client">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="text-lg font-bold">Connect your AI client</h2>
        <p className="text-muted-foreground text-sm">
          No account or API token required for the public six-domain server.
        </p>
      </div>
      <a
        className="inline-flex items-center gap-1 text-sm underline underline-offset-4"
        href={`${repository}#use-the-indonesian-data`}
      >
        Request the full 15-domain dataset
        <ArrowUpRight aria-hidden="true" className="size-3.5" />
      </a>
    </div>

    <fieldset className="flex flex-wrap gap-1.5" aria-label="MCP client">
      {clientOptions.map((item) => (
        <Button
          key={item.value}
          size="sm"
          variant={client === item.value ? "secondary" : "ghost"}
          onClick={() => setClient(item.value)}
        >
          {item.label}
        </Button>
      ))}
    </fieldset>

    <div className="bg-muted flex items-start justify-between gap-2 rounded-lg p-3">
      <pre className="min-w-0 flex-1 overflow-x-auto font-mono text-xs">
        <code>{snippet}</code>
      </pre>
      <CopyButton text={snippet} label="Copy setup command" size="icon-sm" />
    </div>

    <div className="bg-muted flex items-center justify-between gap-2 rounded-lg px-3 py-2">
      <p className="text-sm">{examplePrompt}</p>
      <CopyButton
        text={examplePrompt}
        label="Copy example prompt"
        size="icon-sm"
      />
    </div>
  </section>
);

const buildToolArgs = ({
  tool,
  stat,
  province,
  food,
  year,
}: {
  tool: ToolName;
  stat: Statistic;
  province: string;
  food: string;
  year: number;
}): Record<string, unknown> => {
  if (tool === "list_provinces") {
    return {};
  }
  if (tool === "purchasing_power") {
    return { province, food, year };
  }
  if (tool === "rank_provinces") {
    return { food, year };
  }
  if (tool === "province_statistic") {
    return { statistic: stat, province, year };
  }
  return { statistic: stat, year };
};

export const McpView = ({ filters }: { filters: Filters }) => {
  const endpoint = `${location.origin}/mcp`;
  const [tool, setTool] = useState<ToolName>(
    filters.question === "food" ? "purchasing_power" : "province_statistic"
  );
  const [stat, setStat] = useState<Statistic>(
    filters.question === "food" ? "investment" : filters.question
  );
  const [province, setProvince] = useState<string>(filters.province);
  const [food, setFood] = useState<string>(filters.food);
  const [year, setYear] = useState<number>(filters.year);
  const [client, setClient] = useState<ClientId>("codex");
  const [pane, setPane] = useState<"response" | "request">("response");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RunState | null>(null);

  const needsStat =
    tool === "province_statistic" || tool === "rank_by_statistic";
  const needsFood = tool === "purchasing_power" || tool === "rank_provinces";
  const needsProvince =
    tool === "purchasing_power" || tool === "province_statistic";
  const needsYear = tool !== "list_provinces";

  const availableYears = needsStat ? yearsFor(stat) : yearsFor("food");
  const activeYear = availableYears.includes(year)
    ? year
    : (availableYears.at(-1) ?? 2025);

  const args = buildToolArgs({ tool, stat, province, food, year: activeYear });
  const rpcPayload = {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: tool, arguments: args },
  };
  const compactRpc = JSON.stringify(rpcPayload);
  const prettyRpc = JSON.stringify(rpcPayload, null, 2);

  const runTool = async () => {
    setRunning(true);
    const started = performance.now();
    try {
      const response = await fetch("/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: compactRpc,
      });
      const elapsedMs = Math.round(performance.now() - started);
      const text = await response.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
      const rpcResult = parsed?.result as Record<string, unknown> | undefined;
      const structured = rpcResult?.structuredContent;
      const receiptsMap = new Map<string, Receipt>();
      collectReceipts(structured, receiptsMap);
      const parity =
        response.ok && structured
          ? verifyParity(tool, args, structured)
          : "skipped";
      setResult({
        status: response.status,
        elapsedMs,
        parity,
        requestJson: prettyRpc,
        responseJson: parsed ? JSON.stringify(parsed, null, 2) : text,
        receipts: [...receiptsMap.values()],
        error: response.ok ? undefined : `HTTP ${response.status}`,
      });
      setPane("response");
      setRunning(false);
    } catch (error) {
      setResult({
        status: 0,
        elapsedMs: Math.round(performance.now() - started),
        parity: "skipped",
        requestJson: prettyRpc,
        responseJson: "",
        receipts: [],
        error: error instanceof Error ? error.message : "Could not reach /mcp",
      });
      setRunning(false);
    }
  };

  const activeProvinceLabel =
    provinceOptions.find((item) => item.value === province)?.label ?? province;
  const examplePrompt = needsStat
    ? `${views[stat].example(activeProvinceLabel, activeYear, food)} Cite the official sources and SHA-256 hashes.`
    : `${views.food.example(activeProvinceLabel, activeYear, food)} Cite both official sources and SHA-256 hashes.`;

  return (
    <div className="workbench-stack">
      <div className="workbench-head">
        <div>
          <h1>Run the live public MCP server</h1>
          <p className="text-muted-foreground text-sm">
            Send a JSON-RPC request to{" "}
            <code className="font-mono text-xs">{endpoint}</code> and inspect
            the verified source receipts.
          </p>
        </div>
        <Button onClick={runTool} disabled={running}>
          <Play data-icon="inline-start" />
          {running ? "Running..." : "Run tool"}
        </Button>
      </div>

      <div className="mcp-controls">
        <Picker
          label="Tool"
          value={tool}
          items={toolOptions}
          onChange={(val) => setTool(val as ToolName)}
        />
        {needsStat && (
          <Picker
            label="Statistic"
            value={stat}
            items={statOptions}
            onChange={(val) => setStat(val as Statistic)}
          />
        )}
        {needsFood && (
          <Picker
            label="Food"
            value={food}
            items={foodOptions}
            onChange={setFood}
          />
        )}
        {needsProvince && (
          <Picker
            label="Province"
            value={province}
            items={provinceOptions}
            onChange={setProvince}
          />
        )}
        {needsYear && (
          <Picker
            label="Year"
            value={String(activeYear)}
            items={availableYears.map((y) => ({
              value: String(y),
              label: String(y),
            }))}
            onChange={(val) => setYear(Number(val))}
          />
        )}
      </div>

      <McpConsole
        pane={pane}
        setPane={setPane}
        prettyRpc={prettyRpc}
        result={result}
      />

      <ClientConnect
        client={client}
        setClient={setClient}
        snippet={clientSnippet(client, endpoint, compactRpc)}
        examplePrompt={examplePrompt}
      />
    </div>
  );
};
