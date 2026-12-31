import path from "node:path";
import { pathToFileURL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Connect, Plugin } from "vite";
import { defineConfig } from "vite";

interface WorkerModule {
  default: { fetch: (req: Request, env: unknown) => Promise<Response> };
}

const workerEntry = pathToFileURL(
  path.resolve(import.meta.dirname, "../worker.mjs")
).href;

const handleWorkerRequest = async (
  req: Connect.IncomingMessage,
  res: {
    statusCode: number;
    setHeader: (name: string, value: string) => void;
    end: (chunk?: Buffer) => void;
  },
  next: Connect.NextFunction
) => {
  const rawUrl = req.url ?? "/";
  const [pathname] = rawUrl.split("?");
  if (!["/mcp", "/api/explore", "/card.svg"].includes(pathname)) {
    next();
    return;
  }
  try {
    const mod = (await import(workerEntry)) as WorkerModule;
    const origin = `http://${req.headers.host ?? "localhost"}`;
    const chunks: Buffer[] = [];
    if (req.method !== "GET" && req.method !== "HEAD") {
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
    }
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (typeof value === "string") {
        headers.set(key, value);
      } else if (Array.isArray(value)) {
        headers.set(key, value.join(", "));
      }
    }
    const request = new Request(new URL(rawUrl, origin), {
      method: req.method,
      headers,
      body: chunks.length > 0 ? Buffer.concat(chunks) : undefined,
    });
    const response = await mod.default.fetch(request, {
      REQUESTS: { limit: () => Promise.resolve({ success: true }) },
    });
    res.statusCode = response.status;
    for (const [key, value] of response.headers.entries()) {
      res.setHeader(key, value);
    }
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    return next(error);
  }
};

const attachWorker = (middlewares: Connect.Server) => {
  middlewares.use((req, res, next) => {
    void handleWorkerRequest(req, res, next);
  });
};

const almanakWorkerPlugin = (): Plugin => ({
  name: "almanak-worker-dev",
  configureServer(server) {
    attachWorker(server.middlewares);
  },
  configurePreviewServer(server) {
    attachWorker(server.middlewares);
  },
});

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), almanakWorkerPlugin()],
  optimizeDeps: {
    exclude: ["@sqlite.org/sqlite-wasm"],
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: "data", test: /demo\/\w+\.json$/u }],
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
});
