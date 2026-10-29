import { input, password } from "@inquirer/prompts";
import type { ConnectionSettings } from "./env-file.js";
import { maskSecret } from "./env-file.js";
import { isHost, isPort, isPrivateKeyFile, isToken, isUsername } from "./validate.js";

async function askToken(message: string, existing: string): Promise<string> {
  const hint = existing ? ` (${maskSecret(existing)})` : "";
  const entered = await password({
    message: `${message}${hint}`,
    mask: "*",
    validate: (value) => {
      if (value.length === 0 && existing) return true;
      return isToken(value) || "Enter a token.";
    },
  });
  return entered.trim() || existing;
}

async function askText(
  message: string,
  existing: string,
  accept: (value: string) => boolean,
  failure: string,
): Promise<string> {
  const entered = await input({
    message,
    default: existing || undefined,
    validate: (value) => accept(value) || failure,
  });
  return entered.trim();
}

export async function promptForSettings(existing: ConnectionSettings): Promise<ConnectionSettings> {
  const cloudflareToken = await askToken("Cloudflare API token", existing.CLOUDFLARE_API_TOKEN);
  const cpanelHost = await askText("cPanel host", existing.CPANEL_HOST, isHost, "Enter a hostname or IPv4 address.");
  const cpanelPort = await askText("cPanel port", existing.CPANEL_PORT || "2083", isPort, "Enter a port from 1 to 65535.");
  const cpanelUsername = await askText("cPanel username", existing.CPANEL_USERNAME, isUsername, "Enter a username.");
  const cpanelToken = await askToken("cPanel API token", existing.CPANEL_API_TOKEN);
  const sshHost = await askText(
    "SSH host",
    existing.SSH_HOST || cpanelHost,
    isHost,
    "Enter a hostname or IPv4 address.",
  );
  const sshPort = await askText("SSH port", existing.SSH_PORT || "22", isPort, "Enter a port from 1 to 65535.");
  const sshUsername = await askText(
    "SSH username",
    existing.SSH_USERNAME || cpanelUsername,
    isUsername,
    "Enter a username.",
  );
  const keyPath = await input({
    message: "SSH private key path",
    default: existing.SSH_PRIVATE_KEY_PATH || undefined,
    validate: (value) => isPrivateKeyFile(value) || "Private key file was not found.",
  });

  return {
    CLOUDFLARE_API_TOKEN: cloudflareToken,
    CPANEL_HOST: cpanelHost,
    CPANEL_PORT: cpanelPort,
    CPANEL_USERNAME: cpanelUsername,
    CPANEL_API_TOKEN: cpanelToken,
    SSH_HOST: sshHost,
    SSH_PORT: sshPort,
    SSH_USERNAME: sshUsername,
    SSH_PRIVATE_KEY_PATH: keyPath.trim(),
  };
}
