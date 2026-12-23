import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { databaseFromEnv, openConfig } from "../src/config/open.ts";
import { publicDatabase, publicInstallation } from "../src/config/public.ts";
import {
  buildDatabase,
  buildInstallation,
  ValidationError,
  type DatabaseConfig,
  type Installation,
} from "../src/config/schema.ts";
import { ConfigFileError, ConfigStore } from "../src/config/store.ts";
import { influxInput } from "./appHelpers.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "sl-config-"));
const ftp = (extra: Record<string, unknown> = {}) => ({
  name: "Dach",
  source: { type: "ftp", host: "10.0.0.5", directory: "/", ...extra },
});

function fieldErrors(fn: () => unknown): Record<string, string> {
  try {
    fn();
  } catch (err) {
    if (err instanceof ValidationError) return err.fields;
    throw err;
  }
  throw new Error("expected a ValidationError");
}

describe("installation validation", () => {
  test("defaults for a new FTP installation", () => {
    const i = buildInstallation(ftp(), undefined, [], "id1");
    expect(i).toEqual({
      id: "id1",
      name: "Dach",
      enabled: true,
      intervalSeconds: 600,
      source: { type: "ftp", host: "10.0.0.5", port: 21, username: "", password: "", directory: "/" },
    });
  });

  test("local installation", () => {
    const i = buildInstallation(
      { name: "L", source: { type: "local", directory: "/import" } },
      undefined,
      [],
      "x",
    );
    expect(i.source).toEqual({ type: "local", directory: "/import" });
  });

  test("duplicate name is rejected case-insensitively", () => {
    const existing = buildInstallation(ftp(), undefined, [], "a");
    expect(
      fieldErrors(() => buildInstallation({ ...ftp(), name: "dach" }, undefined, [existing], "b")),
    ).toEqual({
      name: "Name wird bereits verwendet",
    });
  });

  test("invalid values are reported per field", () => {
    const errors = fieldErrors(() =>
      buildInstallation(
        { name: "", intervalSeconds: 10, source: { type: "ftp", host: "", port: 70000 } },
        undefined,
        [],
        "x",
      ),
    );
    expect(Object.keys(errors).sort()).toEqual(["intervalSeconds", "name", "source.host", "source.port"]);
  });

  test.each([59, 86401, 1.5, "abc"])("interval %s rejected", (v) => {
    expect(
      fieldErrors(() => buildInstallation({ ...ftp(), intervalSeconds: v }, undefined, [], "x")),
    ).toHaveProperty("intervalSeconds");
  });

  test("name longer than 64 characters", () => {
    expect(
      fieldErrors(() => buildInstallation({ ...ftp(), name: "x".repeat(65) }, undefined, [], "x")),
    ).toHaveProperty("name");
  });

  test("unknown source type", () => {
    expect(
      fieldErrors(() => buildInstallation({ name: "a", source: { type: "sftp" } }, undefined, [], "x")),
    ).toHaveProperty("source.type");
  });

  test("update keeps unspecified fields and the password", () => {
    const prev = buildInstallation(ftp({ password: "secret", username: "u" }), undefined, [], "a");
    const next = buildInstallation({ intervalSeconds: 300 }, prev, [], "a");
    expect(next.intervalSeconds).toBe(300);
    expect(next.source).toEqual(prev.source);
    const partial = buildInstallation({ source: { host: "10.0.0.6" } }, prev, [], "a");
    expect(partial.source).toMatchObject({
      type: "ftp",
      host: "10.0.0.6",
      password: "secret",
      username: "u",
    });
  });

  test("empty password clears it", () => {
    const prev = buildInstallation(ftp({ password: "secret" }), undefined, [], "a");
    expect(buildInstallation({ source: { password: "" } }, prev, [], "a").source).toMatchObject({
      password: "",
    });
  });
});

describe("database validation", () => {
  const build = (input: unknown, existing?: DatabaseConfig, others: DatabaseConfig[] = []) =>
    buildDatabase(input, existing, others, "d1");

  test("valid settings are trimmed", () => {
    expect(build(influxInput("http://influxdb:8086/", { org: " home " }))).toEqual({
      id: "d1",
      type: "influxdb2",
      name: "InfluxDB",
      enabled: true,
      settings: { url: "http://influxdb:8086", org: "home", bucket: "solar", token: "t" },
    });
  });

  test("errors are reported per field", () => {
    expect(
      fieldErrors(() => build({ type: "influxdb2", name: "", settings: { url: "influxdb:8086" } })),
    ).toEqual({
      name: "Name ist erforderlich",
      "settings.url": "URL muss mit http:// oder https:// beginnen",
      "settings.org": "Organisation ist erforderlich",
      "settings.bucket": "Bucket ist erforderlich",
    });
    expect(fieldErrors(() => build({ type: "oracle", name: "x" }))).toHaveProperty("type");
  });

  test("names are unique; secrets are kept when omitted and cleared with an empty string", () => {
    const prev = build(influxInput("http://i"));
    expect(fieldErrors(() => build(influxInput("http://j"), undefined, [prev]))).toHaveProperty("name");
    expect(build({ settings: { bucket: "b2" } }, prev).settings).toEqual({ ...prev.settings, bucket: "b2" });
    expect(build({ settings: { token: "" } }, prev).settings.token).toBe("");
  });
});

describe("secrets are write-only", () => {
  test("installation password is replaced by passwordSet", () => {
    const i = buildInstallation(ftp({ password: "secret" }), undefined, [], "a");
    const pub = publicInstallation(i);
    expect(pub.source).toEqual({
      type: "ftp",
      host: "10.0.0.5",
      port: 21,
      username: "",
      directory: "/",
      passwordSet: true,
    });
    expect(JSON.stringify(pub)).not.toContain("secret");
    expect(publicInstallation(buildInstallation(ftp(), undefined, [], "b")).source).toMatchObject({
      passwordSet: false,
    });
  });

  test("database secrets are reduced to their keys", () => {
    const pub = publicDatabase(
      buildDatabase(influxInput("http://i", { token: "geheim" }), undefined, [], "a"),
    );
    expect(pub.settings).toEqual({ url: "http://i", org: "home", bucket: "solar" });
    expect(pub.secretsSet).toEqual(["token"]);
    expect(JSON.stringify(pub)).not.toContain("geheim");
  });
});

describe("ConfigStore", () => {
  test("survives a reload and writes mode 0600", async () => {
    const dir = tmp();
    const store = await ConfigStore.create(dir);
    await store.createInstallation(ftp({ password: "pw" }));
    await store.createInstallation({ name: "Scheune", source: { type: "local", directory: "/x" } });
    await store.createDatabase(influxInput("http://influxdb:8086"));

    const reloaded = await ConfigStore.load(dir);
    expect(reloaded.installations.map((i) => i.name)).toEqual(["Dach", "Scheune"]);
    expect(reloaded.installations[0]!.source).toMatchObject({ password: "pw" });
    expect(reloaded.databases).toEqual(store.databases);
    expect(reloaded.databases[0]!.settings.token).toBe("t");
    expect(statSync(store.path).mode & 0o777).toBe(0o600);
  });

  test("invalid file aborts and is not overwritten", async () => {
    const dir = tmp();
    writeFileSync(join(dir, "config.json"), "{ not json");
    await expect(ConfigStore.load(dir)).rejects.toBeInstanceOf(ConfigFileError);
    writeFileSync(
      join(dir, "config.json"),
      JSON.stringify({ version: 2, databases: [], installations: [{ id: "a", name: "" }] }),
    );
    await expect(ConfigStore.load(dir)).rejects.toThrow(/installations\[0\]/);
    await expect(openConfig(dir, {})).rejects.toBeInstanceOf(ConfigFileError);
    expect(readFileSync(join(dir, "config.json"), "utf8")).toContain('"name":""');
  });

  test("concurrent updates are not lost", async () => {
    const dir = tmp();
    const store = await ConfigStore.create(dir);
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        store.createInstallation({ name: `A${i}`, source: { type: "local", directory: "/d" } }),
      ),
    );
    const a0 = store.installations.find((i) => i.name === "A0")!;
    await Promise.all([
      store.updateInstallation(a0.id, { intervalSeconds: 120 }),
      store.updateInstallation(a0.id, { enabled: false }),
      store.createDatabase(influxInput("http://i")),
    ]);
    const reloaded = await ConfigStore.load(dir);
    expect(reloaded.installations).toHaveLength(20);
    expect(reloaded.getInstallation(a0.id)).toMatchObject({ intervalSeconds: 120, enabled: false });
    expect(reloaded.databases).toHaveLength(1);
  });

  test("rejected change leaves the store unchanged; events fire on success", async () => {
    const store = await ConfigStore.create(tmp());
    const events: string[] = [];
    store.on("installationAdded", (i) => events.push(`add:${i.name}`));
    store.on("installationUpdated", (i, prev) => events.push(`upd:${prev.name}->${i.name}`));
    store.on("installationRemoved", (i) => events.push(`del:${i.name}`));
    const a = await store.createInstallation(ftp());
    await expect(store.createInstallation(ftp())).rejects.toBeInstanceOf(ValidationError);
    await store.updateInstallation(a.id, { name: "Dach2" });
    expect(await store.updateInstallation("nope", { name: "x" })).toBeUndefined();
    expect(await store.deleteInstallation(a.id)).toBe(true);
    expect(await store.deleteInstallation(a.id)).toBe(false);
    expect(events).toEqual(["add:Dach", "upd:Dach->Dach2", "del:Dach2"]);
    expect(store.installations).toEqual([]);
  });
});

describe("one-time import from environment", () => {
  const legacy = {
    SOLAR_LOG_NAME: "PV-Anlage",
    FTP_HOST: "10.0.0.5",
    FTP_DIRECTORY: "/",
    FTP_USERNAME: "solar",
    FTP_PASSWORD: "Legacy-FTP-Secret",
    INFLUXDB_HOST: "http://influxdb",
    INFLUXDB_ORG: "home",
    INFLUXDB_BUCKET: "solar",
    INFLUXDB_TOKEN: "t",
  };

  test("upgrade from the Python version", async () => {
    const dir = tmp();
    const { store, notices } = await openConfig(dir, legacy);
    expect(store.installations).toHaveLength(1);
    const [i] = store.installations as [Installation];
    expect(i).toMatchObject({
      name: "PV-Anlage",
      enabled: true,
      intervalSeconds: 600,
      source: {
        type: "ftp",
        host: "10.0.0.5",
        port: 21,
        username: "solar",
        password: "Legacy-FTP-Secret",
        directory: "/",
      },
    });
    expect(store.databases).toMatchObject([{ enabled: true, ...influxInput("http://influxdb:8086") }]);
    expect(notices.join("\n")).not.toContain("Legacy-FTP-Secret");
    expect((await ConfigStore.load(dir)).installations).toHaveLength(1);
  });

  test("local DIRECTORY and default name", async () => {
    const { store } = await openConfig(tmp(), { DIRECTORY: "/data" });
    expect(store.installations[0]).toMatchObject({
      name: "PV-Anlage",
      source: { type: "local", directory: "/data" },
    });
  });

  test("FTP wins over DIRECTORY, as in the Python exporter", async () => {
    const { store } = await openConfig(tmp(), { ...legacy, DIRECTORY: "/data" });
    expect(store.installations[0]!.source.type).toBe("ftp");
  });

  test("fresh install without env", async () => {
    const { store } = await openConfig(tmp(), {});
    expect(store.installations).toEqual([]);
    expect(store.databases).toEqual([]);
  });

  test("influx variables: port, missing scheme, port in the host", () => {
    const url = (env: Record<string, string>) =>
      databaseFromEnv({ INFLUXDB_ORG: "o", INFLUXDB_BUCKET: "b", ...env }, [])?.settings.url;
    expect(url({ INFLUXDB_HOST: "influxdb", INFLUXDB_PORT: "9999" })).toBe("http://influxdb:9999");
    expect(url({ INFLUXDB_HOST: "https://influxdb" })).toBe("https://influxdb:8086");
    expect(url({ INFLUXDB_HOST: "http://influxdb:8086/" })).toBe("http://influxdb:8086");
  });

  test("incomplete influx variables create no database but a notice", async () => {
    const { store, notices } = await openConfig(tmp(), {
      INFLUXDB_HOST: "influxdb",
      INFLUXDB_ORG: "o",
      INFLUXDB_TOKEN: "geheim",
    });
    expect(store.databases).toEqual([]);
    expect(notices.join("\n")).toMatch(/settings\.bucket/);
    expect(notices.join("\n")).not.toContain("geheim");
  });

  test("env is ignored once a config file exists", async () => {
    const dir = tmp();
    await openConfig(dir, legacy);
    const { store, notices } = await openConfig(dir, { ...legacy, FTP_HOST: "10.9.9.9" });
    expect(store.installations[0]!.source).toMatchObject({ host: "10.0.0.5" });
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatch(/Ignoring environment variables .*FTP_HOST/);
  });
});

describe("upgrade from solarlog-exporter 2", () => {
  const v1 = {
    version: 1,
    influx: { url: "http://influxdb:8086", org: "home", bucket: "solar", token: "Token-Geheim" },
    installations: [
      {
        id: "a1",
        name: "Dach",
        enabled: true,
        intervalSeconds: 300,
        source: {
          type: "ftp",
          host: "10.0.0.5",
          port: 2121,
          username: "u",
          password: "FTP-Geheim",
          directory: "/",
        },
      },
      {
        id: "a2",
        name: "Scheune",
        enabled: false,
        intervalSeconds: 600,
        source: { type: "local", directory: "/x" },
      },
    ],
  };
  const write = (config: unknown) => {
    const dir = tmp();
    const text = JSON.stringify(config);
    writeFileSync(join(dir, "config.json"), text);
    return { dir, text };
  };

  test("keeps installations, turns InfluxDB into a database and saves a backup", async () => {
    const { dir, text } = write(v1);
    const { store, notices } = await openConfig(dir, {});
    expect(store.installations).toEqual(v1.installations);
    expect(store.databases).toEqual([
      { id: expect.any(String), type: "influxdb2", name: "InfluxDB", enabled: true, settings: v1.influx },
    ]);
    const backup = join(dir, "config.v1.json");
    expect(readFileSync(backup, "utf8")).toBe(text);
    expect(statSync(backup).mode & 0o777).toBe(0o600);
    expect(notices.join("\n")).toContain("Upgraded");
    expect(notices.join("\n")).not.toContain("Geheim");

    const again = await openConfig(dir, {}); // now the current version
    expect(again.store.databases).toEqual(store.databases);
    expect(again.notices).toEqual([]);
  });

  test("InfluxDB that was never set up", async () => {
    const empty = write({ ...v1, influx: { url: "", org: "", bucket: "", token: "" } });
    expect((await openConfig(empty.dir, {})).store.databases).toEqual([]);
    const partial = write({ ...v1, influx: { ...v1.influx, bucket: "" } });
    const { store, notices } = await openConfig(partial.dir, {});
    expect(store.databases).toEqual([]);
    expect(store.installations).toHaveLength(2);
    expect(notices.join("\n")).toMatch(/incomplete.*Bucket/);
  });

  test("an invalid file is left alone", async () => {
    const { dir, text } = write({ ...v1, installations: [{ id: "a", name: "" }] });
    await expect(openConfig(dir, {})).rejects.toBeInstanceOf(ConfigFileError);
    expect(readFileSync(join(dir, "config.json"), "utf8")).toBe(text);
    expect(existsSync(join(dir, "config.v1.json"))).toBe(false);
  });
});
