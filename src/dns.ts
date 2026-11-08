import type { FetchLike } from "./checks/cloudflare.js";

export type { FetchLike };

export class DnsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DnsError";
  }
}

export type DnsRecordRef = { id: string; content: string; proxied?: boolean };

export type DnsPlan =
  | { action: "create" }
  | { action: "unchanged" }
  | { action: "update"; id: string }
  | { action: "fail"; reason: string };

type UpsertResult = { action: "created" | "updated" | "unchanged"; hostname: string; ipv4: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function zoneCandidates(hostname: string): string[] {
  const labels = hostname.split(".");
  return labels.map((_, index) => labels.slice(index).join("."));
}

export type ExistingDnsPolicy = "update" | "skip";

export function planDnsRemoval(input: {
  aRecords: DnsRecordRef[];
  cnameCount: number;
  ipv4: string;
}): { action: "remove"; id: string } | { action: "unchanged" } | { action: "fail"; reason: string } {
  if (input.cnameCount > 0) return { action: "fail", reason: "A CNAME record already uses this hostname" };
  if (input.aRecords.length > 1) return { action: "fail", reason: "Several A records already use this hostname" };
  if (input.aRecords.length === 0) return { action: "unchanged" };
  if (input.aRecords[0].content !== input.ipv4) return { action: "fail", reason: "The A record points to a different address" };
  return { action: "remove", id: input.aRecords[0].id };
}

export function planDnsChange(input: {
  aRecords: DnsRecordRef[];
  cnameCount: number;
  ipv4: string;
  onExisting?: ExistingDnsPolicy;
  proxied?: boolean;
}): DnsPlan {
  if (input.cnameCount > 0) return { action: "fail", reason: "A CNAME record already uses this hostname" };
  if (input.aRecords.length > 1) return { action: "fail", reason: "Several A records already use this hostname" };
  if (input.aRecords.length === 0) return { action: "create" };
  if (input.aRecords[0].content === input.ipv4) {
    const current = input.aRecords[0].proxied;
    const proxyDiffers = input.proxied !== undefined && current !== undefined && current !== input.proxied;
    if (proxyDiffers && input.onExisting !== "skip") return { action: "update", id: input.aRecords[0].id };
    return { action: "unchanged" };
  }
  if (input.onExisting === "skip") return { action: "fail", reason: "An A record already uses this hostname" };
  return { action: "update", id: input.aRecords[0].id };
}

function clip(text: string, token: string): string {
  const redacted = token ? text.split(token).join("[redacted]") : text;
  const oneLine = redacted.replaceAll(/\s+/g, " ").trim();
  return oneLine.length > 180 ? `${oneLine.slice(0, 180)}...` : oneLine;
}

function apiMessage(body: unknown): string | undefined {
  if (!isRecord(body) || !Array.isArray(body.errors)) return undefined;
  const error = body.errors.find((item) => isRecord(item) && typeof item.message === "string");
  if (!isRecord(error) || typeof error.message !== "string") return undefined;
  return error.message;
}

async function cloudflare(token: string, url: string, fetchImpl: FetchLike, init?: { method?: string; body?: string }): Promise<unknown> {
  const response = await fetchImpl(url, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
    },
    body: init?.body,
    signal: AbortSignal.timeout(15_000),
  });
  const body = await response.json().catch(() => null);
  const httpOk = response.status >= 200 && response.status < 300;
  if (!httpOk || !isRecord(body) || body.success !== true) {
    const detail = apiMessage(body);
    const prefix = httpOk ? "Cloudflare request failed" : `Cloudflare HTTP error: ${response.status}`;
    throw new DnsError(clip(detail ? `${prefix}: ${detail}` : prefix, token));
  }
  return body;
}

function listed(body: unknown): unknown[] {
  if (!isRecord(body) || !Array.isArray(body.result)) throw new DnsError("Cloudflare returned an unexpected record list");
  if (isRecord(body.result_info) && typeof body.result_info.total_count === "number" && body.result_info.total_count > body.result.length) {
    throw new DnsError("Cloudflare returned a partial record list");
  }
  return body.result;
}

function recordRefs(items: unknown[]): DnsRecordRef[] {
  return items.map((item) => {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.content !== "string") {
      throw new DnsError("Cloudflare returned an unexpected record");
    }
    return { id: item.id, content: item.content, proxied: typeof item.proxied === "boolean" ? item.proxied : undefined };
  });
}

async function findZoneId(token: string, hostname: string, fetchImpl: FetchLike): Promise<string> {
  for (const name of zoneCandidates(hostname)) {
    const url = new URL("https://api.cloudflare.com/client/v4/zones");
    url.searchParams.set("name", name);
    const body = await cloudflare(token, url.toString(), fetchImpl);
    const zones = listed(body);
    const zone = zones.find((item) => isRecord(item) && typeof item.id === "string");
    if (isRecord(zone) && typeof zone.id === "string") return zone.id;
  }
  throw new DnsError("Cloudflare zone was not found");
}

function recordsUrl(zoneId: string, type: string, hostname: string): string {
  const url = new URL(`https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records`);
  url.searchParams.set("type", type);
  url.searchParams.set("name", hostname);
  return url.toString();
}

export async function upsertARecord(input: {
  token: string;
  hostname: string;
  ipv4: string;
  onExisting?: ExistingDnsPolicy;
  proxied?: boolean;
  fetchImpl?: FetchLike;
}): Promise<UpsertResult> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const token = input.token.trim();
  const zoneId = await findZoneId(token, input.hostname, fetchImpl);
  const aBody = await cloudflare(token, recordsUrl(zoneId, "A", input.hostname), fetchImpl);
  const cnameBody = await cloudflare(token, recordsUrl(zoneId, "CNAME", input.hostname), fetchImpl);
  const plan = planDnsChange({
    aRecords: recordRefs(listed(aBody)),
    cnameCount: recordRefs(listed(cnameBody)).length,
    ipv4: input.ipv4,
    onExisting: input.onExisting,
    proxied: input.proxied,
  });

  if (plan.action === "fail") throw new DnsError(plan.reason);
  if (plan.action === "unchanged") return { action: "unchanged", hostname: input.hostname, ipv4: input.ipv4 };

  if (plan.action === "create") {
    await cloudflare(token, `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records`, fetchImpl, {
      method: "POST",
      body: JSON.stringify({
        type: "A",
        name: input.hostname,
        content: input.ipv4,
        ttl: 1,
        proxied: input.proxied ?? false,
      }),
    });
    return { action: "created", hostname: input.hostname, ipv4: input.ipv4 };
  }

  await cloudflare(token, `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records/${plan.id}`, fetchImpl, {
    method: "PATCH",
    body: JSON.stringify({ content: input.ipv4, ...(input.proxied === undefined ? {} : { proxied: input.proxied }) }),
  });
  return { action: "updated", hostname: input.hostname, ipv4: input.ipv4 };
}

export async function deleteARecord(input: {
  token: string;
  hostname: string;
  ipv4: string;
  fetchImpl?: FetchLike;
}): Promise<{ action: "removed" | "unchanged"; hostname: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const token = input.token.trim();
  const zoneId = await findZoneId(token, input.hostname, fetchImpl);
  const aBody = await cloudflare(token, recordsUrl(zoneId, "A", input.hostname), fetchImpl);
  const cnameBody = await cloudflare(token, recordsUrl(zoneId, "CNAME", input.hostname), fetchImpl);
  const plan = planDnsRemoval({
    aRecords: recordRefs(listed(aBody)),
    cnameCount: recordRefs(listed(cnameBody)).length,
    ipv4: input.ipv4,
  });
  if (plan.action === "fail") throw new DnsError(plan.reason);
  if (plan.action === "unchanged") return { action: "unchanged", hostname: input.hostname };
  await cloudflare(token, `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records/${plan.id}`, fetchImpl, {
    method: "DELETE",
  });
  return { action: "removed", hostname: input.hostname };
}
