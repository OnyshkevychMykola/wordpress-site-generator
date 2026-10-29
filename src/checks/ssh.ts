import { spawn } from "node:child_process";
import type { CheckResult } from "../result.js";
import { isHost, isPort, isPrivateKeyFile, isUsername } from "../validate.js";

export type SshInput = {
  keyPath: string;
  port: string;
  username: string;
  host: string;
};

export type SshOutcome = {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  error?: string;
};

export type SshRunner = (args: string[]) => Promise<SshOutcome>;

function sshBaseArgs(input: SshInput): string[] {
  return [
    "-i", input.keyPath,
    "-p", input.port,
    "-o", "BatchMode=yes",
    "-o", "StrictHostKeyChecking=accept-new",
    "-o", "ConnectTimeout=10",
    `${input.username}@${input.host}`,
  ];
}

export function buildSshArgs(input: SshInput): string[] {
  return [...sshBaseArgs(input), "printf", "ok"];
}

export function buildRemoteSshArgs(input: SshInput, remoteCommand: string): string[] {
  return [...sshBaseArgs(input), remoteCommand];
}

export function parseSshResult(exitCode: number | null, stdout: string): CheckResult {
  if (exitCode === 0 && stdout.trim() === "ok") return { service: "SSH", status: "ok" };
  return { service: "SSH", status: "fail", reason: "SSH check failed" };
}

function runSshProcess(args: string[], timeoutMs = 15_000): Promise<SshOutcome> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (outcome: SshOutcome) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(outcome);
    };

    const child = spawn("ssh", args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let stderr = "";
    timer = setTimeout(() => {
      child.kill();
      finish({ exitCode: null, stdout, stderr, error: "SSH timed out" });
    }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      finish({
        exitCode: null,
        stdout,
        stderr,
        error: error.code === "ENOENT" ? "ssh executable was not found" : "SSH check failed",
      });
    });
    child.on("close", (code) => {
      finish({ exitCode: code, stdout, stderr });
    });
  });
}

export function runRemoteCommand(input: SshInput, remoteCommand: string, timeoutMs = 180_000, run?: SshRunner): Promise<SshOutcome> {
  const args = buildRemoteSshArgs(input, remoteCommand);
  if (run) return run(args);
  return runSshProcess(args, timeoutMs);
}

export async function checkSsh(input: SshInput, run: SshRunner = runSshProcess): Promise<CheckResult> {
  if (!isHost(input.host) || !isPort(input.port) || !isUsername(input.username) || input.keyPath.trim() === "") {
    return { service: "SSH", status: "fail", reason: "SSH settings are incomplete" };
  }
  if (!isPrivateKeyFile(input.keyPath)) {
    return { service: "SSH", status: "fail", reason: "Private key file was not found" };
  }

  try {
    const outcome = await run(buildSshArgs(input));
    if (outcome.error) return { service: "SSH", status: "fail", reason: outcome.error };
    return parseSshResult(outcome.exitCode, outcome.stdout);
  } catch {
    return { service: "SSH", status: "fail", reason: "SSH check failed" };
  }
}
