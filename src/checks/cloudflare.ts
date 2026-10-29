import type { CheckResult } from "../result.js";
import { isToken } from "../validate.js";

const verifyUrl = "https://api.cloudflare.com/client/v4/user/tokens/verify";

export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ status: number; json: () => Promise<unknown> }>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function parseCloudflareVerify(status: number, body: unknown): CheckResult {
  if (status !== 200 || !isRecord(body) || body.success !== true) {
    return { service: "Cloudflare", status: "fail", reason: "Token verification failed" };
  }
  const result = body.result;
  if (!isRecord(result) || result.status !== "active") {
    return { service: "Cloudflare", status: "fail", reason: "Token is not active" };
  }
  return { service: "Cloudflare", status: "ok" };
}

export async function checkCloudflare(token: string, fetchImpl: FetchLike = fetch): Promise<CheckResult> {
  if (!isToken(token)) {
    return { service: "Cloudflare", status: "fail", reason: "CLOUDFLARE_API_TOKEN is empty" };
  }

  try {
    const response = await fetchImpl(verifyUrl, {
      headers: { Authorization: `Bearer ${token.trim()}` },
      signal: AbortSignal.timeout(15_000),
    });
    const body = await response.json().catch(() => null);
    return parseCloudflareVerify(response.status, body);
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return { service: "Cloudflare", status: "fail", reason: timedOut ? "Request timed out" : "Request failed" };
  }
}
