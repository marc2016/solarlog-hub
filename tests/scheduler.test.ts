import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Installation } from "../src/config/schema.ts";
import { ConfigStore } from "../src/config/store.ts";
import type { RefillResult } from "../src/import/refill.ts";
import type { ImportResult } from "../src/import/runImport.ts";
import { Scheduler, type RunImport } from "../src/import/scheduler.ts";
import { createLogger } from "../src/log.ts";
import { importResult, refillResult } from "./appHelpers.ts";

const logger = createLogger(false, { write: () => true } as never);
const local = (name: string, extra: Partial<Installation> = {}) => ({
  name,
  source: { type: "local", directory: "/d" },
  ...extra,
});

interface Call {
  name: string;
  at: number;
  resolve: (r?: Partial<ImportResult>) => void;
  reject: (e: Error) => void;
}

/** runImport fake whose runs are finished by the test. */
function fakeImport() {
  const calls: Call[] = [];
  const run: RunImport = (installation) =>
    new Promise<ImportResult>((res, rej) => {
      calls.push({
        name: installation.name,
        at: Date.now(),
        resolve: (r) => res({ ...importResult(3, 1440), ...r }),
        reject: rej,
      });
    });
  return { calls, run };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

describe("Scheduler", () => {
  let store: ConfigStore;
  let fake: ReturnType<typeof fakeImport>;
  let scheduler: Scheduler;
  let refills: { resolve: (r: RefillResult) => void; reject: (e: Error) => void }[];

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(new Date("2024-06-01T12:00:00Z"));
    store = await ConfigStore.create(mkdtempSync(join(tmpdir(), "sl-sched-")));
    fake = fakeImport();
    refills = [];
    const runRefill = () => new Promise<RefillResult>((resolve, reject) => refills.push({ resolve, reject }));
    scheduler = new Scheduler(store, fake.run, runRefill, logger);
  });
  afterEach(async () => {
    vi.useRealTimers();
    await scheduler.stop(0);
  });

  test("imports right after start, then one interval after the previous run finished", async () => {
    const a = await store.createInstallation(local("Dach"));
    scheduler.start();
    expect(fake.calls.map((c) => c.name)).toEqual(["Dach"]);
    expect(scheduler.status(a.id)).toMatchObject({ running: true, lastRun: null });

    await vi.advanceTimersByTimeAsync(30_000);
    fake.calls[0]!.resolve();
    await settle();
    const st = scheduler.status(a.id)!;
    expect(st.lastRun).toMatchObject({
      result: "success",
      filesRead: 3,
      pointsWritten: 1440,
      lastRecordAt: "2021-03-01T13:00:00.000Z",
    });
    expect(st.lastSuccessAt).toBe("2024-06-01T12:00:30.000Z");
    expect(st.nextRunAt).toBe("2024-06-01T12:10:30.000Z");

    await vi.advanceTimersByTimeAsync(600_000 - 1);
    expect(fake.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.calls).toHaveLength(2);
  });

  test("no overlap while an import is slow", async () => {
    const a = await store.createInstallation(local("Dach"));
    scheduler.start();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(fake.calls).toHaveLength(1);
    expect(scheduler.trigger(a.id)).toBe("busy");
    expect(fake.calls).toHaveLength(1);
  });

  test("one slow installation does not delay another", async () => {
    await store.createInstallation(local("Scheune"));
    await store.createInstallation(local("Dach"));
    scheduler.start();
    const dach = () => fake.calls.filter((c) => c.name === "Dach");
    dach()[0]!.resolve();
    await settle();
    await vi.advanceTimersByTimeAsync(600_000);
    dach()[1]!.resolve();
    await settle();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(dach()).toHaveLength(3);
    expect(fake.calls.filter((c) => c.name === "Scheune")).toHaveLength(1);
  });

  test("failed import is recorded and retried after the interval", async () => {
    const a = await store.createInstallation(local("Dach"));
    scheduler.start();
    fake.calls[0]!.resolve();
    await settle();
    const firstSuccess = scheduler.status(a.id)!.lastSuccessAt;
    await vi.advanceTimersByTimeAsync(600_000);
    fake.calls[1]!.reject(new Error("connect ECONNREFUSED 10.0.0.5:21"));
    await settle();
    expect(scheduler.status(a.id)).toMatchObject({
      lastRun: { result: "error", error: "connect ECONNREFUSED 10.0.0.5:21" },
      lastSuccessAt: firstSuccess,
    });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(fake.calls).toHaveLength(3);
  });

  test("one failing database makes the run an error but keeps the results", async () => {
    const a = await store.createInstallation(local("Dach"));
    scheduler.start();
    const ok = { id: "1", name: "Influx", pointsWritten: 10, lastRecordAt: null, error: null };
    const bad = { id: "2", name: "Zweite", pointsWritten: 0, lastRecordAt: null, error: "disk full" };
    fake.calls[0]!.resolve({ databases: [ok, bad] });
    await settle();
    expect(scheduler.status(a.id)).toMatchObject({
      lastRun: { result: "error", error: "Zweite: disk full", pointsWritten: 10, databases: [ok, bad] },
      lastSuccessAt: null,
    });
  });

  test("disabled installations are not polled; enabling runs at once", async () => {
    const a = await store.createInstallation(local("Dach", { enabled: false }));
    scheduler.start();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(fake.calls).toHaveLength(0);
    expect(scheduler.status(a.id)).toMatchObject({ enabled: false, nextRunAt: null });
    await store.updateInstallation(a.id, { enabled: true });
    expect(fake.calls).toHaveLength(1);
  });

  test("disabling while running lets the import finish but schedules nothing", async () => {
    const a = await store.createInstallation(local("Dach"));
    scheduler.start();
    await store.updateInstallation(a.id, { enabled: false });
    fake.calls[0]!.resolve();
    await settle();
    expect(scheduler.status(a.id)).toMatchObject({ lastRun: { result: "success" }, nextRunAt: null });
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(fake.calls).toHaveLength(1);
  });

  test("interval change reschedules from the last finished run", async () => {
    const a = await store.createInstallation(local("Dach"));
    scheduler.start();
    fake.calls[0]!.resolve();
    await settle(); // finished at 12:00:00, next 12:10
    await vi.advanceTimersByTimeAsync(60_000);
    await store.updateInstallation(a.id, { intervalSeconds: 300 });
    expect(scheduler.status(a.id)!.nextRunAt).toBe("2024-06-01T12:05:00.000Z");
    await vi.advanceTimersByTimeAsync(240_000);
    expect(fake.calls).toHaveLength(2);
  });

  test("interval change to a time already passed runs straight away", async () => {
    const a = await store.createInstallation(local("Dach"));
    scheduler.start();
    fake.calls[0]!.resolve();
    await settle();
    await vi.advanceTimersByTimeAsync(400_000);
    await store.updateInstallation(a.id, { intervalSeconds: 300 });
    await settle();
    expect(fake.calls).toHaveLength(2);
  });

  test("new installation is imported at once; deleted one is not polled again", async () => {
    scheduler.start();
    const b = await store.createInstallation(local("Scheune"));
    expect(fake.calls.map((c) => c.name)).toEqual(["Scheune"]);
    fake.calls[0]!.resolve();
    await settle();
    await store.deleteInstallation(b.id);
    expect(scheduler.status(b.id)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(fake.calls).toHaveLength(1);
  });

  test("manual trigger: started, busy, unknown; works for disabled; reschedules", async () => {
    const a = await store.createInstallation(local("Dach"));
    const d = await store.createInstallation(local("Aus", { enabled: false }));
    scheduler.start();
    fake.calls[0]!.resolve();
    await settle();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(scheduler.trigger(a.id)).toBe("started");
    expect(scheduler.trigger(a.id)).toBe("busy");
    expect(scheduler.trigger("nope")).toBe("unknown");
    fake.calls[1]!.resolve();
    await settle();
    expect(scheduler.status(a.id)!.nextRunAt).toBe("2024-06-01T12:12:00.000Z");

    expect(scheduler.trigger(d.id)).toBe("started");
    fake.calls[2]!.resolve();
    await settle();
    expect(scheduler.status(d.id)).toMatchObject({ lastRun: { result: "success" }, nextRunAt: null });
  });

  test("a refill never overlaps with an import and leaves the import's result and time alone", async () => {
    const a = await store.createInstallation(local("Dach"));
    scheduler.start();
    expect(scheduler.refill(a.id)).toBe("busy");
    expect(scheduler.refill("nope")).toBe("unknown");
    fake.calls[0]!.resolve();
    await settle();
    const before = scheduler.status(a.id)!;
    expect(before).toMatchObject({ refilling: false, lastRefill: null });

    expect(scheduler.refill(a.id)).toBe("started");
    expect(scheduler.trigger(a.id)).toBe("busy");
    expect(scheduler.status(a.id)).toMatchObject({ running: true, refilling: true });
    await vi.advanceTimersByTimeAsync(60_000);
    refills[0]!.reject(new Error("connect ECONNREFUSED"));
    await settle();
    expect(scheduler.status(a.id)).toEqual({
      ...before,
      lastRefill: {
        startedAt: "2024-06-01T12:00:00.000Z",
        finishedAt: "2024-06-01T12:01:00.000Z",
        error: "connect ECONNREFUSED",
        filesRead: 0,
        filesFailed: 0,
        databases: [],
      },
    });
  });

  test("an import that came due during a refill starts right after it", async () => {
    const a = await store.createInstallation(local("Dach"));
    scheduler.start();
    fake.calls[0]!.resolve();
    await settle();
    scheduler.refill(a.id);
    await vi.advanceTimersByTimeAsync(900_000);
    expect(fake.calls).toHaveLength(1);
    refills[0]!.resolve(refillResult());
    await settle();
    expect(fake.calls).toHaveLength(2);
    expect(scheduler.status(a.id)!.lastRefill).toMatchObject({ error: null, ...refillResult() });
  });

  test("a disabled installation can be refilled and is still not polled", async () => {
    const a = await store.createInstallation(local("Dach", { enabled: false }));
    scheduler.start();
    expect(scheduler.refill(a.id)).toBe("started");
    refills[0]!.resolve(refillResult());
    await settle();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(fake.calls).toHaveLength(0);
  });

  test("allStatus lists every installation", async () => {
    await store.createInstallation(local("Dach"));
    await store.createInstallation(local("Scheune"));
    scheduler.start();
    expect(
      scheduler
        .allStatus()
        .map((s) => s.name)
        .sort(),
    ).toEqual(["Dach", "Scheune"]);
  });

  test("stop waits for running imports, up to the timeout", async () => {
    await store.createInstallation(local("Dach"));
    scheduler.start();
    const stopped = scheduler.stop(30_000);
    await vi.advanceTimersByTimeAsync(5_000);
    fake.calls[0]!.resolve();
    expect(await stopped).toBe(true);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(fake.calls).toHaveLength(1);
  });

  test("stop gives up after the timeout", async () => {
    await store.createInstallation(local("Dach"));
    scheduler.start();
    const stopped = scheduler.stop(30_000);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await stopped).toBe(false);
  });
});
