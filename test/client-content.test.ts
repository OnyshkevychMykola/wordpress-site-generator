import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import {
  buildContentArchive,
  ensureClientContent,
  listContentPayload,
  remoteProvisionCommand,
} from "../src/client-content.js";
import { DocumentRootError, resolveDocumentRoot } from "../src/document-root.js";

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client-website");
const contentScript = path.join(source, "setup", "content.sh");

test("resolves the main domain and a subdomain document root", () => {
  assert.equal(resolveDocumentRoot("developsnow.com", "public_html"), "public_html");
  assert.equal(resolveDocumentRoot("shop.developsnow.com"), "public_html/shop");
  assert.equal(resolveDocumentRoot("shop.developsnow.com", "public_html/shop"), "public_html/shop");
  assert.throws(() => resolveDocumentRoot("developsnow.com"), DocumentRootError);
  assert.throws(() => resolveDocumentRoot("developsnow.com", "public_html/../secret"), DocumentRootError);
});

test("content script updates pages and does not install WordPress or users", () => {
  const script = readFileSync(contentScript, "utf8");
  assert.match(script, /wp plugin install/);
  assert.match(script, /wp post update/);
  assert.match(script, /wp post list --post_type=page --name=/);
  assert.doesNotMatch(script, /wp core install/);
  assert.doesNotMatch(script, /wp config create/);
  assert.doesNotMatch(script, /wp user create/);
  assert.doesNotMatch(script, /wp media import/);
});

test("payload contains the theme, pages, and setup scripts", () => {
  const files = listContentPayload(source);
  assert.ok(files.includes("content.sh"));
  assert.ok(files.includes("job-translations.php"));
  assert.ok(files.includes("translate-en.php"));
  assert.ok(files.includes("content/home.html"));
  assert.ok(files.includes("client-theme/style.css"));
  assert.equal(files.some((file) => file.includes("migration")), false);
  assert.ok(files.includes("client-theme/assets/images/brand/logo.png"));
  assert.equal(files.some((file) => file.startsWith("images/")), false);
  assert.equal(files.some((file) => file.startsWith("client-theme/assets/images/sources/")), false);
});

test("archive stores theme, pages, and scripts at the payload root", async () => {
  const archive = await buildContentArchive(source);
  const listed = await new Promise<string>((resolve, reject) => {
    const child = spawn("tar", ["-tf", "-"], { windowsHide: true });
    let stdout = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.on("error", () => reject(new Error("tar executable was not found")));
    child.on("close", (code) => (code === 0 ? resolve(stdout) : reject(new Error(stdout))));
    child.stdin.end(archive);
  });
  const names = listed.split(/\r?\n/).map((line) => line.replaceAll("\\", "/").replace(/^\.\//, ""));
  assert.ok(names.includes("content.sh"));
  assert.ok(names.includes("content/home.html"));
  assert.ok(names.includes("client-theme/style.css"));
  assert.ok(names.includes("job-translations.php"));
  assert.equal(names.some((name) => name.includes("migration")), false);
});

test("remote command targets the document root and leaves the install alone", async () => {
  const apex = remoteProvisionCommand("public_html");
  const shop = remoteProvisionCommand("public_html/shop");
  assert.match(apex, /\$HOME\/public_html\/wp-content\/themes\/client-theme/);
  assert.equal(apex.includes("public_html/public_html"), false);
  assert.match(shop, /\$HOME\/public_html\/shop\/wp-content\/themes\/client-theme/);
  assert.equal(apex.includes("wp core install"), false);
  assert.match(apex, /client-theme\/assets\/images\/brand\/logo\.png/);
  let command = "";
  const result = await ensureClientContent({
    ssh: { host: "server.example", port: "22", username: "hhqsi195", keyPath: "C:/keys/id" },
    hostname: "developsnow.com",
    documentRoot: "public_html",
    source,
    archive: async () => Buffer.from("tar"),
    upload: async (archive, remote) => {
      command = remote;
      assert.equal(archive.toString(), "tar");
      return { exitCode: 0, stdout: "applied\n", stderr: "" };
    },
  });
  assert.equal(result.action, "applied");
  assert.match(command, /\$HOME\/public_html\/wp-content/);
});
