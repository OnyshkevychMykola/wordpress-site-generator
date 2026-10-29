import type { ConnectionSettings } from "../src/env-file.js";

export function sampleSettings(overrides: Partial<ConnectionSettings> = {}): ConnectionSettings {
  return {
    CLOUDFLARE_API_TOKEN: "cf-token-value",
    CPANEL_HOST: "server123.hostiq.ua",
    CPANEL_PORT: "2083",
    CPANEL_USERNAME: "user",
    CPANEL_API_TOKEN: "cp-token-value",
    SSH_HOST: "server123.hostiq.ua",
    SSH_PORT: "22",
    SSH_USERNAME: "user",
    SSH_PRIVATE_KEY_PATH: "C:\\keys\\id_ed25519",
    ...overrides,
  };
}
