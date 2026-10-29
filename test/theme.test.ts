import assert from "node:assert/strict";
import test from "node:test";
import { ensureTheme, themeInstallScript } from "../src/theme.js";

test("installs kadence only when it is not already active", () => {
  const script = themeInstallScript({ label: "shop", theme: "kadence" });
  assert.match(script, /\$HOME\/public_html\/shop/);
  assert.match(script, /WordPress is not installed/);
  assert.match(script, /wp theme list --path="\$HOME\/public_html\/shop" --status=active --field=name/);
  assert.match(script, /\[ "\$active" = 'kadence' \]/);
  assert.match(script, /echo unchanged/);
  assert.match(script, /wp theme is-installed 'kadence'/);
  assert.match(script, /wp theme activate 'kadence'/);
  assert.match(script, /wp theme install 'kadence' --activate/);
  assert.match(script, /echo created/);
  assert.doesNotMatch(script, /plugin/);
});

test("reports an active theme as unchanged", async () => {
  const result = await ensureTheme({
    ...themeInput,
    run: async () => ({ exitCode: 0, stdout: "unchanged\n", stderr: "" }),
  });
  assert.equal(result.action, "unchanged");
  assert.equal(result.theme, "kadence");
});

test("returns created after the theme is installed", async () => {
  let remoteCommand = "";
  const result = await ensureTheme({
    ...themeInput,
    run: async (args) => {
      remoteCommand = args.at(-1) ?? "";
      return { exitCode: 0, stdout: "created\n", stderr: "" };
    },
  });
  assert.equal(result.action, "created");
  assert.match(remoteCommand, /wp theme install 'kadence' --activate/);
});

test("surfaces a remote theme failure", async () => {
  await assert.rejects(() => ensureTheme({
    ...themeInput,
    run: async () => ({ exitCode: 1, stdout: "", stderr: "theme download failed" }),
  }), /theme download failed/);
});

const themeInput = {
  ssh: { host: "server.example", port: "21098", username: "hhqsi195", keyPath: "C:/keys/id" },
  hostname: "shop.developsnow.com",
};
