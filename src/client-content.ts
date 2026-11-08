import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildRemoteSshArgs, type SshInput, type SshOutcome } from "./checks/ssh.js";
import { resolveDocumentRoot } from "./document-root.js";

const setupFiles = ["content.sh", "job-translations.php", "translate-en.php", "translate-uk.php"];
// Full-size originals behind the theme's .webp files; not used by the site.
const themeSourceImages = "client-theme/assets/images/sources/";

export class ContentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContentError";
  }
}

export function remoteProvisionCommand(documentRoot: string): string {
  const wp = `$HOME/${documentRoot}`;
  return [
    "set -eu",
    "staging=$(mktemp -d)",
    "trap 'rm -rf \"$staging\"' EXIT",
    "tar -xf - -C \"$staging\"",
    `mkdir -p ${wp}/wp-content/themes`,
    `rm -rf ${wp}/wp-content/themes/client-theme`,
    `cp -a "$staging/client-theme" ${wp}/wp-content/themes/client-theme`,
    `sh "$staging/content.sh" ${wp} "$staging/content"`,
    `logo=$(wp option get site_icon --path=${wp} 2>/dev/null || true)`,
    `logo=$(printf '%s' "$logo" | tr -d '[:space:]')`,
    `if [ -z "$logo" ] || [ "$logo" = "0" ]; then logo=$(wp media import ${wp}/wp-content/themes/client-theme/assets/images/brand/logo.png --path=${wp} --porcelain | tr -d '[:space:]'); fi`,
    `wp option update site_icon "$logo" --path=${wp} >/dev/null`,
    `export CLIENT_CONTENT_DIR="$staging/content"`,
    `wp eval-file "$staging/translate-en.php" --path=${wp} >&2`,
    `wp language core install uk --path=${wp} >/dev/null`,
    `wp eval-file "$staging/translate-uk.php" --path=${wp} >&2`,
  ].join("\n");
}

function walk(dir: string, prefix: string): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    throw new ContentError(`Content source was not found: ${dir}`);
  }
  const files: string[] = [];
  for (const entry of [...entries].sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === ".DS_Store") continue;
    const rel = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) files.push(...walk(path.join(dir, entry.name), rel));
    else if (entry.isFile()) files.push(rel);
  }
  return files;
}

function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

export function listContentPayload(source: string): string[] {
  const theme = walk(path.join(source, "theme", "client-theme"), "client-theme").filter(
    (file) => !file.startsWith(themeSourceImages),
  );
  const pages = walk(path.join(source, "setup", "content"), "content");
  for (const name of setupFiles) {
    if (!isFile(path.join(source, "setup", name))) throw new ContentError(`Content source was not found: ${name}`);
  }
  return [...setupFiles, ...pages, ...theme];
}

function sourceFile(source: string, payloadPath: string): string {
  if (payloadPath.startsWith("client-theme/")) return path.join(source, "theme", ...payloadPath.split("/"));
  if (payloadPath.startsWith("content/")) return path.join(source, "setup", ...payloadPath.split("/"));
  if (setupFiles.includes(payloadPath)) {
    return path.join(source, "setup", payloadPath);
  }
  throw new ContentError(`Unexpected payload path: ${payloadPath}`);
}

function tarDirectory(directory: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn("tar", ["-cf", "-", "-C", directory, "."], { windowsHide: true });
    const chunks: Buffer[] = [];
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", () => reject(new ContentError("tar executable was not found")));
    child.on("close", (code) => {
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new ContentError(clip(stderr || "Content archive failed")));
    });
  });
}

export async function buildContentArchive(source: string): Promise<Buffer> {
  const files = listContentPayload(source);
  const temp = mkdtempSync(path.join(tmpdir(), "client-content-"));
  try {
    for (const rel of files) {
      const dest = path.join(temp, ...rel.split("/"));
      mkdirSync(path.dirname(dest), { recursive: true });
      cpSync(sourceFile(source, rel), dest);
    }
    return await tarDirectory(temp);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function runWithInput(args: string[], input: Buffer, timeoutMs: number): Promise<SshOutcome> {
  return new Promise((resolve) => {
    let settled = false;
    let stdout = "";
    let stderr = "";
    const finish = (outcome: SshOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(outcome);
    };
    const child = spawn("ssh", args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const timer = setTimeout(() => {
      child.kill();
      finish({ exitCode: null, stdout, stderr, error: "SSH timed out" });
    }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", () => finish({ exitCode: null, stdout, stderr, error: "ssh executable was not found" }));
    child.on("close", (code) => finish({ exitCode: code, stdout, stderr }));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

function clip(text: string): string {
  const oneLine = text.replaceAll(/\s+/g, " ").trim();
  return oneLine.length > 180 ? `${oneLine.slice(0, 180)}...` : oneLine;
}

export async function ensureClientContent(input: {
  ssh: SshInput;
  hostname: string;
  documentRoot?: string;
  source: string;
  archive?: () => Promise<Buffer>;
  upload?: (archive: Buffer, remoteCommand: string) => Promise<SshOutcome>;
}): Promise<{ action: "applied" }> {
  const root = resolveDocumentRoot(input.hostname, input.documentRoot);
  const archive = input.archive ? await input.archive() : await buildContentArchive(input.source);
  const remoteCommand = remoteProvisionCommand(root);
  const outcome = input.upload
    ? await input.upload(archive, remoteCommand)
    : await runWithInput(buildRemoteSshArgs(input.ssh, remoteCommand), archive, 600_000);
  if (outcome.error || outcome.exitCode !== 0 || outcome.stdout.trim() !== "applied") {
    throw new ContentError(clip(outcome.error || outcome.stderr || outcome.stdout || "Content setup failed"));
  }
  return { action: "applied" };
}
