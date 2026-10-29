import assert from "node:assert/strict";
import test from "node:test";
import { documentRootLabel, ensureWordPress, shellQuote, wordpressEnvKey, wordpressInstallScript } from "../src/wordpress.js";

test("quotes remote shell values and targets the subdomain directory", () => {
  assert.equal(shellQuote("a'b"), "'a'\\''b'");
  assert.equal(documentRootLabel("shop.developsnow.com"), "shop");
  assert.equal(wordpressEnvKey("shop.developsnow.com", "ADMIN_PASSWORD"), "WP_SHOP_DEVELOPSNOW_COM_ADMIN_PASSWORD");
  const script = wordpressInstallScript({
    label: "shop",
    database: "hhqsi195_shop",
    databaseUser: "hhqsi195_shop",
    databasePassword: "db'secret",
    adminUser: "admin",
    adminPassword: "admin-secret",
    adminEmail: "admin@shop.developsnow.com",
    url: "http://shop.developsnow.com",
    title: "shop.developsnow.com",
  });
  assert.match(script, /\$HOME\/public_html\/shop/);
  assert.match(script, /echo unchanged/);
  assert.match(script, /echo created/);
  assert.match(script, /--dbpass='db'\\''secret'/);
  assert.doesNotMatch(script, /--force/);
  assert.match(script, /cgi-bin\|index\.html\|\.htaccess\|\.user\.ini\|php\.ini\|\.well-known/);
  assert.match(script, /rm -f "\$HOME\/public_html\/shop"\/index\.html/);
  assert.doesNotMatch(script, /rm -rf/);
});

test("reports an existing WordPress install without returning a new password", async () => {
  const result = await ensureWordPress({
    ...installInput,
    adminPassword: "already-saved",
    run: async () => ({ exitCode: 0, stdout: "unchanged\n", stderr: "" }),
  });
  assert.equal(result.action, "unchanged");
  assert.equal(result.adminPassword, undefined);
  assert.equal(result.url, "http://shop.developsnow.com");
});

test("returns the admin password only after a new install", async () => {
  let remoteCommand = "";
  const result = await ensureWordPress({
    ...installInput,
    passwordGenerator: () => "new-admin-password",
    run: async (args) => {
      remoteCommand = args.at(-1) ?? "";
      return { exitCode: 0, stdout: "created\n", stderr: "Downloading WordPress" };
    },
  });
  assert.equal(result.action, "created");
  assert.equal(result.adminPassword, "new-admin-password");
  assert.match(remoteCommand, /--admin_password='new-admin-password'/);
  assert.equal(argsIncludePasswordInStatus(remoteCommand), false);
});

test("hides the database password when install fails", async () => {
  await assert.rejects(() => ensureWordPress({
    ...installInput,
    databasePassword: "db-secret",
    run: async () => ({ exitCode: 1, stdout: "", stderr: "failed for db-secret" }),
  }), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /\[redacted\]/);
    assert.doesNotMatch(error.message, /db-secret/);
    return true;
  });
});

const installInput = {
  ssh: { host: "server.example", port: "21098", username: "hhqsi195", keyPath: "C:/keys/id" },
  hostname: "shop.developsnow.com",
  database: "hhqsi195_shop",
  databaseUser: "hhqsi195_shop",
  databasePassword: "db-secret",
};

function argsIncludePasswordInStatus(script: string): boolean {
  return script.split("\n").some((line) => line.startsWith("echo ") && line.includes("new-admin-password"));
}
