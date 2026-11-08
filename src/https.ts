import type { FetchLike } from "./checks/cloudflare.js";
import { parseCpanelResponse } from "./checks/cpanel.js";
import { runRemoteCommand, type SshInput, type SshRunner } from "./checks/ssh.js";
import { DocumentRootError, resolveDocumentRoot } from "./document-root.js";
import { shellQuote } from "./wordpress.js";

const POLL_INTERVAL_MS = 10_000;
const POLL_DEADLINE_MS = 180_000;

export class HttpsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HttpsError";
  }
}

export type HttpsResult = {
  action: "created" | "unchanged";
  url: string;
};

export type PageFetch = (url: string) => Promise<{ status: number }>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function payload(body: unknown): unknown {
  if (!isRecord(body)) return undefined;
  if (isRecord(body.result) && "data" in body.result) return body.result.data;
  if ("data" in body) return body.data;
  return undefined;
}

function redact(message: string, secrets: string[]): string {
  const hidden = secrets.reduce((text, secret) => secret ? text.split(secret).join("[redacted]") : text, message);
  const oneLine = hidden.replaceAll(/\s+/g, " ").trim();
  return oneLine.length > 180 ? `${oneLine.slice(0, 180)}...` : oneLine;
}

function certificateNames(item: Record<string, unknown>): string[] {
  const certificate = isRecord(item.certificate) ? item.certificate : undefined;
  const domains = certificate && Array.isArray(certificate.domains) ? certificate.domains : [];
  return [item.servername, item.domain, ...domains].filter((value): value is string => typeof value === "string");
}

function isSelfSigned(item: Record<string, unknown>): boolean {
  if (!isRecord(item.certificate)) return true;
  const signed = item.certificate.is_self_signed;
  return signed === 1 || signed === "1";
}

export function certificateIsReady(body: unknown, hostname: string): boolean {
  const data = payload(body);
  if (!Array.isArray(data)) return false;
  const name = hostname.toLowerCase();
  return data.some((item) => {
    if (!isRecord(item) || isSelfSigned(item)) return false;
    return certificateNames(item).some((value) => value.toLowerCase() === name);
  });
}

export function wordpressHttpsScript(input: { label?: string; documentRoot?: string; url: string }): string {
  const dir = `"$HOME/${input.documentRoot ?? `public_html/${input.label ?? ""}`}"`;
  const url = shellQuote(input.url);
  return [
    "set -eu",
    "command -v wp >/dev/null 2>&1 || { echo 'wp executable was not found' >&2; exit 1; }",
    `if ! wp core is-installed --path=${dir} >/dev/null 2>&1; then echo 'WordPress is not installed.' >&2; exit 1; fi`,
    `home=$(wp option get home --path=${dir})`,
    `siteurl=$(wp option get siteurl --path=${dir})`,
    `if [ "$home" = ${url} ] && [ "$siteurl" = ${url} ]; then echo unchanged; exit 0; fi`,
    `wp option update home ${url} --path=${dir} >/dev/null`,
    `wp option update siteurl ${url} --path=${dir} >/dev/null`,
    "echo created",
  ].join("\n");
}

async function cpanel(url: string, username: string, token: string, fetchImpl: FetchLike): Promise<unknown> {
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
    if (result.status === "fail") throw new HttpsError(redact(result.reason ?? "cPanel request failed", [token]));
    return body;
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    const message = error instanceof Error ? error.message : "cPanel request failed";
    throw new HttpsError(redact(message, [token]));
  }
}

async function defaultPageFetch(url: string): Promise<{ status: number }> {
  const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
  return { status: response.status };
}

export async function ensureHttps(input: {
  host: string;
  port: string;
  username: string;
  token: string;
  ssh: SshInput;
  hostname: string;
  documentRoot?: string;
  fetchImpl?: FetchLike;
  pageFetch?: PageFetch;
  run?: SshRunner;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<HttpsResult> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const pageFetch = input.pageFetch ?? defaultPageFetch;
  const sleep = input.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const now = input.now ?? Date.now;
  const username = input.username.trim();
  const token = input.token.trim();
  const hostname = input.hostname.toLowerCase();
  let documentRoot: string;
  try {
    documentRoot = resolveDocumentRoot(hostname, input.documentRoot);
  } catch (error) {
    if (error instanceof DocumentRootError) throw new HttpsError(error.message);
    throw error;
  }
  const origin = `https://${input.host}:${input.port}`;
  const listUrl = `${origin}/execute/SSL/installed_hosts`;

  let listed = await cpanel(listUrl, username, token, fetchImpl);
  let issued = false;
  if (!certificateIsReady(listed, hostname)) {
    await cpanel(`${origin}/execute/SSL/start_autossl_check`, username, token, fetchImpl);
    issued = true;
    const startedAt = now();
    while (!certificateIsReady(listed, hostname)) {
      if (now() - startedAt >= POLL_DEADLINE_MS) {
        throw new HttpsError("The certificate is not ready yet. Run npm run https again.");
      }
      await sleep(POLL_INTERVAL_MS);
      listed = await cpanel(listUrl, username, token, fetchImpl);
    }
  }

  const url = `https://${hostname}`;
  const outcome = await runRemoteCommand(input.ssh, wordpressHttpsScript({ documentRoot, url }), 60_000, input.run);
  if (outcome.error) throw new HttpsError(redact(outcome.error, [token]));
  const status = outcome.stdout.trim();
  if (outcome.exitCode !== 0 || (status !== "created" && status !== "unchanged")) {
    throw new HttpsError(redact(outcome.stderr || outcome.stdout || "HTTPS setup failed", [token]));
  }

  for (const page of [`${url}/`, `${url}/wp-admin/`]) {
    try {
      const response = await pageFetch(page);
      if (response.status < 200 || response.status > 399) throw new HttpsError(`HTTPS check failed for ${page}`);
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      throw new HttpsError(`HTTPS check failed for ${page}`);
    }
  }

  return { action: issued || status === "created" ? "created" : "unchanged", url };
}
