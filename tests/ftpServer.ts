import { createServer } from "node:net";
import { FtpSrv } from "ftp-srv";

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

export interface TestFtp {
  port: number;
  close(): Promise<void>;
}

/** In-process FTP server serving `root`; only `user`/`password` (or anonymous if allowed) may log in. */
export async function startFtp(
  root: string,
  opts: { user?: string; password?: string; anonymous?: boolean } = {},
): Promise<TestFtp> {
  const port = await freePort();
  const server = new FtpSrv({
    url: `ftp://127.0.0.1:${port}`,
    pasv_url: "127.0.0.1",
    pasv_min: 40000,
    pasv_max: 49999,
    anonymous: opts.anonymous ?? false,
    greeting: "test",
    log: {
      trace() {},
      debug() {},
      info() {},
      warn() {},
      error() {},
      child() {
        return this;
      },
    } as never,
  });
  server.on("login", ({ username, password }, resolve, reject) => {
    const anonymousOk = opts.anonymous && username === "anonymous";
    if (anonymousOk || (username === opts.user && password === opts.password)) resolve({ root });
    else reject(new Error("Login incorrect"));
  });
  await server.listen();
  return { port, close: () => server.close() };
}
