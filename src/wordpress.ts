import { generateDatabasePassword } from "./database.js";
import { runRemoteCommand, type SshInput, type SshRunner } from "./checks/ssh.js";

export class WordPressError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WordPressError";
  }
}

export type WordPressResult = {
  action: "created" | "unchanged";
  url: string;
  adminUser: string;
  adminEmail: string;
  adminPassword?: string;
};

export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

export function wordpressEnvKey(hostname: string, field: "ADMIN_USER" | "ADMIN_PASSWORD" | "ADMIN_EMAIL"): string {
  const slug = hostname.toLowerCase().replaceAll(/[^a-z0-9]+/g, "_").replaceAll(/^_|_$/g, "");
  return `WP_${slug.toUpperCase()}_${field}`;
}

export function documentRootLabel(hostname: string): string {
  const label = hostname.toLowerCase().split(".")[0] ?? "";
  if (label === "www" || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label) || !hostname.includes(".")) {
    throw new WordPressError("The hostname is not a direct subdomain.");
  }
  return label;
}

export function wordpressInstallScript(input: {
  label: string;
  database: string;
  databaseUser: string;
  databasePassword: string;
  adminUser: string;
  adminPassword: string;
  adminEmail: string;
  url: string;
  title: string;
}): string {
  const dir = `"$HOME/public_html/${input.label}"`;
  return [
    "set -eu",
    "command -v wp >/dev/null 2>&1 || { echo 'wp executable was not found' >&2; exit 1; }",
    `if wp core is-installed --path=${dir} >/dev/null 2>&1; then echo unchanged; exit 0; fi`,
    `if [ ! -f ${dir}/wp-settings.php ]; then`,
    `  for entry in ${dir}/* ${dir}/.[!.]*; do`,
    "    [ -e \"$entry\" ] || continue",
    "    name=$(basename \"$entry\")",
    "    case \"$name\" in cgi-bin|index.html|.htaccess|.user.ini|php.ini|.well-known) ;; *) echo \"The document root is not empty ($name).\" >&2; exit 1 ;; esac",
    "  done",
    `  rm -f ${dir}/index.html`,
    `  wp core download --path=${dir} >/dev/null`,
    "fi",
    `if [ ! -f ${dir}/wp-config.php ]; then`,
    `  wp config create --path=${dir} --dbhost=localhost --dbname=${shellQuote(input.database)} --dbuser=${shellQuote(input.databaseUser)} --dbpass=${shellQuote(input.databasePassword)} >/dev/null`,
    "fi",
    `wp core install --path=${dir} --url=${shellQuote(input.url)} --title=${shellQuote(input.title)} --admin_user=${shellQuote(input.adminUser)} --admin_password=${shellQuote(input.adminPassword)} --admin_email=${shellQuote(input.adminEmail)} --skip-email >/dev/null`,
    "echo created",
  ].join("\n");
}

function clip(text: string, secrets: string[]): string {
  const redacted = secrets.reduce((value, secret) => secret ? value.split(secret).join("[redacted]") : value, text);
  const oneLine = redacted.replaceAll(/\s+/g, " ").trim();
  return oneLine.length > 180 ? `${oneLine.slice(0, 180)}...` : oneLine;
}

export async function ensureWordPress(input: {
  ssh: SshInput;
  hostname: string;
  database: string;
  databaseUser: string;
  databasePassword: string;
  adminPassword?: string;
  passwordGenerator?: () => string;
  run?: SshRunner;
}): Promise<WordPressResult> {
  const label = documentRootLabel(input.hostname);
  const adminUser = "admin";
  const adminEmail = `admin@${input.hostname.toLowerCase()}`;
  const adminPassword = input.adminPassword || (input.passwordGenerator ?? generateDatabasePassword)();
  const url = `http://${input.hostname.toLowerCase()}`;
  const script = wordpressInstallScript({
    label,
    database: input.database,
    databaseUser: input.databaseUser,
    databasePassword: input.databasePassword,
    adminUser,
    adminPassword,
    adminEmail,
    url,
    title: input.hostname,
  });
  const outcome = await runRemoteCommand(input.ssh, script, 180_000, input.run);
  const secrets = [input.databasePassword, adminPassword];
  if (outcome.error) throw new WordPressError(clip(outcome.error, secrets));
  const status = outcome.stdout.trim();
  if (outcome.exitCode !== 0 || (status !== "created" && status !== "unchanged")) {
    throw new WordPressError(clip(outcome.stderr || outcome.stdout || "WordPress install failed", secrets));
  }
  return {
    action: status,
    url,
    adminUser,
    adminEmail,
    ...(status === "created" ? { adminPassword } : {}),
  };
}
