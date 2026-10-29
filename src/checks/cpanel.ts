import type { CheckResult } from "../result.js";
import { isHost, isPort, isToken, isUsername } from "../validate.js";
import type { FetchLike } from "./cloudflare.js";

export type CpanelSettings = {
  host: string;
  port: string;
  username: string;
  token: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function numericStatus(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

function readStatus(body: Record<string, unknown>): number | undefined {
  const topLevel = numericStatus(body.status);
  if (topLevel !== undefined) return topLevel;
  if (!isRecord(body.result)) return undefined;
  return numericStatus(body.result.status);
}

function firstError(body: Record<string, unknown>): string | undefined {
  const sources = [body.errors, isRecord(body.result) ? body.result.errors : undefined];
  for (const source of sources) {
    if (typeof source === "string" && source.trim()) return source.trim();
    if (!Array.isArray(source)) continue;
    const message = source.find((item) => typeof item === "string" && item.trim());
    if (typeof message === "string") return message.trim();
  }
  return undefined;
}

function clip(text: string): string {
  const oneLine = text.replaceAll(/\s+/g, " ");
  return oneLine.length > 120 ? `${oneLine.slice(0, 120)}...` : oneLine;
}

export function parseCpanelResponse(status: number, body: unknown): CheckResult {
  if (status < 200 || status >= 300) {
    const detail = isRecord(body) ? firstError(body) : undefined;
    const reason = detail ? `cPanel HTTP error: ${status}: ${clip(detail)}` : `cPanel HTTP error: ${status}`;
    return { service: "cPanel", status: "fail", reason };
  }
  if (!isRecord(body)) {
    return { service: "cPanel", status: "fail", reason: "cPanel did not return JSON" };
  }

  if (readStatus(body) === 1) return { service: "cPanel", status: "ok" };
  const detail = firstError(body);
  const reason = detail ? `cPanel API error: ${clip(detail)}` : "cPanel API error";
  return { service: "cPanel", status: "fail", reason };
}

export async function checkCpanel(settings: CpanelSettings, fetchImpl: FetchLike = fetch): Promise<CheckResult> {
  if (!isHost(settings.host) || !isPort(settings.port) || !isUsername(settings.username) || !isToken(settings.token)) {
    return { service: "cPanel", status: "fail", reason: "cPanel settings are incomplete" };
  }

  const url = `https://${settings.host}:${settings.port}/execute/DomainInfo/list_domains`;
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: {
        Authorization: `cpanel ${settings.username.trim()}:${settings.token.trim()}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });
    const body = await response.json().catch(() => null);
    return parseCpanelResponse(response.status, body);
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return { service: "cPanel", status: "fail", reason: timedOut ? "Request timed out" : "Request failed" };
  }
}
