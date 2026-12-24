import { pino, type Logger } from "pino";

export type { Logger };

/** stdout logger; passwords, tokens and cookies are always redacted. */
export function createLogger(verbose: boolean, destination?: pino.DestinationStream): Logger {
  return pino(
    {
      level: verbose ? "debug" : "info",
      base: undefined,
      redact: {
        paths: [
          "password",
          "token",
          "userKey",
          "*.password",
          "*.token",
          "*.userKey",
          "*.*.password",
          "*.*.token",
          "*.*.userKey",
          "settings",
          "*.settings",
          "req.headers.cookie",
          "req.headers.authorization",
          'res.headers["set-cookie"]',
        ],
        censor: "[redacted]",
      },
    },
    destination,
  );
}
