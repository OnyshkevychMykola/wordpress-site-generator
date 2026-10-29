import type { ConnectionSettings } from "./env-file.js";
import { checkCloudflare } from "./checks/cloudflare.js";
import { checkCpanel } from "./checks/cpanel.js";
import { checkSsh } from "./checks/ssh.js";
import type { CheckResult } from "./result.js";

export type { CheckResult };

export function formatCheckLine(result: CheckResult): string {
  if (result.status === "ok") return `${result.service} ok`;
  return `${result.service} fail  ${result.reason ?? "Failed"}`;
}

export function checksExitCode(results: CheckResult[]): 0 | 1 {
  return results.every((result) => result.status === "ok") ? 0 : 1;
}

export async function checkAll(settings: ConnectionSettings): Promise<CheckResult[]> {
  const steps: Array<{ service: CheckResult["service"]; run: () => Promise<CheckResult> }> = [
    { service: "Cloudflare", run: () => checkCloudflare(settings.CLOUDFLARE_API_TOKEN) },
    {
      service: "cPanel",
      run: () => checkCpanel({
        host: settings.CPANEL_HOST,
        port: settings.CPANEL_PORT,
        username: settings.CPANEL_USERNAME,
        token: settings.CPANEL_API_TOKEN,
      }),
    },
    {
      service: "SSH",
      run: () => checkSsh({
        keyPath: settings.SSH_PRIVATE_KEY_PATH,
        port: settings.SSH_PORT,
        username: settings.SSH_USERNAME,
        host: settings.SSH_HOST,
      }),
    },
  ];

  const results: CheckResult[] = [];
  for (const step of steps) {
    try {
      results.push(await step.run());
    } catch {
      results.push({ service: step.service, status: "fail", reason: "Check failed" });
    }
  }
  return results;
}
