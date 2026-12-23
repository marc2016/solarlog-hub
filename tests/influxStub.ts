import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { gunzipSync } from "node:zlib";

export interface StubRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  body: string;
  auth: string | undefined;
}

type Handler = (req: StubRequest, res: ServerResponse) => void;

/** Minimal fake InfluxDB 2 HTTP API for tests. */
export interface InfluxStub {
  url: string;
  requests: StubRequest[];
  writes: StubRequest[];
  /** Override per path, e.g. "/api/v2/query". */
  handlers: Map<string, Handler>;
  /** Rows returned by /api/v2/query when no handler is set. */
  queryRows: Record<string, string>[];
  close(): Promise<void>;
}

export function csv(rows: Record<string, string>[]): string {
  if (rows.length === 0) return "";
  const cols = Object.keys(rows[0]!);
  const lines = [["", "result", "table", ...cols].join(",")];
  for (const r of rows) lines.push(["", "_result", "0", ...cols.map((c) => r[c] ?? "")].join(","));
  return lines.join("\r\n") + "\r\n\r\n";
}

export function respondCsv(res: ServerResponse, rows: Record<string, string>[]): void {
  res.writeHead(200, { "content-type": "text/csv; charset=utf-8" });
  res.end(csv(rows));
}

export function respondError(res: ServerResponse, status: number, message: string): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ code: status === 401 ? "unauthorized" : "internal error", message }));
}

export async function startInfluxStub(): Promise<InfluxStub> {
  const stub: InfluxStub = {
    url: "",
    requests: [],
    writes: [],
    handlers: new Map(),
    queryRows: [],
    close: async () => {},
  };
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://stub");
      const r: StubRequest = {
        method: req.method ?? "GET",
        path: url.pathname,
        query: url.searchParams,
        body: (req.headers["content-encoding"] === "gzip"
          ? gunzipSync(Buffer.concat(chunks))
          : Buffer.concat(chunks)
        ).toString("utf8"),
        auth: req.headers.authorization,
      };
      stub.requests.push(r);
      const custom = stub.handlers.get(r.path);
      if (custom) return custom(r, res);
      if (r.path === "/api/v2/write") {
        stub.writes.push(r);
        res.writeHead(204);
        return res.end();
      }
      if (r.path === "/api/v2/query") return respondCsv(res, stub.queryRows);
      if (r.path === "/health") {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ status: "pass" }));
      }
      res.writeHead(404);
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  stub.url = `http://127.0.0.1:${port}`;
  stub.close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  return stub;
}
