import { spawn } from "node:child_process";
import { mkdir, mkdtemp, cp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { buildRemoteSshArgs, runRemoteCommand, type SshInput, type SshOutcome, type SshRunner } from "./checks/ssh.js";
import { documentRootLabel, shellQuote } from "./wordpress.js";
import { weddingFooter, weddingHeader, weddingHome, weddingPageTitle } from "./wedding.js";

const themeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../themes/business-card");

export class LayoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LayoutError";
  }
}

export type LayoutResult = {
  action: "created" | "unchanged" | "skipped";
  template?: "business-card" | "wedding";
};

type CopyName = "uk" | "en";

type Copy = {
  pageTitle: string;
  contact: string;
  heroTitle: string;
  heroText: string;
  areasTitle: string;
  areas: Array<{ title: string; text: string }>;
  servicesTitle: string;
  services: Array<{ title: string; text: string }>;
  aboutTitle: string;
  aboutText: string;
  contactTitle: string;
  contactText: string;
  footer: string;
};

const copyText: Record<CopyName, Copy> = {
  uk: {
    pageTitle: "Головна",
    contact: "Контакт",
    heroTitle: "Надійний партнер для вашого бізнесу",
    heroText: "Допомагаємо компанії тримати послуги, команду і звернення клієнтів в одному зрозумілому місці.",
    areasTitle: "Напрями роботи",
    areas: [
      { title: "Офіси", text: "Щоденний супровід команд, які працюють в одному просторі." },
      { title: "Магазини", text: "Зрозумілий сервіс для точок, де важлива швидка відповідь." },
      { title: "Склади", text: "Порядок у процесах, поставках і роботі зміни." },
      { title: "Виробництво", text: "Підтримка майданчиків, де не можна втрачати ритм." },
      { title: "Заклади", text: "Спокійний сервіс для місць із постійним потоком людей." },
      { title: "Громадські простори", text: "Рішення для локацій, які мають лишатися відкритими." },
    ],
    servicesTitle: "Послуги",
    services: [
      { title: "Консультація", text: "Розбираємо задачу і пропонуємо простий наступний крок." },
      { title: "Супровід", text: "Ведемо роботу від першої домовленості до запуску." },
      { title: "Підтримка", text: "Залишаємось на зв'язку після старту." },
      { title: "Звітність", text: "Показуємо, що зроблено, без зайвих документів." },
    ],
    aboutTitle: "Про компанію",
    aboutText: "Працюємо з компаніями, яким потрібен зрозумілий сервіс без зайвих кроків.",
    contactTitle: "Контакт",
    contactText: "Напишіть нам, і ми відповімо протягом робочого дня.",
    footer: "Сайт-візитка",
  },
  en: {
    pageTitle: "Home",
    contact: "Contact",
    heroTitle: "A reliable partner for your business",
    heroText: "We help a company keep its services, team, and customer requests in one clear place.",
    areasTitle: "Areas",
    areas: [
      { title: "Offices", text: "Day-to-day support for teams that share one workplace." },
      { title: "Shops", text: "A clear service for places where a fast reply matters." },
      { title: "Warehouses", text: "Order across deliveries, stock, and the working shift." },
      { title: "Production", text: "Support for sites that need to keep their pace." },
      { title: "Venues", text: "A calm service for places with a steady flow of people." },
      { title: "Public spaces", text: "A setup for locations that should stay open." },
    ],
    servicesTitle: "Services",
    services: [
      { title: "Consultation", text: "We look at the task and suggest a simple next step." },
      { title: "Delivery", text: "We stay with the work from the first agreement to launch." },
      { title: "Support", text: "We remain available after the start." },
      { title: "Reporting", text: "We show what was done, without extra paperwork." },
    ],
    aboutTitle: "About",
    aboutText: "We work with companies that want a clear service without extra steps.",
    contactTitle: "Contact",
    contactText: "Write to us and we will reply within the working day.",
    footer: "Business card site",
  },
};

function columns(items: Array<{ title: string; text: string }>): string {
  const cells = items.map((item) => `<!-- wp:column -->
<div class="wp-block-column"><!-- wp:heading {"level":3,"className":"solution-item-heading"} -->
<h3 class="wp-block-heading solution-item-heading">${item.title}</h3>
<!-- /wp:heading -->

<!-- wp:paragraph {"className":"solution-item-text"} -->
<p class="solution-item-text">${item.text}</p>
<!-- /wp:paragraph --></div>
<!-- /wp:column -->`).join("\n\n");
  return `<!-- wp:columns -->
<div class="wp-block-columns">${cells}</div>
<!-- /wp:columns -->`;
}

function chunk<T>(items: T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let index = 0; index < items.length; index += size) groups.push(items.slice(index, index + size));
  return groups;
}

export function businessCardHome(language: CopyName): string {
  const copy = copyText[language];
  const areas = chunk(copy.areas, 3).map(columns).join("\n\n");
  const services = columns(copy.services);
  return `<!-- wp:columns {"align":"full","className":"home-hero-section"} -->
<div class="wp-block-columns alignfull home-hero-section"><!-- wp:column {"width":"36%","className":"home-hero-text-column"} -->
<div class="wp-block-column home-hero-text-column" style="flex-basis:36%"><!-- wp:heading {"level":1} -->
<h1 class="wp-block-heading">${copy.heroTitle}</h1>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>${copy.heroText}</p>
<!-- /wp:paragraph -->

<!-- wp:buttons -->
<div class="wp-block-buttons"><!-- wp:button -->
<div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="#contact">${copy.contact}</a></div>
<!-- /wp:button --></div>
<!-- /wp:buttons --></div>
<!-- /wp:column -->

<!-- wp:column {"width":"64%","className":"home-hero-image-column"} -->
<div class="wp-block-column home-hero-image-column" style="flex-basis:64%"></div>
<!-- /wp:column --></div>
<!-- /wp:columns -->

<!-- wp:group {"align":"full","className":"section-charcoal section-padding","layout":{"type":"constrained"}} -->
<div class="wp-block-group alignfull section-charcoal section-padding"><!-- wp:heading -->
<h2 class="wp-block-heading solutions-intro-heading">${copy.areasTitle}</h2>
<!-- /wp:heading -->

${areas}</div>
<!-- /wp:group -->

<!-- wp:group {"align":"full","className":"section-light section-padding","layout":{"type":"constrained"}} -->
<div class="wp-block-group alignfull section-light section-padding"><!-- wp:heading -->
<h2 class="wp-block-heading">${copy.servicesTitle}</h2>
<!-- /wp:heading -->

${services}</div>
<!-- /wp:group -->

<!-- wp:group {"align":"full","className":"section-padding","layout":{"type":"constrained"}} -->
<div class="wp-block-group alignfull section-padding"><!-- wp:heading {"className":"about-company-heading"} -->
<h2 class="wp-block-heading about-company-heading">${copy.aboutTitle}</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>${copy.aboutText}</p>
<!-- /wp:paragraph --></div>
<!-- /wp:group -->

<!-- wp:group {"anchor":"contact","align":"full","className":"section-charcoal section-padding","layout":{"type":"constrained"}} -->
<div class="wp-block-group alignfull section-charcoal section-padding" id="contact"><!-- wp:heading {"level":3} -->
<h3 class="wp-block-heading">${copy.contactTitle}</h3>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>${copy.contactText}</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><a href="mailto:hello@example.com">hello@example.com</a></p>
<!-- /wp:paragraph --></div>
<!-- /wp:group -->`;
}

export function businessCardHeader(language: CopyName): string {
  const copy = copyText[language];
  return `<!-- wp:group {"tagName":"header","align":"full","className":"site-header-bar","layout":{"type":"flex","flexWrap":"nowrap","justifyContent":"space-between"}} -->
<header class="wp-block-group alignfull site-header-bar"><!-- wp:site-title {"level":0} /-->

<!-- wp:buttons {"className":"header-contact-buttons"} -->
<div class="wp-block-buttons header-contact-buttons"><!-- wp:button -->
<div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="#contact">${copy.contact}</a></div>
<!-- /wp:button --></div>
<!-- /wp:buttons --></header>
<!-- /wp:group -->
`;
}

export function businessCardFooter(language: CopyName): string {
  return `<!-- wp:group {"tagName":"footer","align":"full","className":"site-footer-area section-padding","layout":{"type":"constrained","contentSize":"1320px"}} -->
<footer class="wp-block-group alignfull site-footer-area section-padding"><!-- wp:paragraph -->
<p>${copyText[language].footer}</p>
<!-- /wp:paragraph --></footer>
<!-- /wp:group -->
`;
}

export function layoutScript(input: { label: string; marker: string; locale: string; pageTitle: string; theme?: string }): string {
  const dir = `"$HOME/public_html/${input.label}"`;
  const marker = shellQuote(input.marker);
  const locale = shellQuote(input.locale);
  const title = shellQuote(input.pageTitle);
  const home = shellQuote("/tmp/generator-home.html");
  const theme = input.theme ?? "business-card";
  const languageStep = input.locale === "en_US"
    ? `wp site switch-language en_US --path=${dir} >/dev/null`
    : `wp language core install ${locale} --activate --path=${dir} >/dev/null`;
  return [
    "set -eu",
    "command -v wp >/dev/null 2>&1 || { echo 'wp executable was not found' >&2; exit 1; }",
    `if ! wp core is-installed --path=${dir} >/dev/null 2>&1; then echo 'WordPress is not installed.' >&2; exit 1; fi`,
    `if ! wp theme is-installed twentytwentyfive --path=${dir} >/dev/null 2>&1; then wp theme install twentytwentyfive --path=${dir} >/dev/null; fi`,
    `wp theme activate ${theme} --path=${dir} >/dev/null`,
    languageStep,
    `current=$(wp option get generator_layout --path=${dir} 2>/dev/null || true)`,
    `if [ "$current" = ${marker} ]; then echo unchanged; exit 0; fi`,
    `if [ -z "$current" ]; then`,
    `  hello=$(wp post list --post_type=post --name=hello-world --field=ID --path=${dir})`,
    `  if [ -n "$hello" ]; then wp post delete "$hello" --force --path=${dir} >/dev/null; fi`,
    `  sample=$(wp post list --post_type=page --name=sample-page --field=ID --path=${dir})`,
    `  if [ -n "$sample" ]; then wp post delete "$sample" --force --path=${dir} >/dev/null; fi`,
    "fi",
    `existing=$(wp post list --post_type=page --name=home --field=ID --path=${dir})`,
    "if [ -z \"$existing\" ]; then",
    `  existing=$(wp post create ${home} --post_type=page --post_status=publish --post_name=home --post_title=${title} --path=${dir} --porcelain)`,
    "else",
    `  wp post update "$existing" ${home} --post_title=${title} --path=${dir} >/dev/null`,
    "fi",
    `wp option update show_on_front page --path=${dir} >/dev/null`,
    `wp option update page_on_front "$existing" --path=${dir} >/dev/null`,
    `wp rewrite structure '/%postname%/' --path=${dir} >/dev/null`,
    `wp rewrite flush --hard --path=${dir} >/dev/null`,
    `wp option update generator_layout ${marker} --path=${dir} >/dev/null`,
    "echo created",
  ].join("\n");
}

function clip(text: string): string {
  const oneLine = text.replaceAll(/\s+/g, " ").trim();
  return oneLine.length > 180 ? `${oneLine.slice(0, 180)}...` : oneLine;
}

function runWithInput(args: string[], input: Buffer | string, timeoutMs: number): Promise<SshOutcome> {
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

function tarDirectory(parent: string, folder: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn("tar", ["-cf", "-", "-C", parent, folder], { windowsHide: true });
    const chunks: Buffer[] = [];
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", () => reject(new LayoutError("tar executable was not found")));
    child.on("close", (code) => {
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new LayoutError(clip(stderr || "Theme archive failed")));
    });
  });
}

async function uploadThemeDirectory(ssh: SshInput, label: string, theme: "business-card" | "wedding", header: string, footer: string): Promise<void> {
  const temp = await mkdtemp(path.join(tmpdir(), `${theme}-`));
  try {
    const dest = path.join(temp, theme);
    await cp(path.resolve(themeRoot, "..", theme), dest, { recursive: true });
    await mkdir(path.join(dest, "parts"), { recursive: true });
    await writeFile(path.join(dest, "parts", "header.html"), header);
    await writeFile(path.join(dest, "parts", "footer.html"), footer);
    const archive = await tarDirectory(temp, theme);
    const remote = `mkdir -p "$HOME/public_html/${label}/wp-content/themes" && tar -xf - -C "$HOME/public_html/${label}/wp-content/themes"`;
    const outcome = await runWithInput(buildRemoteSshArgs(ssh, remote), archive, 60_000);
    if (outcome.error || outcome.exitCode !== 0) throw new LayoutError(clip(outcome.error || outcome.stderr || "Theme upload failed"));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function writeHomeFile(ssh: SshInput, html: string): Promise<void> {
  const outcome = await runWithInput(buildRemoteSshArgs(ssh, "cat > /tmp/generator-home.html"), html, 30_000);
  if (outcome.error || outcome.exitCode !== 0) throw new LayoutError(clip(outcome.error || outcome.stderr || "Home upload failed"));
}

export async function ensureLayout(input: {
  ssh: SshInput;
  hostname: string;
  template?: "business-card" | "wedding";
  language?: "uk" | "en" | "custom";
  locale?: string;
  run?: SshRunner;
  uploadTheme?: (header: string, footer: string) => Promise<void>;
  writeHome?: (html: string) => Promise<void>;
}): Promise<LayoutResult> {
  if (input.template !== "business-card" && input.template !== "wedding") return { action: "skipped" };
  const theme = input.template;
  const language = input.language ?? "uk";
  const locale = input.locale ?? (language === "en" ? "en_US" : "uk");
  if (language === "custom" && !input.locale) throw new LayoutError("A custom language needs a locale such as de_DE.");
  const copyLanguage: CopyName = language === "en" ? "en" : "uk";
  const marker = language === "custom" ? `${theme}:custom:${locale}` : `${theme}:${language}`;
  let label: string;
  try {
    label = documentRootLabel(input.hostname);
  } catch (error) {
    throw new LayoutError(error instanceof Error ? error.message : "The hostname is not a direct subdomain.");
  }
  const home = theme === "wedding" ? weddingHome(copyLanguage) : businessCardHome(copyLanguage);
  const header = theme === "wedding" ? weddingHeader() : businessCardHeader(copyLanguage);
  const footer = theme === "wedding" ? weddingFooter(copyLanguage) : businessCardFooter(copyLanguage);
  const pageTitle = theme === "wedding" ? weddingPageTitle(copyLanguage) : copyText[copyLanguage].pageTitle;
  await (input.uploadTheme ?? ((nextHeader, nextFooter) => uploadThemeDirectory(input.ssh, label, theme, nextHeader, nextFooter)))(header, footer);
  await (input.writeHome ?? ((html) => writeHomeFile(input.ssh, html)))(home);
  const outcome = await runRemoteCommand(input.ssh, layoutScript({
    label,
    marker,
    locale,
    pageTitle,
    theme,
  }), 180_000, input.run);
  if (outcome.error) throw new LayoutError(clip(outcome.error));
  const status = outcome.stdout.trim();
  if (outcome.exitCode !== 0 || (status !== "created" && status !== "unchanged")) {
    throw new LayoutError(clip(outcome.stderr || outcome.stdout || "Layout setup failed"));
  }
  return { action: status, template: theme };
}
