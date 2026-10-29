import type { FetchLike } from "./checks/cloudflare.js";
import { parseCpanelResponse } from "./checks/cpanel.js";
import { directSubdomainLabel } from "./subdomain.js";

export type { FetchLike };

export class DatabaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatabaseError";
  }
}

export type DatabasePlan =
  | { action: "fail"; reason: string }
  | { action: "ready"; short: string; full: string; createDatabase: boolean; createUser: boolean };

export type DatabaseResult = {
  action: "created" | "unchanged";
  database: string;
  user: string;
  password?: string;
};

const lowers = "abcdefghijkmnopqrstuvwxyz";
const uppers = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const digits = "23456789";
const symbols = "!-._";
const passwordAlphabet = `${lowers}${uppers}${digits}${symbols}`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function databaseEnvKey(hostname: string, field: "NAME" | "USER" | "PASSWORD"): string {
  const slug = hostname.toLowerCase().replaceAll(/[^a-z0-9]+/g, "_").replaceAll(/^_|_$/g, "");
  return `DB_${slug.toUpperCase()}_${field}`;
}

export function generateDatabasePassword(random: () => number = Math.random): string {
  const required = [pick(lowers, random), pick(uppers, random), pick(digits, random), pick(symbols, random)];
  const chars = required;
  while (chars.length < 24) chars.push(pick(passwordAlphabet, random));
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [chars[index], chars[swap]] = [chars[swap], chars[index]];
  }
  return chars.join("");
}

function pick(alphabet: string, random: () => number): string {
  const index = Math.min(alphabet.length - 1, Math.floor(random() * alphabet.length));
  return alphabet[index] ?? alphabet[0];
}

export function planDatabase(input: {
  label: string;
  prefix: string | null;
  maxDatabaseLength: number;
  maxUsernameLength: number;
  databases: string[];
  users: string[];
}): DatabasePlan {
  const short = input.label;
  const full = `${input.prefix ?? ""}${short}`;
  if (full.length > input.maxDatabaseLength) return { action: "fail", reason: "Database name is longer than the cPanel limit" };
  if (full.length > input.maxUsernameLength) return { action: "fail", reason: "Database username is longer than the cPanel limit" };
  return {
    action: "ready",
    short,
    full,
    createDatabase: !listed(input.databases, full, short),
    createUser: !listed(input.users, full, short),
  };
}

function listed(names: string[], full: string, short: string): boolean {
  return names.some((name) => {
    const value = name.toLowerCase();
    return value === full.toLowerCase() || value === short.toLowerCase();
  });
}

function payload(body: unknown): unknown {
  if (!isRecord(body)) return undefined;
  if (isRecord(body.result) && "data" in body.result) return body.result.data;
  if ("data" in body) return body.data;
  return undefined;
}

export function readMysqlNames(body: unknown): string[] {
  const data = payload(body);
  if (!Array.isArray(data)) throw new DatabaseError("cPanel did not return the MySQL list");
  return data.map((item) => {
    if (typeof item === "string") return item;
    if (isRecord(item)) {
      const name = item.database ?? item.db ?? item.user ?? item.username ?? item.name;
      if (typeof name === "string") return name;
    }
    throw new DatabaseError("cPanel did not return the MySQL list");
  });
}

export function readMysqlRestrictions(body: unknown): { prefix: string | null; maxDatabaseLength: number; maxUsernameLength: number } {
  const data = payload(body);
  if (!isRecord(data) || typeof data.max_database_name_length !== "number" || typeof data.max_username_length !== "number") {
    throw new DatabaseError("cPanel did not return database name limits");
  }
  const prefix = typeof data.prefix === "string" && data.prefix !== "" ? data.prefix : null;
  return {
    prefix,
    maxDatabaseLength: data.max_database_name_length,
    maxUsernameLength: data.max_username_length,
  };
}

function redact(message: string, secrets: string[]): string {
  return secrets.reduce((text, secret) => secret ? text.split(secret).join("[redacted]") : text, message);
}

async function cpanel(url: string, username: string, token: string, fetchImpl: FetchLike, secrets: string[]): Promise<unknown> {
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: {
        Authorization: `cpanel ${username}:${token}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });
    const body = await response.json().catch(() => null);
    const result = parseCpanelResponse(response.status, body);
    if (result.status === "fail") throw new DatabaseError(redact(result.reason ?? "cPanel request failed", secrets));
    return body;
  } catch (error) {
    if (error instanceof DatabaseError) throw error;
    const message = error instanceof Error ? error.message : "cPanel request failed";
    throw new DatabaseError(redact(message, secrets));
  }
}

export async function ensureDatabase(input: {
  host: string;
  port: string;
  username: string;
  token: string;
  hostname: string;
  passwordGenerator?: () => string;
  fetchImpl?: FetchLike;
}): Promise<DatabaseResult> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const username = input.username.trim();
  const token = input.token.trim();
  const origin = `https://${input.host}:${input.port}`;
  const domains = await cpanel(`${origin}/execute/DomainInfo/list_domains`, username, token, fetchImpl, [token]);
  const mainDomain = mainDomainFrom(domains);
  const named = directSubdomainLabel(input.hostname, mainDomain);
  if ("reason" in named) throw new DatabaseError(named.reason);

  const restrictions = readMysqlRestrictions(await cpanel(`${origin}/execute/Mysql/get_restrictions`, username, token, fetchImpl, [token]));
  const databases = readMysqlNames(await cpanel(`${origin}/execute/Mysql/list_databases`, username, token, fetchImpl, [token]));
  const users = readMysqlNames(await cpanel(`${origin}/execute/Mysql/list_users`, username, token, fetchImpl, [token]));
  const plan = planDatabase({
    label: named.label,
    prefix: restrictions.prefix,
    maxDatabaseLength: restrictions.maxDatabaseLength,
    maxUsernameLength: restrictions.maxUsernameLength,
    databases,
    users,
  });
  if (plan.action === "fail") throw new DatabaseError(plan.reason);

  const password = plan.createUser ? (input.passwordGenerator ?? generateDatabasePassword)() : undefined;
  const secrets = [token, password ?? ""];
  if (plan.createDatabase) {
    const url = new URL(`${origin}/execute/Mysql/create_database`);
    url.searchParams.set("name", plan.full);
    await cpanel(url.toString(), username, token, fetchImpl, secrets);
  }
  if (plan.createUser && password) {
    const url = new URL(`${origin}/execute/Mysql/create_user`);
    url.searchParams.set("name", plan.full);
    url.searchParams.set("password", password);
    await cpanel(url.toString(), username, token, fetchImpl, secrets);
  }
  if (plan.createDatabase || plan.createUser) {
    const url = new URL(`${origin}/execute/Mysql/set_privileges_on_database`);
    url.searchParams.set("user", plan.full);
    url.searchParams.set("database", plan.full);
    url.searchParams.set("privileges", "ALL PRIVILEGES");
    await cpanel(url.toString(), username, token, fetchImpl, secrets);
  }

  return {
    action: plan.createDatabase || plan.createUser ? "created" : "unchanged",
    database: plan.full,
    user: plan.full,
    ...(password ? { password } : {}),
  };
}

function mainDomainFrom(body: unknown): string {
  const data = payload(body);
  if (!isRecord(data) || typeof data.main_domain !== "string" || data.main_domain.trim() === "") {
    throw new DatabaseError("cPanel did not return the domain list");
  }
  return data.main_domain;
}

export async function removeDatabase(input: {
  host: string;
  port: string;
  username: string;
  token: string;
  hostname: string;
  fetchImpl?: FetchLike;
}): Promise<{ action: "removed" | "unchanged"; database: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const username = input.username.trim();
  const token = input.token.trim();
  const origin = `https://${input.host}:${input.port}`;
  const domains = await cpanel(`${origin}/execute/DomainInfo/list_domains`, username, token, fetchImpl, [token]);
  const named = directSubdomainLabel(input.hostname, mainDomainFrom(domains));
  if ("reason" in named) throw new DatabaseError(named.reason);

  const restrictions = readMysqlRestrictions(await cpanel(`${origin}/execute/Mysql/get_restrictions`, username, token, fetchImpl, [token]));
  const databases = readMysqlNames(await cpanel(`${origin}/execute/Mysql/list_databases`, username, token, fetchImpl, [token]));
  const users = readMysqlNames(await cpanel(`${origin}/execute/Mysql/list_users`, username, token, fetchImpl, [token]));
  const plan = planDatabase({
    label: named.label,
    prefix: restrictions.prefix,
    maxDatabaseLength: restrictions.maxDatabaseLength,
    maxUsernameLength: restrictions.maxUsernameLength,
    databases,
    users,
  });
  if (plan.action === "fail") throw new DatabaseError(plan.reason);

  const secrets = [token];
  if (!plan.createUser) {
    const url = new URL(`${origin}/execute/Mysql/delete_user`);
    url.searchParams.set("name", plan.full);
    await cpanel(url.toString(), username, token, fetchImpl, secrets);
  }
  if (!plan.createDatabase) {
    const url = new URL(`${origin}/execute/Mysql/delete_database`);
    url.searchParams.set("name", plan.full);
    await cpanel(url.toString(), username, token, fetchImpl, secrets);
  }
  return {
    action: plan.createDatabase && plan.createUser ? "unchanged" : "removed",
    database: plan.full,
  };
}
