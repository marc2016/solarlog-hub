import { randomBytes, randomUUID, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { MAX_NAME_LENGTH, ValidationError } from "./config/schema.ts";
import { ConfigFileError, writeAtomically } from "./config/store.ts";
import { isObject, type FieldErrors } from "./config/validation.ts";

export const USERS_FILE = "users.json";
const USERS_VERSION = 1;
export const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 256;

/** `read` sees everything but the users, `write` may also change everything. */
export type Role = "read" | "write";
const isRole = (v: unknown): v is Role => v === "read" || v === "write";

export interface Account {
  id: string;
  name: string;
  role: Role;
}
interface User extends Account {
  passwordHash: string;
}

/** Always there, with ADMIN_PASSWORD as its password. */
export const ADMIN_NAME = "admin";
export const ADMIN: Account = { id: "admin", name: ADMIN_NAME, role: "write" };

const normalName = (name: string) => name.normalize("NFC").trim().toLowerCase();
export const sameName = (a: string, b: string) => normalName(a) === normalName(b);

const SCRYPT = { N: 2 ** 14, r: 8, p: 5 };
const KEY_LENGTH = 32;

function deriveKey(password: string, salt: Buffer, length: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize("NFC"), salt, length, options, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}

/** "scrypt$N$r$p$salt$key"; the parameters are kept so that they can change later. */
async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, KEY_LENGTH, SCRYPT);
  const { N, r, p } = SCRYPT;
  return ["scrypt", N, r, p, salt.toString("base64"), key.toString("base64")].join("$");
}

async function verifyPassword(password: string, hash: string): Promise<boolean> {
  const [, N, r, p, salt, key] = hash.split("$") as [string, string, string, string, string, string];
  const expected = Buffer.from(key, "base64");
  const options = { N: Number(N), r: Number(r), p: Number(p) };
  const actual = await deriveKey(password, Buffer.from(salt, "base64"), expected.length, options);
  return timingSafeEqual(actual, expected);
}

const HASH = /^scrypt\$\d+\$\d+\$\d+\$[A-Za-z0-9+/]+=*\$[A-Za-z0-9+/]{16,}=*$/;

function parseUsers(raw: unknown): User[] {
  if (!isObject(raw) || raw.version !== USERS_VERSION || !Array.isArray(raw.users))
    throw new Error(`expected version ${USERS_VERSION} with a list of users`);
  return raw.users.map((u: unknown, i) => {
    if (
      !isObject(u) ||
      typeof u.id !== "string" ||
      typeof u.name !== "string" ||
      !isRole(u.role) ||
      typeof u.passwordHash !== "string" ||
      !HASH.test(u.passwordHash)
    )
      throw new Error(`user ${i + 1} is incomplete`);
    return { id: u.id, name: u.name, role: u.role, passwordHash: u.passwordHash };
  });
}

const publicUser = ({ id, name, role }: User): Account => ({ id, name, role });

/** The users besides `admin`, in `<dataDir>/users.json`. The file appears with the first user. */
export class UserStore {
  private queue: Promise<unknown> = Promise.resolve();
  /** Checked for unknown names, so that they take as long as known ones. */
  private readonly decoy = hashPassword(randomBytes(16).toString("hex"));

  private constructor(
    private readonly dataDir: string,
    private users: User[],
  ) {}

  static async open(dataDir: string): Promise<UserStore> {
    const path = join(dataDir, USERS_FILE);
    try {
      return new UserStore(dataDir, parseUsers(JSON.parse(await readFile(path, "utf8"))));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return new UserStore(dataDir, []);
      throw new ConfigFileError(`Cannot read ${path}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  get list(): Account[] {
    return this.users.map(publicUser);
  }

  get(id: string): Account | undefined {
    const user = this.users.find((u) => u.id === id);
    return user && publicUser(user);
  }

  async authenticate(name: string, password: string): Promise<Account | undefined> {
    const user = this.users.find((u) => sameName(u.name, name));
    const right = await verifyPassword(password, user?.passwordHash ?? (await this.decoy));
    return user && right ? this.get(user.id) : undefined;
  }

  create(input: unknown): Promise<Account> {
    return this.enqueue(async () => {
      const user = await this.build(input, undefined);
      await this.commit([...this.users, user]);
      return publicUser(user);
    });
  }

  /** A left-out password stays. Returns undefined for an unknown id. */
  update(id: string, input: unknown): Promise<Account | undefined> {
    return this.enqueue(async () => {
      const existing = this.users.find((u) => u.id === id);
      if (!existing) return undefined;
      const user = await this.build(input, existing);
      await this.commit(this.users.map((u) => (u.id === id ? user : u)));
      return publicUser(user);
    });
  }

  /** Returns false for an unknown id. */
  delete(id: string): Promise<boolean> {
    return this.enqueue(async () => {
      if (!this.users.some((u) => u.id === id)) return false;
      await this.commit(this.users.filter((u) => u.id !== id));
      return true;
    });
  }

  private async build(raw: unknown, existing: User | undefined): Promise<User> {
    const input = isObject(raw) ? raw : {};
    const errors: FieldErrors = {};

    const rawName = input.name === undefined ? existing?.name : input.name;
    const name = typeof rawName === "string" ? rawName.normalize("NFC").trim() : "";
    const taken = [ADMIN, ...this.users.filter((u) => u !== existing)];
    if (!name) errors.name = "Name ist erforderlich";
    else if (name.length > MAX_NAME_LENGTH)
      errors.name = `Name darf höchstens ${MAX_NAME_LENGTH} Zeichen haben`;
    else if (taken.some((u) => sameName(u.name, name))) errors.name = "Name wird bereits verwendet";

    const role = input.role === undefined ? existing?.role : input.role;
    if (!isRole(role)) errors.role = "Muss „read“ oder „write“ sein";

    const { password } = input;
    if (password !== undefined || !existing) {
      if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH)
        errors.password = `Passwort braucht mindestens ${MIN_PASSWORD_LENGTH} Zeichen`;
      else if (password.length > MAX_PASSWORD_LENGTH)
        errors.password = `Passwort darf höchstens ${MAX_PASSWORD_LENGTH} Zeichen haben`;
    }
    if (Object.keys(errors).length > 0) throw new ValidationError(errors);

    return {
      id: existing?.id ?? randomUUID(),
      name,
      role: role as Role,
      passwordHash: password === undefined ? existing!.passwordHash : await hashPassword(password as string),
    };
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async commit(users: User[]): Promise<void> {
    await mkdir(this.dataDir, { recursive: true });
    const text = JSON.stringify({ version: USERS_VERSION, users }, null, 2) + "\n";
    await writeAtomically(join(this.dataDir, USERS_FILE), text);
    this.users = users;
  }
}
