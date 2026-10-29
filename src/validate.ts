import { statSync } from "node:fs";

export function isToken(value: string): boolean {
  return value.trim().length > 0;
}

export function isIpv4(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  return parts.every((part) => /^[0-9]{1,3}$/.test(part) && String(Number(part)) === part && Number(part) <= 255);
}

export function isHost(value: string): boolean {
  if (value.includes("..")) return false;
  return /^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(value);
}

export function isPort(value: string): boolean {
  if (!/^[0-9]+$/.test(value)) return false;
  const port = Number(value);
  return port >= 1 && port <= 65535;
}

export function isUsername(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && !/[\r\n:]/.test(trimmed);
}

export function isPrivateKeyFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}
