import { runRemoteCommand, type SshInput, type SshRunner } from "./checks/ssh.js";
import { removeDatabase } from "./database.js";
import { deleteARecord } from "./dns.js";
import { deleteSubdomain } from "./subdomain.js";
import { resolveDocumentRoot } from "./document-root.js";
import { documentRootLabel, WordPressError } from "./wordpress.js";
import type { FetchLike } from "./checks/cloudflare.js";

export class DestroyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DestroyError";
  }
}

// destroy removes a whole subdomain site. On the main domain it would delete the live DNS record,
// so refuse it before anything is touched.
export function assertDestroyable(hostname: string, documentRoot?: string): void {
  let root: string;
  try {
    root = resolveDocumentRoot(hostname, documentRoot);
  } catch {
    throw new DestroyError("destroy only removes a site on a direct subdomain, not the main domain.");
  }
  if (root === "public_html") {
    throw new DestroyError("destroy only removes a site on a direct subdomain, not the main domain.");
  }
}

export function removeFilesScript(label: string): string {
  const dir = `"$HOME/public_html/${label}"`;
  return [
    "set -eu",
    `if [ -L ${dir} ]; then echo 'The document root is a link.' >&2; exit 1; fi`,
    `if [ -d ${dir} ]; then rm -rf ${dir}; printf removed; else printf unchanged; fi`,
  ].join("\n");
}

export async function removeSiteFiles(input: {
  ssh: SshInput;
  hostname: string;
  run?: SshRunner;
}): Promise<"removed" | "unchanged"> {
  const label = documentRootLabel(input.hostname);
  const outcome = await runRemoteCommand(input.ssh, removeFilesScript(label), 60_000, input.run);
  if (outcome.error) throw new WordPressError(outcome.error);
  const status = outcome.stdout.trim();
  if (outcome.exitCode !== 0 || (status !== "removed" && status !== "unchanged")) {
    throw new WordPressError(outcome.stderr.trim() || outcome.stdout.trim() || "The document root could not be removed");
  }
  return status;
}

export async function destroySite(input: {
  cloudflareToken: string;
  hostname: string;
  documentRoot?: string;
  ipv4: string;
  cpanel: { host: string; port: string; username: string; token: string };
  ssh: SshInput;
  fetchImpl?: FetchLike;
  run?: SshRunner;
}): Promise<"removed" | "unchanged"> {
  assertDestroyable(input.hostname, input.documentRoot);
  const dns = await deleteARecord({
    token: input.cloudflareToken,
    hostname: input.hostname,
    ipv4: input.ipv4,
    fetchImpl: input.fetchImpl,
  });
  const database = await removeDatabase({
    ...input.cpanel,
    hostname: input.hostname,
    fetchImpl: input.fetchImpl,
  });
  const subdomain = await deleteSubdomain({
    ...input.cpanel,
    hostname: input.hostname,
    fetchImpl: input.fetchImpl,
  });
  const files = await removeSiteFiles({ ssh: input.ssh, hostname: input.hostname, run: input.run });
  const actions = [dns.action, database.action, subdomain.action, files];
  return actions.includes("removed") ? "removed" : "unchanged";
}
