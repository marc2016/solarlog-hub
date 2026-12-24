import { orAborted } from "./abort.ts";

/** Limits how many holders a key has at a time; the others wait in order of arrival. */
export class Slots {
  private readonly held = new Map<string, number>();
  private readonly waiting = new Map<string, (() => void)[]>();

  constructor(private readonly limit: number) {}

  /** Resolves with a function that gives the slot back. Rejects when `signal` is aborted while waiting. */
  async acquire(key: string, signal?: AbortSignal): Promise<() => void> {
    const held = this.held.get(key) ?? 0;
    if (held < this.limit) this.held.set(key, held + 1);
    else {
      let enter!: () => void;
      const turn = new Promise<void>((resolve) => (enter = resolve));
      const queue = this.waiting.get(key) ?? [];
      this.waiting.set(key, queue);
      queue.push(enter);
      try {
        await orAborted(turn, signal);
      } catch (err) {
        const i = queue.indexOf(enter);
        if (i >= 0) queue.splice(i, 1);
        else this.release(key); // the slot was handed over just before the abort
        throw err;
      }
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.release(key);
    };
  }

  private release(key: string): void {
    const next = this.waiting.get(key)?.shift();
    if (next) return next(); // hands the slot over
    this.waiting.delete(key);
    const held = this.held.get(key)! - 1;
    if (held > 0) this.held.set(key, held);
    else this.held.delete(key);
  }
}
