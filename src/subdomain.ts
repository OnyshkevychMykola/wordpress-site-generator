import type { FetchLike } from "./checks/cloudflare.js";
import { parseCpanelResponse } from "./checks/cpanel.js";

export type { FetchLike };

export class SubdomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SubdomainError";
  }
}

export type DomainList = {
  mainDomain: string;
  addonDomains: string[];
  subDomains: string[];
  parkedDomains: string[];
};

export type SubdomainPlan =
  | { action: "create"; label: string; rootDomain: string; directory: string }
  | { action: "unchanged" }
  | { action: "fail"; reason: string };

export type SubdomainResult =
  | { action: "created"; hostname: string; directory: string }
  | { action: "unchanged"; hostname: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function readDomainList(body: unknown): DomainList {
  const data = domainData(body);
  if (!data || typeof data.main_domain !== "string" || data.main_domain.trim() === "") {
    throw new SubdomainError("cPanel did not return the domain list");
  }
  return {
    mainDomain: data.main_domain,
    addonDomains: stringList(data.addon_domains),
    subDomains: stringList(data.sub_domains),
    parkedDomains: stringList(data.parked_domains),
  };
}

function domainData(body: unknown): Record<string, unknown> | undefined {
  if (!isRecord(body)) return undefined;
  if (isRecord(body.result) && isRecord(body.result.data)) return body.result.data;
  if (isRecord(body.data)) return body.data;
  if (typeof body.main_domain === "string") return body;
  return undefined;
}

export function directSubdomainLabel(hostname: string, mainDomain: string): { label: string; rootDomain: string } | { reason: string } {
  const name = hostname.toLowerCase();
  const main = mainDomain.toLowerCase();
  if (name === main) return { reason: "The main domain is already in use" };
  if (!name.endsWith(`.${main}`)) return { reason: "This hostname is not a direct subdomain of the main domain" };

  const label = name.slice(0, -(main.length + 1));
  if (label === "www") return { reason: "www is already part of the main site" };
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) {
    return { reason: "This hostname is not a direct subdomain of the main domain" };
  }
  return { label, rootDomain: main };
}

export function planSubdomain(hostname: string, domains: DomainList): SubdomainPlan {
  const name = hostname.toLowerCase();
  const named = directSubdomainLabel(hostname, domains.mainDomain);
  if ("reason" in named) return { action: "fail", reason: named.reason };
  const owns = (values: string[]) => values.some((value) => value.toLowerCase() === name);
  if (owns(domains.addonDomains)) return { action: "fail", reason: "An addon domain already uses this hostname" };
  if (owns(domains.parkedDomains)) return { action: "fail", reason: "A parked domain already uses this hostname" };
  if (owns(domains.subDomains)) return { action: "unchanged" };
  return { action: "create", label: named.label, rootDomain: named.rootDomain, directory: `public_html/${named.label}` };
}

export function planSubdomainRemoval(hostname: string, domains: DomainList): SubdomainPlan | { action: "remove"; hostname: string } {
  const name = hostname.toLowerCase();
  const named = directSubdomainLabel(hostname, domains.mainDomain);
  if ("reason" in named) return { action: "fail", reason: named.reason };
  const owns = (values: string[]) => values.some((value) => value.toLowerCase() === name);
  if (owns(domains.addonDomains)) return { action: "fail", reason: "An addon domain already uses this hostname" };
  if (owns(domains.parkedDomains)) return { action: "fail", reason: "A parked domain already uses this hostname" };
  if (!owns(domains.subDomains)) return { action: "unchanged" };
  return { action: "remove", hostname: name };
}

async function cpanel(url: string, username: string, token: string, fetchImpl: FetchLike): Promise<unknown> {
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
  if (result.status === "fail") throw new SubdomainError(result.reason ?? "cPanel request failed");
  return body;
}

export async function ensureSubdomain(input: {
  host: string;
  port: string;
  username: string;
  token: string;
  hostname: string;
  fetchImpl?: FetchLike;
}): Promise<SubdomainResult> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const username = input.username.trim();
  const token = input.token.trim();
  const origin = `https://${input.host}:${input.port}`;
  const listed = await cpanel(`${origin}/execute/DomainInfo/list_domains`, username, token, fetchImpl);
  const plan = planSubdomain(input.hostname, readDomainList(listed));
  if (plan.action === "fail") throw new SubdomainError(plan.reason);
  if (plan.action === "unchanged") return { action: "unchanged", hostname: input.hostname.toLowerCase() };

  const url = new URL(`${origin}/execute/SubDomain/addsubdomain`);
  url.searchParams.set("domain", plan.label);
  url.searchParams.set("rootdomain", plan.rootDomain);
  url.searchParams.set("dir", plan.directory);
  await cpanel(url.toString(), username, token, fetchImpl);
  return { action: "created", hostname: input.hostname.toLowerCase(), directory: plan.directory };
}

export async function deleteSubdomain(input: {
  host: string;
  port: string;
  username: string;
  token: string;
  hostname: string;
  fetchImpl?: FetchLike;
}): Promise<{ action: "removed" | "unchanged"; hostname: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const username = input.username.trim();
  const token = input.token.trim();
  const origin = `https://${input.host}:${input.port}`;
  const listed = await cpanel(`${origin}/execute/DomainInfo/list_domains`, username, token, fetchImpl);
  const plan = planSubdomainRemoval(input.hostname, readDomainList(listed));
  if (plan.action === "fail") throw new SubdomainError(plan.reason);
  if (plan.action === "unchanged" || plan.action === "create") {
    return { action: "unchanged", hostname: input.hostname.toLowerCase() };
  }
  const url = new URL(`${origin}/execute/SubDomain/delsubdomain`);
  url.searchParams.set("domain", plan.hostname);
  await cpanel(url.toString(), username, token, fetchImpl);
  return { action: "removed", hostname: plan.hostname };
}
