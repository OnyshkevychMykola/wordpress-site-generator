import { existsSync, readFileSync } from "node:fs";
import { parse } from "dotenv";
import path from "node:path";
import { input } from "@inquirer/prompts";
import { checkAll, checksExitCode, formatCheckLine } from "./check-all.js";
import { databaseEnvKey, DatabaseError, ensureDatabase } from "./database.js";
import { ensureWordPress, WordPressError, wordpressEnvKey } from "./wordpress.js";
import { DnsError, upsertARecord } from "./dns.js";
import { assertDestroyable, DestroyError, destroySite } from "./destroy.js";
import { deleteEnvKeys, readSettings, writeEnvKeys, writeSettings } from "./env-file.js";
import { promptForSettings } from "./prompt.js";
import type { CheckResult } from "./result.js";
import { parseSiteFile, SiteFileError } from "./site-file.js";
import { ensureSubdomain, SubdomainError } from "./subdomain.js";
import { ensureTheme, ThemeError } from "./theme.js";
import { ensureHttps, HttpsError } from "./https.js";
import { ensureLayout, LayoutError } from "./layout.js";
import { ContentError, ensureClientContent } from "./client-content.js";
import { DocumentRootError, isMainDomainRoot } from "./document-root.js";
import { runSiteSteps, siteStepPlan } from "./site-run.js";
import { isHost, isPort, isPrivateKeyFile, isToken, isUsername } from "./validate.js";

const envPath = path.join(process.cwd(), ".env");

function isCancel(error: unknown): boolean {
  return error instanceof Error && error.name === "ExitPromptError";
}

function printResults(results: CheckResult[]): 0 | 1 {
  for (const result of results) console.log(formatCheckLine(result));
  return checksExitCode(results);
}

async function setup(): Promise<number> {
  try {
    const settings = await promptForSettings(readSettings(envPath));
    writeSettings(envPath, settings);
    return printResults(await checkAll(settings));
  } catch (error) {
    if (isCancel(error)) return 2;
    throw error;
  }
}

async function check(): Promise<number> {
  if (!existsSync(envPath)) {
    console.error("Run npm run setup first.");
    return 2;
  }
  return printResults(await checkAll(readSettings(envPath)));
}

async function dns(configPath: string | undefined): Promise<number> {
  if (!configPath) {
    console.error("Usage: npm run dns -- <site.yaml>");
    return 2;
  }
  if (!existsSync(envPath)) {
    console.error("Run npm run setup first.");
    return 2;
  }
  if (!existsSync(configPath)) {
    console.error("Site file was not found.");
    return 2;
  }
  const token = readSettings(envPath).CLOUDFLARE_API_TOKEN;
  if (!isToken(token)) {
    console.error("CLOUDFLARE_API_TOKEN is empty.");
    return 2;
  }

  try {
    const site = parseSiteFile(readFileSync(configPath, "utf8"));
    const hostnames = site.www ? [site.hostname, `www.${site.hostname}`] : [site.hostname];
    for (const hostname of hostnames) {
      const result = await upsertARecord({
        token,
        hostname,
        ipv4: site.ipv4,
        onExisting: site.onExisting,
        proxied: site.proxied,
      });
      console.log(`Cloudflare dns  ${result.action}  ${result.hostname} -> ${result.ipv4}`);
    }
    return 0;
  } catch (error) {
    if (error instanceof SiteFileError) {
      console.error(error.message);
      return 2;
    }
    if (error instanceof DnsError) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }
}

async function subdomain(configPath: string | undefined): Promise<number> {
  if (!configPath) {
    console.error("Usage: npm run subdomain -- <site.yaml>");
    return 2;
  }
  if (!existsSync(envPath)) {
    console.error("Run npm run setup first.");
    return 2;
  }
  if (!existsSync(configPath)) {
    console.error("Site file was not found.");
    return 2;
  }
  const settings = readSettings(envPath);
  if (!isHost(settings.CPANEL_HOST) || !isPort(settings.CPANEL_PORT) || !isUsername(settings.CPANEL_USERNAME) || !isToken(settings.CPANEL_API_TOKEN)) {
    console.error("cPanel settings are incomplete.");
    return 2;
  }

  try {
    const site = parseSiteFile(readFileSync(configPath, "utf8"));
    const result = await ensureSubdomain({
      host: settings.CPANEL_HOST,
      port: settings.CPANEL_PORT,
      username: settings.CPANEL_USERNAME,
      token: settings.CPANEL_API_TOKEN,
      hostname: site.hostname,
    });
    if (result.action === "created") {
      console.log(`cPanel subdomain  created  ${result.hostname} -> ${result.directory}`);
      return 0;
    }
    console.log(`cPanel subdomain  unchanged  ${result.hostname}`);
    return 0;
  } catch (error) {
    if (error instanceof SiteFileError) {
      console.error(error.message);
      return 2;
    }
    if (error instanceof SubdomainError) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }
}

async function database(configPath: string | undefined): Promise<number> {
  if (!configPath) {
    console.error("Usage: npm run database -- <site.yaml>");
    return 2;
  }
  if (!existsSync(envPath)) {
    console.error("Run npm run setup first.");
    return 2;
  }
  if (!existsSync(configPath)) {
    console.error("Site file was not found.");
    return 2;
  }
  const settings = readSettings(envPath);
  if (!isHost(settings.CPANEL_HOST) || !isPort(settings.CPANEL_PORT) || !isUsername(settings.CPANEL_USERNAME) || !isToken(settings.CPANEL_API_TOKEN)) {
    console.error("cPanel settings are incomplete.");
    return 2;
  }

  try {
    const site = parseSiteFile(readFileSync(configPath, "utf8"));
    const saved = parse(readFileSync(envPath));
    const passwordKey = databaseEnvKey(site.hostname, "PASSWORD");
    const result = await ensureDatabase({
      host: settings.CPANEL_HOST,
      port: settings.CPANEL_PORT,
      username: settings.CPANEL_USERNAME,
      token: settings.CPANEL_API_TOKEN,
      hostname: site.hostname,
    });
    const updates: Record<string, string> = {
      [databaseEnvKey(site.hostname, "NAME")]: result.database,
      [databaseEnvKey(site.hostname, "USER")]: result.user,
    };
    if (result.password) updates[passwordKey] = result.password;
    else if (typeof saved[passwordKey] === "string" && saved[passwordKey] !== "") updates[passwordKey] = saved[passwordKey];
    writeEnvKeys(envPath, updates);
    console.log(`cPanel database  ${result.action}  ${result.database}`);
    return 0;
  } catch (error) {
    if (error instanceof SiteFileError) {
      console.error(error.message);
      return 2;
    }
    if (error instanceof DatabaseError) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }
}

async function wordpress(configPath: string | undefined): Promise<number> {
  if (!configPath) {
    console.error("Usage: npm run wordpress -- <site.yaml>");
    return 2;
  }
  if (!existsSync(envPath)) {
    console.error("Run npm run setup first.");
    return 2;
  }
  if (!existsSync(configPath)) {
    console.error("Site file was not found.");
    return 2;
  }
  const settings = readSettings(envPath);
  if (!isHost(settings.SSH_HOST) || !isPort(settings.SSH_PORT) || !isUsername(settings.SSH_USERNAME) || !isPrivateKeyFile(settings.SSH_PRIVATE_KEY_PATH)) {
    console.error("SSH settings are incomplete.");
    return 2;
  }
  try {
    const site = parseSiteFile(readFileSync(configPath, "utf8"));
    const saved = parse(readFileSync(envPath));
    const databaseName = saved[databaseEnvKey(site.hostname, "NAME")];
    const databaseUser = saved[databaseEnvKey(site.hostname, "USER")];
    const databasePassword = saved[databaseEnvKey(site.hostname, "PASSWORD")];
    if (!databaseName || !databaseUser || !databasePassword) {
      console.error("Run npm run database first.");
      return 2;
    }
    const savedAdminPassword = saved[wordpressEnvKey(site.hostname, "ADMIN_PASSWORD")];
    const result = await ensureWordPress({
      ssh: {
        host: settings.SSH_HOST,
        port: settings.SSH_PORT,
        username: settings.SSH_USERNAME,
        keyPath: settings.SSH_PRIVATE_KEY_PATH,
      },
      hostname: site.hostname,
      database: databaseName,
      databaseUser,
      databasePassword,
      adminPassword: savedAdminPassword || undefined,
    });
    if (result.adminPassword) {
      writeEnvKeys(envPath, {
        [wordpressEnvKey(site.hostname, "ADMIN_USER")]: result.adminUser,
        [wordpressEnvKey(site.hostname, "ADMIN_PASSWORD")]: result.adminPassword,
        [wordpressEnvKey(site.hostname, "ADMIN_EMAIL")]: result.adminEmail,
      });
    }
    console.log(`WordPress  ${result.action}  ${result.url}`);
    return 0;
  } catch (error) {
    if (error instanceof SiteFileError || error instanceof WordPressError) {
      console.error(error.message);
      return error instanceof SiteFileError ? 2 : 1;
    }
    throw error;
  }
}

async function theme(configPath: string | undefined): Promise<number> {
  if (!configPath) {
    console.error("Usage: npm run theme -- <site.yaml>");
    return 2;
  }
  if (!existsSync(envPath)) {
    console.error("Run npm run setup first.");
    return 2;
  }
  if (!existsSync(configPath)) {
    console.error("Site file was not found.");
    return 2;
  }
  const settings = readSettings(envPath);
  if (!isHost(settings.SSH_HOST) || !isPort(settings.SSH_PORT) || !isUsername(settings.SSH_USERNAME) || !isPrivateKeyFile(settings.SSH_PRIVATE_KEY_PATH)) {
    console.error("SSH settings are incomplete.");
    return 2;
  }
  try {
    const site = parseSiteFile(readFileSync(configPath, "utf8"));
    const result = await ensureTheme({
      ssh: {
        host: settings.SSH_HOST,
        port: settings.SSH_PORT,
        username: settings.SSH_USERNAME,
        keyPath: settings.SSH_PRIVATE_KEY_PATH,
      },
      hostname: site.hostname,
    });
    console.log(`Theme  ${result.action}  ${result.theme}`);
    return 0;
  } catch (error) {
    if (error instanceof SiteFileError || error instanceof ThemeError) {
      console.error(error.message);
      return error instanceof SiteFileError ? 2 : 1;
    }
    throw error;
  }
}

async function https(configPath: string | undefined): Promise<number> {
  if (!configPath) {
    console.error("Usage: npm run https -- <site.yaml>");
    return 2;
  }
  if (!existsSync(envPath)) {
    console.error("Run npm run setup first.");
    return 2;
  }
  if (!existsSync(configPath)) {
    console.error("Site file was not found.");
    return 2;
  }
  const settings = readSettings(envPath);
  if (!isHost(settings.CPANEL_HOST) || !isPort(settings.CPANEL_PORT) || !isUsername(settings.CPANEL_USERNAME) || !isToken(settings.CPANEL_API_TOKEN)) {
    console.error("cPanel settings are incomplete.");
    return 2;
  }
  if (!isHost(settings.SSH_HOST) || !isPort(settings.SSH_PORT) || !isUsername(settings.SSH_USERNAME) || !isPrivateKeyFile(settings.SSH_PRIVATE_KEY_PATH)) {
    console.error("SSH settings are incomplete.");
    return 2;
  }
  try {
    const site = parseSiteFile(readFileSync(configPath, "utf8"));
    const result = await ensureHttps({
      host: settings.CPANEL_HOST,
      port: settings.CPANEL_PORT,
      username: settings.CPANEL_USERNAME,
      token: settings.CPANEL_API_TOKEN,
      ssh: {
        host: settings.SSH_HOST,
        port: settings.SSH_PORT,
        username: settings.SSH_USERNAME,
        keyPath: settings.SSH_PRIVATE_KEY_PATH,
      },
      hostname: site.hostname,
      documentRoot: site.documentRoot,
    });
    console.log(`HTTPS  ${result.action}  ${result.url}`);
    return 0;
  } catch (error) {
    if (error instanceof SiteFileError || error instanceof HttpsError) {
      console.error(error.message);
      return error instanceof SiteFileError ? 2 : 1;
    }
    throw error;
  }
}

async function content(configPath: string | undefined): Promise<number> {
  if (!configPath) {
    console.error("Usage: npm run content -- <site.yaml>");
    return 2;
  }
  if (!existsSync(envPath)) {
    console.error("Run npm run setup first.");
    return 2;
  }
  if (!existsSync(configPath)) {
    console.error("Site file was not found.");
    return 2;
  }
  const settings = readSettings(envPath);
  if (!isHost(settings.SSH_HOST) || !isPort(settings.SSH_PORT) || !isUsername(settings.SSH_USERNAME) || !isPrivateKeyFile(settings.SSH_PRIVATE_KEY_PATH)) {
    console.error("SSH settings are incomplete.");
    return 2;
  }
  try {
    const site = parseSiteFile(readFileSync(configPath, "utf8"));
    if (site.content !== "client" || !site.source) {
      console.error("Set content: client and source in the site file.");
      return 2;
    }
    const result = await ensureClientContent({
      ssh: {
        host: settings.SSH_HOST,
        port: settings.SSH_PORT,
        username: settings.SSH_USERNAME,
        keyPath: settings.SSH_PRIVATE_KEY_PATH,
      },
      hostname: site.hostname,
      documentRoot: site.documentRoot,
      source: path.resolve(process.cwd(), site.source),
    });
    console.log(`Content  ${result.action}  ${site.hostname}`);
    return 0;
  } catch (error) {
    if (error instanceof SiteFileError || error instanceof ContentError || error instanceof DocumentRootError) {
      console.error(error.message);
      return error instanceof SiteFileError ? 2 : 1;
    }
    throw error;
  }
}

async function layout(configPath: string | undefined): Promise<number> {
  if (!configPath) {
    console.error("Usage: npm run layout -- <site.yaml>");
    return 2;
  }
  if (!existsSync(envPath)) {
    console.error("Run npm run setup first.");
    return 2;
  }
  if (!existsSync(configPath)) {
    console.error("Site file was not found.");
    return 2;
  }
  const settings = readSettings(envPath);
  if (!isHost(settings.SSH_HOST) || !isPort(settings.SSH_PORT) || !isUsername(settings.SSH_USERNAME) || !isPrivateKeyFile(settings.SSH_PRIVATE_KEY_PATH)) {
    console.error("SSH settings are incomplete.");
    return 2;
  }
  try {
    const site = parseSiteFile(readFileSync(configPath, "utf8"));
    const result = await ensureLayout({
      ssh: {
        host: settings.SSH_HOST,
        port: settings.SSH_PORT,
        username: settings.SSH_USERNAME,
        keyPath: settings.SSH_PRIVATE_KEY_PATH,
      },
      hostname: site.hostname,
      template: site.template,
      language: site.language,
      locale: site.locale,
    });
    if (result.action === "skipped") {
      console.log("Layout  unchanged");
      return 0;
    }
    console.log(`Layout  ${result.action}  ${result.template}`);
    return 0;
  } catch (error) {
    if (error instanceof SiteFileError || error instanceof LayoutError) {
      console.error(error.message);
      return error instanceof SiteFileError ? 2 : 1;
    }
    throw error;
  }
}

function siteSecretKeys(hostname: string): string[] {
  return [
    databaseEnvKey(hostname, "NAME"),
    databaseEnvKey(hostname, "USER"),
    databaseEnvKey(hostname, "PASSWORD"),
    wordpressEnvKey(hostname, "ADMIN_USER"),
    wordpressEnvKey(hostname, "ADMIN_PASSWORD"),
    wordpressEnvKey(hostname, "ADMIN_EMAIL"),
  ];
}

async function destroy(configPath: string | undefined, confirmed: boolean): Promise<number> {
  if (!configPath) {
    console.error("Usage: npm run destroy -- <site.yaml>");
    return 2;
  }
  if (!existsSync(envPath)) {
    console.error("Run npm run setup first.");
    return 2;
  }
  if (!existsSync(configPath)) {
    console.error("Site file was not found.");
    return 2;
  }
  const settings = readSettings(envPath);
  if (!isToken(settings.CLOUDFLARE_API_TOKEN)) {
    console.error("Cloudflare settings are incomplete.");
    return 2;
  }
  if (!isHost(settings.CPANEL_HOST) || !isPort(settings.CPANEL_PORT) || !isUsername(settings.CPANEL_USERNAME) || !isToken(settings.CPANEL_API_TOKEN)) {
    console.error("cPanel settings are incomplete.");
    return 2;
  }
  if (!isHost(settings.SSH_HOST) || !isPort(settings.SSH_PORT) || !isUsername(settings.SSH_USERNAME) || !isPrivateKeyFile(settings.SSH_PRIVATE_KEY_PATH)) {
    console.error("SSH settings are incomplete.");
    return 2;
  }
  try {
    const site = parseSiteFile(readFileSync(configPath, "utf8"));
    assertDestroyable(site.hostname, site.documentRoot);
    if (!confirmed) {
      const typed = await input({ message: `Type ${site.hostname} to destroy this site` });
      if (typed.trim().toLowerCase() !== site.hostname.toLowerCase()) {
        console.error("Destroy was cancelled.");
        return 2;
      }
    }
    const action = await destroySite({
      cloudflareToken: settings.CLOUDFLARE_API_TOKEN,
      hostname: site.hostname,
      documentRoot: site.documentRoot,
      ipv4: site.ipv4,
      cpanel: {
        host: settings.CPANEL_HOST,
        port: settings.CPANEL_PORT,
        username: settings.CPANEL_USERNAME,
        token: settings.CPANEL_API_TOKEN,
      },
      ssh: {
        host: settings.SSH_HOST,
        port: settings.SSH_PORT,
        username: settings.SSH_USERNAME,
        keyPath: settings.SSH_PRIVATE_KEY_PATH,
      },
    });
    deleteEnvKeys(envPath, siteSecretKeys(site.hostname));
    console.log(`Site  ${action}  ${site.hostname}`);
    return 0;
  } catch (error) {
    if (isCancel(error)) return 2;
    if (error instanceof SiteFileError || error instanceof DestroyError) {
      console.error(error.message);
      return 2;
    }
    if (error instanceof DnsError || error instanceof DatabaseError || error instanceof SubdomainError || error instanceof WordPressError) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }
}

async function site(configPath: string | undefined): Promise<number> {
  if (!configPath) {
    console.error("Usage: npm run site -- <site.yaml>");
    return 2;
  }
  let template: string | undefined;
  let contentName: "client" | undefined;
  let mainDomain = false;
  if (existsSync(configPath)) {
    try {
      const parsed = parseSiteFile(readFileSync(configPath, "utf8"));
      template = parsed.template;
      contentName = parsed.content;
      mainDomain = isMainDomainRoot(parsed.documentRoot);
    } catch {
      template = undefined;
    }
  }
  if (mainDomain && contentName !== "client") {
    console.error("The main domain needs content: client. Other sites go on a subdomain.");
    return 2;
  }
  const plan = siteStepPlan({ template, content: contentName, mainDomain });
  return runSiteSteps({
    dns: () => dns(configPath),
    subdomain: () => plan.runSubdomain ? subdomain(configPath) : Promise.resolve(0),
    database: () => plan.runDatabase ? database(configPath) : Promise.resolve(0),
    wordpress: () => plan.runWordpress ? wordpress(configPath) : Promise.resolve(0),
    theme: () => plan.runTheme ? theme(configPath) : Promise.resolve(0),
    layout: () => plan.runLayout ? layout(configPath) : Promise.resolve(0),
    content: () => plan.runContent ? content(configPath) : Promise.resolve(0),
    https: () => https(configPath),
  });
}

async function run(command: string | undefined, configPath: string | undefined): Promise<number> {
  if (command === "setup") return setup();
  if (command === "check") return check();
  if (command === "dns") return dns(configPath);
  if (command === "subdomain") return subdomain(configPath);
  if (command === "database") return database(configPath);
  if (command === "wordpress") return wordpress(configPath);
  if (command === "theme") return theme(configPath);
  if (command === "https") return https(configPath);
  if (command === "layout") return layout(configPath);
  if (command === "content") return content(configPath);
  if (command === "site") return site(configPath);
  if (command === "destroy") return destroy(configPath, process.argv.includes("--yes"));
  console.error("Unknown command. Use setup, check, dns, subdomain, database, wordpress, theme, layout, content, https, site, or destroy.");
  return 2;
}

run(process.argv[2], process.argv[3]).then((code) => {
  process.exitCode = code;
}).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Command failed");
  process.exitCode = 1;
});
