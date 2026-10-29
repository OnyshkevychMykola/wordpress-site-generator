import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parse } from "dotenv";

export const MANAGED_KEYS = [
  "CLOUDFLARE_API_TOKEN",
  "CPANEL_HOST",
  "CPANEL_PORT",
  "CPANEL_USERNAME",
  "CPANEL_API_TOKEN",
  "SSH_HOST",
  "SSH_PORT",
  "SSH_USERNAME",
  "SSH_PRIVATE_KEY_PATH",
] as const;

export type ManagedKey = (typeof MANAGED_KEYS)[number];
export type ConnectionSettings = Record<ManagedKey, string>;

const managedKeys = new Set<string>(MANAGED_KEYS);

export function maskSecret(value: string): string {
  if (value.length >= 8) return `********${value.slice(-4)}`;
  return "********";
}

function quoteEnvValue(value: string): string {
  if (!value.includes("'")) return `'${value}'`;
  const escaped = value.replaceAll("\r", "\\r").replaceAll("\n", "\\n").replaceAll("\"", "\\\"");
  return `"${escaped}"`;
}

function managedKey(line: string): ManagedKey | undefined {
  const match = line.match(/^\s*(?:export\s+)?([A-Za-z0-9_]+)\s*=/);
  if (!match || !managedKeys.has(match[1])) return undefined;
  return match[1] as ManagedKey;
}

export function renderEnv(existing: string, values: ConnectionSettings): string {
  const assignments = MANAGED_KEYS.map((key) => `${key}=${quoteEnvValue(values[key] ?? "")}`);
  if (existing.trim() === "") return `${assignments.join("\n")}\n`;

  const seen = new Set<ManagedKey>();
  const output: string[] = [];
  for (const line of existing.split(/\r?\n/)) {
    const key = managedKey(line);
    if (!key) {
      output.push(line);
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(`${key}=${quoteEnvValue(values[key] ?? "")}`);
  }
  for (const key of MANAGED_KEYS) {
    if (!seen.has(key)) output.push(`${key}=${quoteEnvValue(values[key] ?? "")}`);
  }

  const text = output.join("\n");
  return text.endsWith("\n") ? text : `${text}\n`;
}

export function assignEnvKeys(existing: string, updates: Record<string, string>): string {
  const keys = Object.keys(updates);
  const selected = new Set(keys);
  const seen = new Set<string>();
  const output: string[] = [];
  const lines = existing.trim() === "" ? [] : existing.split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z0-9_]+)\s*=/);
    const key = match?.[1];
    if (!key || !selected.has(key)) {
      output.push(line);
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(`${key}=${quoteEnvValue(updates[key] ?? "")}`);
  }
  for (const key of keys) {
    if (!seen.has(key)) output.push(`${key}=${quoteEnvValue(updates[key] ?? "")}`);
  }
  if (output.length === 0) return "";
  const text = output.join("\n");
  return text.endsWith("\n") ? text : `${text}\n`;
}

export function removeEnvKeys(existing: string, keys: string[]): string {
  const selected = new Set(keys);
  const output: string[] = [];
  for (const line of existing.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z0-9_]+)\s*=/);
    if (match && selected.has(match[1])) continue;
    output.push(line);
  }
  const text = output.join("\n").replace(/\n+$/, "");
  return text === "" ? "" : `${text}\n`;
}

export function readSettings(envPath: string): ConnectionSettings {
  const settings = Object.fromEntries(MANAGED_KEYS.map((key) => [key, ""])) as ConnectionSettings;
  if (!existsSync(envPath)) return settings;

  const parsed = parse(readFileSync(envPath));
  for (const key of MANAGED_KEYS) {
    const value = parsed[key];
    if (typeof value === "string") settings[key] = value;
  }
  return settings;
}

export function writeSettings(envPath: string, values: ConnectionSettings): void {
  const existing = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
  writeFileSync(envPath, renderEnv(existing, values), { encoding: "utf8", mode: 0o600 });
}

export function writeEnvKeys(envPath: string, updates: Record<string, string>): void {
  const existing = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
  writeFileSync(envPath, assignEnvKeys(existing, updates), { encoding: "utf8", mode: 0o600 });
}

export function deleteEnvKeys(envPath: string, keys: string[]): void {
  const existing = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
  writeFileSync(envPath, removeEnvKeys(existing, keys), { encoding: "utf8", mode: 0o600 });
}
