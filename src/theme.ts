import { runRemoteCommand, type SshInput, type SshRunner } from "./checks/ssh.js";
import { documentRootLabel, shellQuote } from "./wordpress.js";

const THEME_SLUG = "kadence";

export class ThemeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ThemeError";
  }
}

export type ThemeResult = {
  action: "created" | "unchanged";
  theme: string;
};

export function themeInstallScript(input: { label: string; theme: string }): string {
  const dir = `"$HOME/public_html/${input.label}"`;
  const theme = shellQuote(input.theme);
  return [
    "set -eu",
    "command -v wp >/dev/null 2>&1 || { echo 'wp executable was not found' >&2; exit 1; }",
    `if ! wp core is-installed --path=${dir} >/dev/null 2>&1; then echo 'WordPress is not installed.' >&2; exit 1; fi`,
    `active=$(wp theme list --path=${dir} --status=active --field=name)`,
    `if [ "$active" = ${theme} ]; then echo unchanged; exit 0; fi`,
    `if wp theme is-installed ${theme} --path=${dir} >/dev/null 2>&1; then`,
    `  wp theme activate ${theme} --path=${dir} >/dev/null`,
    "else",
    `  wp theme install ${theme} --activate --path=${dir} >/dev/null`,
    "fi",
    "echo created",
  ].join("\n");
}

function clip(text: string): string {
  const oneLine = text.replaceAll(/\s+/g, " ").trim();
  return oneLine.length > 180 ? `${oneLine.slice(0, 180)}...` : oneLine;
}

export async function ensureTheme(input: {
  ssh: SshInput;
  hostname: string;
  run?: SshRunner;
}): Promise<ThemeResult> {
  let label: string;
  try {
    label = documentRootLabel(input.hostname);
  } catch (error) {
    throw new ThemeError(error instanceof Error ? error.message : "The hostname is not a direct subdomain.");
  }
  const script = themeInstallScript({ label, theme: THEME_SLUG });
  const outcome = await runRemoteCommand(input.ssh, script, 180_000, input.run);
  if (outcome.error) throw new ThemeError(clip(outcome.error));
  const status = outcome.stdout.trim();
  if (outcome.exitCode !== 0 || (status !== "created" && status !== "unchanged")) {
    throw new ThemeError(clip(outcome.stderr || outcome.stdout || "Theme install failed"));
  }
  return { action: status, theme: THEME_SLUG };
}
