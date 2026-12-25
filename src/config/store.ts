import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { constants } from "node:fs";
import { access, mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import {
  buildDatabase,
  buildInstallation,
  CONFIG_VERSION,
  isObject,
  parseNotifications,
  parseStoredConfig,
  type DatabaseConfig,
  type Installation,
  type StoredConfig,
} from "./schema.ts";
import type { Notifications } from "./notifications.ts";
import { upgradeConfig } from "./upgrade.ts";

export const CONFIG_FILE = "config.json";
/** Untouched copy of a config file from before an upgrade; version 1 is solarlog-exporter. */
export const backupFile = (version: number) => `config.v${version}.json`;

export class ConfigFileError extends Error {
  override name = "ConfigFileError";
}

export interface ConfigEvents {
  installationAdded: [Installation];
  installationUpdated: [Installation, Installation]; // (new, previous)
  installationRemoved: [Installation];
}

/**
 * Persistent configuration in `<dataDir>/config.json`. Writes are atomic
 * (temp file + fsync + rename, mode 0600) and serialised through one queue.
 */
export class ConfigStore extends EventEmitter<ConfigEvents> {
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(
    readonly path: string,
    private config: StoredConfig,
  ) {
    super();
  }

  static async exists(dataDir: string): Promise<boolean> {
    try {
      await access(join(dataDir, CONFIG_FILE), constants.F_OK);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Loads an existing config file. Invalid files are never overwritten. A file of
   * an older version is upgraded after saving a copy of it; `notices` collects what was done.
   */
  static async load(dataDir: string, notices: string[] = []): Promise<ConfigStore> {
    const path = join(dataDir, CONFIG_FILE);
    let text: string;
    let raw: unknown;
    try {
      text = await readFile(path, "utf8");
      raw = JSON.parse(text);
    } catch (err) {
      throw new ConfigFileError(`Cannot read ${path}: ${err instanceof Error ? err.message : String(err)}`);
    }
    try {
      if (!isObject(raw) || typeof raw.version !== "number" || raw.version >= CONFIG_VERSION)
        return new ConfigStore(path, parseStoredConfig(raw));
      const store = new ConfigStore(path, upgradeConfig(raw, notices));
      const backup = join(dataDir, backupFile(raw.version));
      await writeAtomically(backup, text);
      await store.persist(store.config);
      const origin = raw.version === 1 ? "solarlog-exporter" : `config version ${raw.version}`;
      notices.push(`Upgraded ${path} from ${origin}. The original is kept as ${backup}.`);
      return store;
    } catch (err) {
      throw new ConfigFileError(`Invalid ${path}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Creates a new config file with the given initial content. */
  static async create(
    dataDir: string,
    initial?: Partial<Omit<StoredConfig, "version">>,
  ): Promise<ConfigStore> {
    await mkdir(dataDir, { recursive: true });
    const store = new ConfigStore(join(dataDir, CONFIG_FILE), {
      version: CONFIG_VERSION,
      databases: initial?.databases ?? [],
      installations: initial?.installations ?? [],
      notifications: initial?.notifications ?? {},
    });
    await store.enqueue(() => store.persist(store.config));
    return store;
  }

  get databases(): DatabaseConfig[] {
    return structuredClone(this.config.databases);
  }

  getDatabase(id: string): DatabaseConfig | undefined {
    return this.databases.find((d) => d.id === id);
  }

  get installations(): Installation[] {
    return this.config.installations.map((i) => structuredClone(i));
  }

  getInstallation(id: string): Installation | undefined {
    const i = this.config.installations.find((x) => x.id === id);
    return i ? structuredClone(i) : undefined;
  }

  createInstallation(input: unknown): Promise<Installation> {
    return this.enqueue(async () => {
      const installation = buildInstallation(input, undefined, this.config.installations, randomUUID());
      await this.commit({ ...this.config, installations: [...this.config.installations, installation] });
      this.emit("installationAdded", structuredClone(installation));
      return structuredClone(installation);
    });
  }

  /** Stores only the location of the plant. Returns undefined for an unknown id. */
  async setLocation(
    id: string,
    { latitude, longitude }: { latitude?: unknown; longitude?: unknown },
  ): Promise<Installation | undefined> {
    const update = (previous: Installation) => ({
      plant: { ...previous.plant, latitude, longitude },
    });
    return (await this.changeInstallation(id, update))?.installation;
  }

  /** Returns undefined for an unknown id. */
  updateInstallation(
    id: string,
    input: unknown,
  ): Promise<{ installation: Installation; previous: Installation } | undefined> {
    return this.changeInstallation(id, () => input);
  }

  /** `input` sees the stored installation as it is when its turn in the queue comes. */
  private changeInstallation(
    id: string,
    input: (previous: Installation) => unknown,
  ): Promise<{ installation: Installation; previous: Installation } | undefined> {
    return this.enqueue(async () => {
      const previous = this.config.installations.find((x) => x.id === id);
      if (!previous) return undefined;
      const others = this.config.installations.filter((x) => x.id !== id);
      const installation = buildInstallation(input(previous), previous, others, id);
      await this.commit({
        ...this.config,
        installations: this.config.installations.map((x) => (x.id === id ? installation : x)),
      });
      this.emit("installationUpdated", structuredClone(installation), structuredClone(previous));
      return { installation: structuredClone(installation), previous: structuredClone(previous) };
    });
  }

  /** Returns false for an unknown id. */
  deleteInstallation(id: string): Promise<boolean> {
    return this.enqueue(async () => {
      const removed = this.config.installations.find((x) => x.id === id);
      if (!removed) return false;
      await this.commit({
        ...this.config,
        installations: this.config.installations.filter((x) => x.id !== id),
      });
      this.emit("installationRemoved", structuredClone(removed));
      return true;
    });
  }

  createDatabase(input: unknown): Promise<DatabaseConfig> {
    return this.enqueue(async () => {
      const database = buildDatabase(input, undefined, this.config.databases, randomUUID());
      await this.commit({ ...this.config, databases: [...this.config.databases, database] });
      return structuredClone(database);
    });
  }

  /** Returns undefined for an unknown id. */
  updateDatabase(id: string, input: unknown): Promise<DatabaseConfig | undefined> {
    return this.enqueue(async () => {
      const previous = this.config.databases.find((d) => d.id === id);
      if (!previous) return undefined;
      const others = this.config.databases.filter((d) => d.id !== id);
      const database = buildDatabase(input, previous, others, id);
      await this.commit({
        ...this.config,
        databases: this.config.databases.map((d) => (d.id === id ? database : d)),
      });
      return structuredClone(database);
    });
  }

  /** Returns false for an unknown id. */
  deleteDatabase(id: string): Promise<boolean> {
    return this.enqueue(async () => {
      const databases = this.config.databases.filter((d) => d.id !== id);
      if (databases.length === this.config.databases.length) return false;
      await this.commit({ ...this.config, databases });
      return true;
    });
  }

  get notifications(): Notifications {
    return structuredClone(this.config.notifications);
  }

  updateNotifications(input: unknown): Promise<Notifications> {
    return this.enqueue(async () => {
      const notifications = parseNotifications(input, this.config.notifications);
      await this.commit({ ...this.config, notifications });
      return structuredClone(notifications);
    });
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async commit(next: StoredConfig): Promise<void> {
    await this.persist(next);
    this.config = next;
  }

  private persist(config: StoredConfig): Promise<void> {
    return writeAtomically(this.path, JSON.stringify(config, null, 2) + "\n");
  }
}

/** Writes a file readable only by this user; on failure the previous file stays as it was. */
export async function writeAtomically(path: string, text: string): Promise<void> {
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  try {
    const handle = await open(tmp, "w", 0o600);
    try {
      await handle.writeFile(text, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(tmp, path);
  } catch (err) {
    await unlink(tmp).catch(() => undefined);
    throw err;
  }
}
