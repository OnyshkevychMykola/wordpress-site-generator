import assert from "node:assert/strict";
import test from "node:test";
import { businessCardHome, ensureLayout, layoutScript } from "../src/layout.js";
import { parseSiteFile, SiteFileError } from "../src/site-file.js";
import { runSiteSteps, siteStepPlan, type SiteSteps } from "../src/site-run.js";
import { weddingHome } from "../src/wedding.js";

const baseYaml = "site:\n  hostname: shop.developsnow.com\n  ipv4: 45.94.159.104\n";

test("uk and en home pages use different copy", () => {
  const uk = businessCardHome("uk");
  const en = businessCardHome("en");
  assert.match(uk, /Надійний партнер для вашого бізнесу/);
  assert.match(en, /A reliable partner for your business/);
  assert.doesNotMatch(uk, /A reliable partner for your business/);
  assert.doesNotMatch(en, /Надійний партнер для вашого бізнесу/);
  for (const html of [uk, en]) {
    assert.doesNotMatch(html, /contact-form-7|\[jobs|Kariéra/);
  }
});

test("reads a business card language and requires a custom locale", () => {
  assert.deepEqual(parseSiteFile(`${baseYaml}  template: business-card\n  language: uk\n`), {
    hostname: "shop.developsnow.com",
    ipv4: "45.94.159.104",
    onExisting: "update",
    template: "business-card",
    language: "uk",
    locale: "uk",
  });
  assert.equal(parseSiteFile(`${baseYaml}  template: business-card\n  language: en\n`).locale, "en_US");
  assert.equal(parseSiteFile(`${baseYaml}  template: business-card\n  language: custom\n  locale: de_DE\n`).locale, "de_DE");
  assert.throws(() => parseSiteFile(`${baseYaml}  template: business-card\n  language: custom\n`), SiteFileError);
});

test("leaves the home page alone when the layout marker already matches", () => {
  const script = layoutScript({
    label: "shop",
    marker: "business-card:uk",
    locale: "uk",
    pageTitle: "Головна",
  });
  assert.ok(script.indexOf("echo unchanged") < script.indexOf("wp post create"));
  assert.match(script, /generator_layout/);
  assert.doesNotMatch(script, /start_autossl|siteurl/);
});

test("does not rewrite an existing layout for the same language", async () => {
  let remote = "";
  const result = await ensureLayout({
    ...layoutInput,
    language: "uk",
    locale: "uk",
    uploadTheme: async () => {},
    writeHome: async () => {},
    run: async (args) => {
      remote = args.at(-1) ?? "";
      return { exitCode: 0, stdout: "unchanged\n", stderr: "" };
    },
  });
  assert.equal(result.action, "unchanged");
  assert.match(remote, /business-card:uk/);
});

test("rewrites the home page when the language changes", async () => {
  let home = "";
  let remote = "";
  const result = await ensureLayout({
    ...layoutInput,
    language: "en",
    locale: "en_US",
    uploadTheme: async () => {},
    writeHome: async (html) => {
      home = html;
    },
    run: async (args) => {
      remote = args.at(-1) ?? "";
      return { exitCode: 0, stdout: "created\n", stderr: "" };
    },
  });
  assert.equal(result.action, "created");
  assert.match(home, /A reliable partner for your business/);
  assert.match(remote, /business-card:en/);
  assert.match(remote, /wp post update/);
});

test("skips layout work when the site has no template", async () => {
  let called = false;
  const result = await ensureLayout({
    ...layoutInput,
    template: undefined,
    run: async () => {
      called = true;
      return { exitCode: 0, stdout: "", stderr: "" };
    },
  });
  assert.equal(result.action, "skipped");
  assert.equal(called, false);
});

test("builds a wedding invitation in uk and en", () => {
  const uk = weddingHome("uk");
  const en = weddingHome("en");
  assert.match(uk, /Олена/);
  assert.match(uk, /Андрій/);
  assert.match(en, /Olena/);
  assert.doesNotMatch(uk, /Olena|Микола|Діана/);
  assert.equal(parseSiteFile(`${baseYaml}  template: wedding\n  language: uk\n`).template, "wedding");
  assert.equal(siteStepPlan({ template: "wedding" }).runTheme, false);
  assert.equal(siteStepPlan({ template: "wedding" }).runContent, false);
});

test("runs layout after the theme step and skips Kadence for a chosen template", async () => {
  assert.equal(siteStepPlan({ template: "business-card" }).runTheme, false);
  assert.equal(siteStepPlan({ template: "business-card" }).runContent, false);
  assert.equal(siteStepPlan().runTheme, true);
  assert.equal(siteStepPlan().runLayout, true);
  assert.equal(siteStepPlan().runContent, false);
  assert.equal(siteStepPlan({ content: "client" }).runTheme, false);
  assert.equal(siteStepPlan({ content: "client" }).runLayout, false);
  assert.equal(siteStepPlan({ content: "client" }).runContent, true);
  const ran: string[] = [];
  const code = await runSiteSteps(recordingSteps(ran));
  assert.equal(code, 0);
  assert.deepEqual(ran, ["dns", "subdomain", "database", "wordpress", "theme", "layout", "content", "https"]);
  assert.ok(ran.indexOf("layout") < ran.indexOf("content"));
  assert.ok(ran.indexOf("content") < ran.indexOf("https"));
});

const layoutInput = {
  ssh: { host: "server.example", port: "21098", username: "hhqsi195", keyPath: "C:/keys/id" },
  hostname: "shop.developsnow.com",
  template: "business-card" as const,
};

function recordingSteps(ran: string[]): SiteSteps {
  const step = (name: keyof SiteSteps) => async () => {
    ran.push(name);
    return 0;
  };
  return {
    dns: step("dns"),
    subdomain: step("subdomain"),
    database: step("database"),
    wordpress: step("wordpress"),
    theme: step("theme"),
    layout: step("layout"),
    content: step("content"),
    https: step("https"),
  };
}
