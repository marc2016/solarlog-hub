import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { DateTime } from "luxon";
import { MAX_NAME_LENGTH, ValidationError } from "./config/schema.ts";
import { ConfigFileError, writeAtomically } from "./config/store.ts";
import { isObject, type FieldErrors } from "./config/validation.ts";

export const SHARES_FILE = "shares.json";
const SHARES_VERSION = 1;

/** Whoever knows the token may look at the installation, or at all own ones. */
export interface Share {
  id: string;
  /** null for all own installations. */
  installationId: string | null;
  token: string;
  /** Tells the owner who the link is for; may be empty. */
  name: string;
  createdAt: string;
  /** Last valid day (yyyy-MM-dd in TIMEZONE), or null for an unlimited link. */
  expiresOn: string | null;
}

const isDay = (v: unknown): v is string =>
  typeof v === "string" && DateTime.fromFormat(v, "yyyy-MM-dd").isValid;

export const isExpired = ({ expiresOn }: Share, today: string) => expiresOn !== null && expiresOn < today;

function parseShares(raw: unknown): Share[] {
  if (!isObject(raw) || raw.version !== SHARES_VERSION || !Array.isArray(raw.shares))
    throw new Error(`expected version ${SHARES_VERSION} with a list of shares`);
  return raw.shares.map((s: unknown, i) => {
    if (
      !isObject(s) ||
      typeof s.id !== "string" ||
      !(s.installationId === null || typeof s.installationId === "string") ||
      typeof s.token !== "string" ||
      s.token.length < 43 || // 256 bits in base64url
      typeof s.name !== "string" ||
      typeof s.createdAt !== "string" ||
      !(s.expiresOn === null || isDay(s.expiresOn))
    )
      throw new Error(`share ${i + 1} is incomplete`);
    const { id, installationId, token, name, createdAt, expiresOn } = s;
    return { id, installationId, token, name, createdAt, expiresOn };
  });
}

/** Public links in `<dataDir>/shares.json`. The file appears with the first one. */
export class ShareStore {
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(
    private readonly dataDir: string,
    private shares: Share[],
  ) {}

  static async open(dataDir: string): Promise<ShareStore> {
    const path = join(dataDir, SHARES_FILE);
    try {
      return new ShareStore(dataDir, parseShares(JSON.parse(await readFile(path, "utf8"))));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return new ShareStore(dataDir, []);
      throw new ConfigFileError(`Cannot read ${path}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  get list(): Share[] {
    return structuredClone(this.shares);
  }

  byToken(token: string): Share | undefined {
    return this.shares.find((s) => s.token === token);
  }

  /** `today` is the local day; a link that has already expired is refused. */
  create(
    installationId: string | null,
    input: { name?: unknown; expiresOn?: unknown },
    today: string,
  ): Promise<Share> {
    return this.enqueue(async () => {
      const errors: FieldErrors = {};
      const { name: rawName = "", expiresOn } = input;
      const name = typeof rawName === "string" ? rawName.normalize("NFC").trim() : null;
      if (name === null) errors.name = "Ungültiger Name";
      else if (name.length > MAX_NAME_LENGTH)
        errors.name = `Name darf höchstens ${MAX_NAME_LENGTH} Zeichen haben`;
      // Never unlimited by accident: that takes an explicit null.
      if (expiresOn !== null && !isDay(expiresOn)) errors.expiresOn = "Bitte ein Datum wählen";
      else if (expiresOn !== null && expiresOn < today)
        errors.expiresOn = "Das Datum liegt in der Vergangenheit";
      if (Object.keys(errors).length > 0) throw new ValidationError(errors);
      const share: Share = {
        id: randomUUID(),
        installationId,
        token: randomBytes(32).toString("base64url"),
        name: name!,
        createdAt: new Date().toISOString(),
        expiresOn: expiresOn as string | null,
      };
      await this.commit([...this.shares, share]);
      return share;
    });
  }

  /** Returns false for an unknown id. */
  delete(id: string): Promise<boolean> {
    return this.remove((s) => s.id === id);
  }

  deleteOf(installationId: string): Promise<boolean> {
    return this.remove((s) => s.installationId === installationId);
  }

  private remove(matches: (share: Share) => boolean): Promise<boolean> {
    return this.enqueue(async () => {
      if (!this.shares.some(matches)) return false;
      await this.commit(this.shares.filter((s) => !matches(s)));
      return true;
    });
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async commit(shares: Share[]): Promise<void> {
    await mkdir(this.dataDir, { recursive: true });
    const text = JSON.stringify({ version: SHARES_VERSION, shares }, null, 2) + "\n";
    await writeAtomically(join(this.dataDir, SHARES_FILE), text);
    this.shares = shares;
  }
}
