import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildRemoteSshArgs, type SshInput, type SshOutcome } from "./checks/ssh.js";
import { resolveDocumentRoot } from "./document-root.js";

export const clientMediaFiles = [
  "2025/09/07/frontb.jpeg",
  "2025/08/26/fyzicka.jpg",
  "2025/08/08/fac_1_top.jpg",
  "2025/08/26/technologie.jpg",
  "2025/08/30/pco1.jpg",
  "2025/08/26/transport.jpg",
  "2025/08/26/front_man.jpg",
  "konf1.jpg",
  "8271.jpg",
  "2025/08/30/akce1.jpeg",
];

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
    `sh "$staging/content.sh" ${wp} "$staging/content" "$staging/images" "$staging/cf7.php"`,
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
  const theme = walk(path.join(source, "theme", "client-theme"), "client-theme");
  const pages = walk(path.join(source, "setup", "content"), "content");
  for (const name of ["content.sh", "cf7.php"]) {
    if (!isFile(path.join(source, "setup", name))) throw new ContentError(`Content source was not found: ${name}`);
  }
  const images = clientMediaFiles.map((file) => {
    const full = path.join(source, "reference", "www.abasco.cz", "images", ...file.split("/"));
    if (!isFile(full)) throw new ContentError(`Image was not found: ${file}`);
    return `images/${file}`;
  });
  return ["content.sh", "cf7.php", ...pages, ...theme, ...images];
}

function sourceFile(source: string, payloadPath: string): string {
  if (payloadPath.startsWith("client-theme/")) return path.join(source, "theme", ...payloadPath.split("/"));
  if (payloadPath.startsWith("content/")) return path.join(source, "setup", ...payloadPath.split("/"));
  if (payloadPath.startsWith("images/")) {
    return path.join(source, "reference", "www.abasco.cz", "images", ...payloadPath.slice("images/".length).split("/"));
  }
  if (payloadPath === "content.sh" || payloadPath === "cf7.php") return path.join(source, "setup", payloadPath);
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
