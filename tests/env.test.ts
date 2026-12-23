import { describe, expect, test } from "vitest";
import { EnvError, readEnv } from "../src/env.ts";

describe("readEnv", () => {
  test("applies defaults", () => {
    expect(readEnv({})).toEqual({
      dataDir: "/data",
      httpPort: 8080,
      timezone: "Europe/Berlin",
      adminPassword: undefined,
      verbose: false,
      trustProxy: false,
    });
  });

  test("reads given values", () => {
    const env = readEnv({
      DATA_DIR: "/tmp/x",
      HTTP_PORT: "9000",
      TIMEZONE: "Europe/Vienna",
      ADMIN_PASSWORD: "secret",
      VERBOSE: "true",
      TRUST_PROXY: "1",
    });
    expect(env).toEqual({
      dataDir: "/tmp/x",
      httpPort: 9000,
      timezone: "Europe/Vienna",
      adminPassword: "secret",
      verbose: true,
      trustProxy: true,
    });
  });

  test("empty ADMIN_PASSWORD counts as unset", () => {
    expect(readEnv({ ADMIN_PASSWORD: "" }).adminPassword).toBeUndefined();
  });

  test("rejects an invalid time zone", () => {
    expect(() => readEnv({ TIMEZONE: "Mars/Base" })).toThrow(EnvError);
    expect(() => readEnv({ TIMEZONE: "Mars/Base" })).toThrow(/TIMEZONE/);
  });

  test.each(["0", "70000", "abc", "-1", "80.5"])("rejects HTTP_PORT=%s", (port) => {
    expect(() => readEnv({ HTTP_PORT: port })).toThrow(/HTTP_PORT/);
  });
});
