import { ConfigFileError } from "./config/store.ts";
import { EnvError, loadDotEnv, readEnv } from "./env.ts";
import { createLogger } from "./log.ts";
import { startServer } from "./server.ts";

async function main(): Promise<void> {
  loadDotEnv();
  let env;
  try {
    env = readEnv();
  } catch (err) {
    if (err instanceof EnvError) {
      createLogger(false).fatal(`Configuration error: ${err.message}`);
      process.exit(1);
    }
    throw err;
  }
  const logger = createLogger(env.verbose);

  let server;
  try {
    server = await startServer(env, process.env, logger);
  } catch (err) {
    logger.fatal(err instanceof ConfigFileError ? err.message : { err }, "Start-up failed");
    process.exit(1);
  }

  const stop = (signal: string) => {
    logger.info(`Received ${signal}`);
    server.shutdown(30_000).then(
      () => process.exit(0),
      (err: unknown) => {
        logger.error({ err }, "Error during shutdown");
        process.exit(1);
      },
    );
  };
  process.once("SIGTERM", () => stop("SIGTERM"));
  process.once("SIGINT", () => stop("SIGINT"));
}

void main();
