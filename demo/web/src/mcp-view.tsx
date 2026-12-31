import { ArrowUpRight, CircleAlert, Play } from "lucide-react";
import { useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import { statistics } from "../../model.mjs";
import { CopyButton } from "./copy-button";
import { Picker, SearchPicker } from "./picker";
import type { Client, Filters, Question, Statistic, Tool } from "./questions";
import {
  clients,
  foodOptions,
  provinceOptions,
  tools,
  usesFood,
  usesStatistic,
  views,
  yearOptions,
} from "./questions";

const repository = "https://github.com/frsswq/almanak-mcp";
const endpoint = `${location.origin}/mcp`;

const toolOptions = tools.map((value) => ({ value, label: value }));
const statisticOptions = (Object.keys(statistics) as Statistic[]).map(
  (value) => ({ value, label: views[value].label })
);

const setup: Record<Client, { label: string; text: string }> = {
  codex: {
    label: "Codex",
    text: `codex mcp add almanak-explorer --url ${endpoint}`,
  },
  claude: {
    label: "Claude Code",
    text: `claude mcp add --transport http almanak-explorer ${endpoint}`,
  },
  pi: { label: "Pi", text: `pi mcp add almanak-explorer --url ${endpoint}` },
  antigravity: {
    label: "Antigravity",
    text: `agy mcp add almanak-explorer --url ${endpoint}`,
  },
  cursor: {
    label: "Cursor",
    text: JSON.stringify(
      { mcpServers: { "almanak-explorer": { url: endpoint } } },
      null,
      2
    ),
  },
  vscode: {
    label: "VS Code",
    text: JSON.stringify(
      { servers: { "almanak-explorer": { type: "http", url: endpoint } } },
      null,
      2
    ),
  },
  other: { label: "Other", text: endpoint },
};

const toolArguments = ({
  tool,
  question,
  province,
  food,
  year,
}: Filters): Record<string, unknown> => {
  switch (tool) {
    case "purchasing_power": {
      return { province, food, year };
    }
    case "rank_provinces": {
      return { food, year };
    }
    case "province_statistic": {
      return { statistic: question, province, year };
    }
    case "rank_by_statistic": {
      return { statistic: question, year };
    }
    default: {
      return {};
    }
  }
};

const callServer = async (body: string) => {
  try {
    const response = await fetch("/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    const text = await response.text();
    if (!response.ok) {
      return { text, error: `The server returned HTTP ${response.status}.` };
    }
    return { text: JSON.stringify(JSON.parse(text), null, 2), error: null };
  } catch {
    return { text: "", error: "Could not reach the server. Try again." };
  }
};

const Connect = ({
  client,
  example,
  change,
}: {
  client: Client;
  example: string;
  change: (next: Partial<Filters>) => void;
}) => (
  <>
    <div className="workbench-head">
      <h1>Connect MCP to your AI assistant</h1>
      <a
        className="inline-flex items-center gap-1 text-sm underline underline-offset-4"
        href={`${repository}#use-the-indonesian-data`}
      >
        Request the full dataset
        <ArrowUpRight aria-hidden="true" className="size-3.5" />
      </a>
    </div>
    <div className="flex flex-col gap-3">
      <ToggleGroup
        aria-label="AI assistant"
        className="w-full flex-wrap"
        deselectable={false}
        size="sm"
        value={[client]}
        onValueChange={([next]) => {
          if (next) {
            change({ client: next as Client });
          }
        }}
      >
        {clients.map((id) => (
          <ToggleGroupItem key={id} value={id}>
            {setup[id].label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <div className="copy-block">
        <pre>
          <code>{setup[client].text}</code>
        </pre>
        <CopyButton
          key={client}
          text={setup[client].text}
          label="Copy setup"
          size="icon-sm"
        />
      </div>
    </div>
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-bold">Example question</h2>
      <div className="copy-block">
        <p>{example}</p>
        <CopyButton
          key={example}
          text={example}
          label="Copy question"
          size="icon-sm"
        />
      </div>
    </section>
  </>
);

const ToolPickers = ({
  filters,
  change,
}: {
  filters: Filters;
  change: (next: Partial<Filters>) => void;
}) => {
  const { tool, question, province, food, year } = filters;
  const needsProvince =
    tool === "purchasing_power" || tool === "province_statistic";
  return (
    <div className="workbench-controls">
      <Picker
        label="Tool"
        value={tool}
        items={toolOptions}
        change={(value) => {
          const next = value as Tool;
          change({
            tool: next,
            question:
              usesStatistic(next) && question === "food"
                ? "investment"
                : question,
          });
        }}
      />
      {usesStatistic(tool) && (
        <Picker
          label="Statistic"
          value={question}
          items={statisticOptions}
          change={(value) => change({ question: value as Statistic })}
        />
      )}
      {usesFood(tool) && (
        <Picker
          label="Food"
          value={food}
          items={foodOptions}
          change={(value) => change({ food: value })}
        />
      )}
      {needsProvince && (
        <SearchPicker
          label="Province"
          value={province}
          items={provinceOptions}
          change={(value) => change({ province: value })}
        />
      )}
      {tool !== "list_provinces" && (
        <Picker
          label="Year"
          value={String(year)}
          items={yearOptions(filters).map((value) => ({
            value: String(value),
            label: String(value),
          }))}
          change={(value) => change({ year: Number(value) })}
        />
      )}
    </div>
  );
};

export const McpView = ({
  filters,
  change,
}: {
  filters: Filters;
  change: (next: Partial<Filters>) => void;
}) => {
  const { tool, question, province, food, year, client } = filters;
  const [showRequest, setShowRequest] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<
    (Awaited<ReturnType<typeof callServer>> & { request: string }) | null
  >(null);

  const payload = {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: tool, arguments: toolArguments(filters) },
  };
  const request = JSON.stringify(payload, null, 2);
  // A response belongs only to the request that produced it.
  const response = result?.request === request ? result : null;
  const shown = response?.text && !showRequest ? response.text : request;

  const place =
    provinceOptions.find((item) => item.value === province)?.label ?? province;
  const exampleQuestion: Question = usesStatistic(tool) ? question : "food";

  const runTool = async () => {
    setRunning(true);
    const next = await callServer(JSON.stringify(payload));
    setResult({ ...next, request });
    setShowRequest(false);
    setRunning(false);
  };

  return (
    <div className="workbench-stack">
      <Connect
        client={client}
        example={`${views[exampleQuestion].example(place, year, food)} Cite the sources.`}
        change={change}
      />

      <section className="flex flex-col gap-4">
        <div className="workbench-head">
          <h2 className="text-lg font-bold">Test the server</h2>
          <Button onClick={runTool} disabled={running}>
            <Play data-icon="inline-start" />
            Run tool
          </Button>
        </div>
        <ToolPickers filters={filters} change={change} />

        <div className="flex flex-col gap-2">
          <div className="flex min-h-7 items-center justify-between gap-2">
            {response?.text ? (
              <ToggleGroup
                aria-label="Message"
                deselectable={false}
                size="sm"
                value={[showRequest ? "request" : "response"]}
                onValueChange={([next]) => setShowRequest(next === "request")}
              >
                <ToggleGroupItem value="response">Response</ToggleGroupItem>
                <ToggleGroupItem value="request">Request</ToggleGroupItem>
              </ToggleGroup>
            ) : (
              <h3 className="text-sm font-medium">Request</h3>
            )}
            <CopyButton
              key={shown}
              text={shown}
              label={shown === request ? "Copy request" : "Copy response"}
              size="icon-sm"
            />
          </div>
          {response?.error && (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertDescription>{response.error}</AlertDescription>
            </Alert>
          )}
          <pre className="code-block">
            <code>{shown}</code>
          </pre>
        </div>
      </section>
    </div>
  );
};
