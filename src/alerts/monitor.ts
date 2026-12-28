import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DateTime } from "luxon";
import { compare } from "../comparison.ts";
import { alertSettings } from "../config/alerts.ts";
import type { DatabaseConfig, Installation } from "../config/schema.ts";
import { writeAtomically, type ConfigStore } from "../config/store.ts";
import { isObject } from "../config/validation.ts";
import type { ImportStatus } from "../import/scheduler.ts";
import { liveDatabase, type LiveData } from "../live.ts";
import type { Logger } from "../log.ts";
import { siteOf, type ReferenceData } from "../reference.ts";
import {
  CHANNELS,
  createSend,
  RejectedRecipients,
  type Channel,
  type Message,
  type Send,
} from "./channels.ts";
import {
  inverterId,
  judgeData,
  judgeInverters,
  judgePeers,
  judgeYield,
  LOOK_BACK_DAYS,
  type Verdict,
} from "./rules.ts";
import { judgeStrings, stringId } from "./strings.ts";

export const STATE_FILE = "alerts.json";
const STATE_VERSION = 1;

const CHECK_INTERVAL_MS = 3_600_000;
/** Leaves the first imports time to finish. */
const FIRST_CHECK_MS = 2 * 60_000;
const INVERTER_DAYS = 31;
/** Days before the judged ones that show how strong a string usually is. */
const STRING_REFERENCE_DAYS = 30;
/** An end that nobody could be told about for so long is no longer news. */
const KEEP_RESOLVED_DAYS = 7;
/** Long enough for the monthly report about the previous month. */
const KEEP_HISTORY_DAYS = 100;

export type AlertKind = "yield" | "peers" | "inverter" | "string" | "data";

interface Entry {
  installationId: string;
  kind: AlertKind;
  /** Only for `inverter` and `string`: which one, see inverterId and stringId. */
  inverter?: string;
  text: string;
  since: string;
  resolvedAt?: string;
  /** Channels that delivered the start, but not yet the end. */
  sent: Channel[];
}
/** A warning that has ended. */
interface Ended {
  installationId: string;
  kind: AlertKind;
  inverter?: string;
  text: string;
  since: string;
  endedAt: string;
}
interface Watch {
  /** Last successful import, or the first check when there was none. */
  since: string;
  succeeded: boolean;
}
interface State {
  version: typeof STATE_VERSION;
  alerts: Entry[];
  watched: Record<string, Watch>;
  history: Ended[];
  /** Ended warnings are complete from this time on. */
  historySince: string;
}

export interface Alert {
  installationId: string;
  installation: string;
  kind: AlertKind;
  text: string;
  since: string;
}

/** A warning that is or was active, see `AlertMonitor.faults`. */
export interface Fault {
  kind: AlertKind;
  /** Only for `inverter` and `string`: which one. */
  inverter?: string;
  text: string;
  since: string;
  /** null while it is active. */
  endedAt: string | null;
}

const RESOLVED: Record<AlertKind, string> = {
  yield: "Der Ertrag ist wieder im erwarteten Bereich.",
  peers: "Der Ertrag ist wieder ähnlich wie bei den anderen Anlagen.",
  inverter: "Der Wechselrichter liefert wieder.",
  string: "Der String liefert wieder so viel wie erwartet.",
  data: "Es kommen wieder neue Daten an.",
};

export interface MonitorOptions {
  store: ConfigStore;
  live: LiveData;
  reference: ReferenceData;
  status: (installationId: string) => ImportStatus | undefined;
  zone: string;
  logger: Logger;
  send?: Send;
  now?: () => DateTime;
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));
const entryKey = (e: Pick<Entry, "installationId" | "kind" | "inverter">) =>
  JSON.stringify([e.installationId, e.kind, e.inverter ?? null]);

/** Checks the plants once an hour and reports what is new (specs/alerts). */
export class AlertMonitor {
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;
  private readonly errors = new Map<Channel, string>();
  private readonly send: Send;
  private readonly now: () => DateTime;

  private constructor(
    private readonly path: string,
    private state: State,
    private readonly o: MonitorOptions,
  ) {
    this.send = o.send ?? createSend();
    this.now = o.now ?? (() => DateTime.now());
  }

  /** A state file that cannot be read is only logged: warnings must never keep the hub from starting. */
  static async open(dataDir: string, options: MonitorOptions): Promise<AlertMonitor> {
    const path = join(dataDir, STATE_FILE);
    const now = (options.now?.() ?? DateTime.now()).toUTC().toISO()!;
    let state: State = {
      version: STATE_VERSION,
      alerts: [],
      watched: {},
      history: [],
      historySince: now,
    };
    try {
      state = parseState(JSON.parse(await readFile(path, "utf8")), now);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT")
        options.logger.warn(`Cannot read ${path}, starting without known warnings: ${errorMessage(err)}`);
    }
    return new AlertMonitor(path, state, options);
  }

  start(): void {
    this.schedule(FIRST_CHECK_MS);
  }

  /** Waits up to `timeoutMs` for a running check. */
  async stop(timeoutMs = 30_000): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    if (!this.running) return;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([this.running, new Promise((r) => (timer = setTimeout(r, timeoutMs)))]);
    clearTimeout(timer);
  }

  get active(): Alert[] {
    const names = new Map(this.o.store.installations.map((i) => [i.id, i.name]));
    return this.state.alerts
      .filter((e) => !e.resolvedAt && names.has(e.installationId))
      .map(({ installationId, kind, text, since }) => ({
        installationId,
        installation: names.get(installationId)!,
        kind,
        text,
        since,
      }));
  }

  /** Since when ended warnings are recorded. */
  get faultsSince(): DateTime {
    return DateTime.fromISO(this.state.historySince);
  }

  /** The warnings of an installation that were active between `start` and `stop`, oldest first. */
  faults(installationId: string, start: DateTime, stop: DateTime): Fault[] {
    const active = this.state.alerts.filter((e) => !e.resolvedAt).map((e) => ({ ...e, endedAt: null }));
    return [...this.state.history, ...active]
      .filter(
        (f) =>
          f.installationId === installationId &&
          DateTime.fromISO(f.since) < stop &&
          (f.endedAt === null || DateTime.fromISO(f.endedAt) >= start),
      )
      .map(({ kind, inverter, text, since, endedAt }) => ({
        kind,
        ...(inverter !== undefined && { inverter }),
        text,
        since,
        endedAt,
      }))
      .sort((a, b) => (a.since < b.since ? -1 : 1));
  }

  /** Why the last delivery failed, per channel. */
  get deliveryErrors(): Partial<Record<Channel, string>> {
    return Object.fromEntries(this.errors);
  }

  /** One check of all installations, including delivery. Never rejects. */
  check(): Promise<void> {
    return (this.running ??= this.runCheck()
      .catch((err: unknown) => this.o.logger.error(`Warning check failed: ${errorMessage(err)}`))
      .finally(() => (this.running = undefined)));
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      void this.check().then(() => this.schedule(CHECK_INTERVAL_MS));
    }, delayMs);
    this.timer.unref();
  }

  private async runCheck(): Promise<void> {
    const installations = this.o.store.installations.filter((i) => alertSettings(i).enabled);
    this.forget(new Set(installations.map((i) => i.id)));
    for (const installation of installations) {
      if (this.stopped) return;
      await this.judge(installation);
    }
    await this.save();
    await this.deliver();
  }

  /** Drops what belongs to installations that were removed or no longer warn. */
  private forget(ids: Set<string>): void {
    for (const e of this.state.alerts) if (!ids.has(e.installationId)) this.remember(e);
    this.state.alerts = this.state.alerts.filter((e) => ids.has(e.installationId));
    const existing = new Set(this.o.store.installations.map((i) => i.id));
    const oldest = this.now().minus({ days: KEEP_HISTORY_DAYS });
    this.state.history = this.state.history.filter(
      (e) => existing.has(e.installationId) && DateTime.fromISO(e.endedAt) > oldest,
    );
    for (const id of Object.keys(this.state.watched)) if (!ids.has(id)) delete this.state.watched[id];
  }

  /** Keeps a warning that ends now. */
  private remember({ installationId, kind, inverter, text, since, resolvedAt }: Entry): void {
    if (resolvedAt) return; // ended before
    const endedAt = this.now().toUTC().toISO()!;
    this.state.history.push({
      installationId,
      kind,
      ...(inverter !== undefined && { inverter }),
      text,
      since,
      endedAt,
    });
  }

  private async judge(installation: Installation): Promise<void> {
    const log = this.o.logger.child({ installation: installation.name });
    const database = liveDatabase(this.o.store.databases);
    /** Failed queries leave a rule undecided. */
    const attempt = async <T>(load: Promise<T>): Promise<T | undefined> => {
      try {
        return await load;
      } catch (err) {
        log.warn(`Warning check is incomplete: ${errorMessage(err)}`);
        return undefined;
      }
    };

    const lastRecord = database && (await attempt(this.o.live.lastRecord(database, installation.name)));
    this.apply(installation, "data", this.judgeImports(installation, lastRecord));
    if (!database) return;
    await attempt(this.judgeYields(installation, database, lastRecord));
    await attempt(this.judgeInverters(installation, database));
    if (lastRecord) await attempt(this.judgeStrings(installation, database, lastRecord));
  }

  /** null = the rule does not apply. */
  private judgeImports(installation: Installation, lastRecord: DateTime | null | undefined): Verdict | null {
    const { id } = installation;
    if (!installation.enabled) {
      delete this.state.watched[id];
      return null;
    }
    const status = this.o.status(id);
    const now = this.now();
    const watch = (this.state.watched[id] ??= { since: now.toUTC().toISO()!, succeeded: false });
    // Older successes are from before the installation was switched off.
    const recent = now.minus({ hours: 24 }).toUTC().toISO()!;
    if (status?.lastSuccessAt && status.lastSuccessAt >= (watch.succeeded ? watch.since : recent)) {
      watch.since = status.lastSuccessAt;
      watch.succeeded = true;
    }
    return judgeData({
      now,
      zone: this.o.zone,
      intervalSeconds: installation.intervalSeconds,
      imported: Boolean(status?.lastRun),
      successSince: DateTime.fromISO(watch.since),
      everSucceeded: watch.succeeded,
      lastRecord,
    });
  }

  private async judgeYields(
    installation: Installation,
    database: DatabaseConfig,
    lastRecord: DateTime | null | undefined,
  ): Promise<void> {
    const { store, live, reference, zone } = this.o;
    const all = store.installations;
    const powered = all.filter((i) => i.plant?.peakPower !== undefined);
    const hasPower = installation.plant?.peakPower !== undefined;
    const hasSite = hasPower && siteOf(installation.plant) !== null;
    const hasPeers = hasPower && powered.length >= 3;
    if (!hasSite) this.apply(installation, "yield", null);
    if (!hasPeers) this.apply(installation, "peers", null);
    if ((!hasSite && !hasPeers) || !lastRecord) return;

    const comparison = await compare(installation, all, database, live, reference);
    if (!comparison) return;
    const lastDay = lastRecord.setZone(zone).toISODate()!;
    const { threshold } = alertSettings(installation);
    if (hasSite) this.apply(installation, "yield", judgeYield(comparison, lastDay, threshold));
    if (hasPeers) this.apply(installation, "peers", judgePeers(comparison, lastDay, threshold));
  }

  /** Active warnings of a kind that has one per inverter or string, by its id. */
  private activeOf(installation: Installation, kind: "inverter" | "string"): Map<string, Entry> {
    return new Map(
      this.state.alerts
        .filter((e) => e.installationId === installation.id && e.kind === kind && !e.resolvedAt)
        .map((e) => [e.inverter!, e]),
    );
  }

  private async judgeInverters(installation: Installation, database: DatabaseConfig): Promise<void> {
    const [power, yields] = await Promise.all([
      this.o.live.power(database, installation.name, undefined)!,
      this.o.live.yield(database, installation.name, INVERTER_DAYS),
    ]);
    const active = new Set(this.activeOf(installation, "inverter").keys());
    const verdicts = judgeInverters(power, yields, active);
    for (const [inverter, verdict] of verdicts) this.apply(installation, "inverter", verdict, inverter);
    // Inverters that are gone from the stored data, e.g. after a replacement.
    const listed = new Set(yields.series.map(inverterId));
    for (const inverter of active)
      if (!listed.has(inverter)) this.apply(installation, "inverter", null, inverter);
  }

  private async judgeStrings(
    installation: Installation,
    database: DatabaseConfig,
    lastRecord: DateTime,
  ): Promise<void> {
    const { live, zone } = this.o;
    const { threshold } = alertSettings(installation);
    const today = this.now().setZone(zone).startOf("day");
    const lastDay = lastRecord.setZone(zone).toISODate()!;
    const recent = await live.stringDays(database, installation.name, today, LOOK_BACK_DAYS);
    if (recent.length === 0) return;

    const active = this.activeOf(installation, "string");
    const ids = recent.map(stringId);
    // A lasting defect must not become the usual state: its reference stays where the warning started.
    const groups = new Map<number, string[]>();
    for (const id of ids) {
      const since = active.get(id)?.since;
      const start = since ? DateTime.fromISO(since, { zone }).startOf("day") : today;
      const end = DateTime.min(start, today).minus({ days: LOOK_BACK_DAYS }).toMillis();
      groups.set(end, [...(groups.get(end) ?? []), id]);
    }
    for (const [end, members] of groups) {
      const referenceEnd = DateTime.fromMillis(end, { zone });
      const reference = await live.stringDays(
        database,
        installation.name,
        referenceEnd,
        STRING_REFERENCE_DAYS,
      );
      const verdicts = judgeStrings(recent, reference, lastDay, threshold);
      for (const id of members) this.apply(installation, "string", verdicts.get(id)!, id);
    }
    // Strings that are gone from the stored data, e.g. after a replacement.
    for (const id of active.keys()) if (!ids.includes(id)) this.apply(installation, "string", null, id);
  }

  /** Updates the stored warning; null drops it without a message. */
  private apply(
    installation: Installation,
    kind: AlertKind,
    verdict: Verdict | null,
    inverter?: string,
  ): void {
    const id = { installationId: installation.id, kind, ...(inverter !== undefined && { inverter }) };
    const key = entryKey(id);
    const entry = this.state.alerts.find((e) => entryKey(e) === key);
    const now = this.now().toUTC().toISO()!;
    if (verdict === null) {
      if (entry) this.remember(entry);
      this.state.alerts = this.state.alerts.filter((e) => e !== entry);
    } else if (verdict.state === "problem") {
      const log = this.o.logger.child({ installation: installation.name });
      if (!entry) {
        this.state.alerts.push({ ...id, text: verdict.text, since: now, sent: [] });
        log.warn({ kind }, "Warning started");
        return;
      }
      entry.text = verdict.text;
      if (entry.resolvedAt) {
        // Back before everyone heard of the end: for those channels it never stopped.
        delete entry.resolvedAt;
        entry.since = now;
      }
    } else if (verdict.state === "ok" && entry && !entry.resolvedAt) {
      this.remember(entry);
      entry.resolvedAt = now;
      this.o.logger.child({ installation: installation.name }).info({ kind }, "Warning ended");
    }
  }

  private async deliver(): Promise<void> {
    const settings = this.o.store.notifications;
    const names = new Map(this.o.store.installations.map((i) => [i.id, i.name]));
    for (const channel of CHANNELS) {
      if (!settings[channel]?.enabled) {
        this.errors.delete(channel);
        for (const e of this.state.alerts) if (e.resolvedAt) e.sent = e.sent.filter((c) => c !== channel);
        continue;
      }
      const started = this.state.alerts.filter((e) => !e.resolvedAt && !e.sent.includes(channel));
      const ended = this.state.alerts.filter((e) => e.resolvedAt && e.sent.includes(channel));
      if (started.length + ended.length === 0) continue;
      try {
        await this.send(channel, settings, compose(started, ended, names));
        this.errors.delete(channel);
      } catch (err) {
        this.errors.set(channel, errorMessage(err));
        this.o.logger.warn(`Sending warnings by ${channel} failed: ${errorMessage(err)}`);
        // Repeating it would send it again to those who already have it.
        if (!(err instanceof RejectedRecipients)) continue;
      }
      for (const e of started) e.sent.push(channel);
      for (const e of ended) e.sent = e.sent.filter((c) => c !== channel);
      await this.save();
    }
    const oldest = this.now().minus({ days: KEEP_RESOLVED_DAYS });
    this.state.alerts = this.state.alerts.filter(
      (e) => !e.resolvedAt || (e.sent.length > 0 && DateTime.fromISO(e.resolvedAt) > oldest),
    );
    await this.save();
  }

  private lastSaved = "";
  private async save(): Promise<void> {
    const text = JSON.stringify(this.state, null, 2) + "\n";
    if (text === this.lastSaved) return;
    try {
      await writeAtomically(this.path, text);
      this.lastSaved = text;
    } catch (err) {
      this.o.logger.error(`Cannot write ${this.path}: ${errorMessage(err)}`);
    }
  }
}

function compose(started: Entry[], ended: Entry[], names: Map<string, string>): Message {
  const name = (e: Entry) => names.get(e.installationId) ?? "Anlage";
  /** "WR 1" or "String 2, WR 1". */
  const part = (e: Entry) =>
    e.inverter ? ` (${(JSON.parse(e.inverter) as string[]).slice(1).reverse().join(", ")})` : "";
  const lines = [
    ...started.map((e) => `${name(e)}: ${e.text}`),
    ...ended.map((e) => `${name(e)}: Entwarnung. ${RESOLVED[e.kind]}${part(e)}`),
  ];
  const plants = [...new Set([...started, ...ended].map(name))];
  const what = started.length > 1 ? "Warnungen" : started.length === 1 ? "Warnung" : "Entwarnung";
  return {
    title: `Solarlog Hub: ${what} für ${plants.length > 3 ? `${plants.length} Anlagen` : plants.join(", ")}`,
    text: lines.join("\n\n"),
  };
}

/** Files from before the history lack it; it then starts `now`. */
function parseState(raw: unknown, now: string): State {
  const isWarning = (e: unknown): e is Record<string, unknown> =>
    isObject(e) &&
    ["installationId", "kind", "text", "since"].every((k) => typeof e[k] === "string") &&
    Object.hasOwn(RESOLVED, e.kind as string) &&
    ((e.kind !== "inverter" && e.kind !== "string") || typeof e.inverter === "string");
  if (!isObject(raw) || raw.version !== STATE_VERSION || !Array.isArray(raw.alerts) || !isObject(raw.watched))
    throw new Error("unexpected content");
  if (!raw.alerts.every((e) => isWarning(e) && Array.isArray(e.sent)))
    throw new Error("unexpected warning entry");
  const { history = [], historySince = now } = raw;
  if (
    !Array.isArray(history) ||
    !history.every((e) => isWarning(e) && typeof e.endedAt === "string") ||
    typeof historySince !== "string"
  )
    throw new Error("unexpected history");
  return { ...raw, history, historySince } as unknown as State;
}
