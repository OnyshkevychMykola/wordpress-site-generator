import assert from "node:assert/strict";
import test from "node:test";
import { parse } from "dotenv";
import { maskSecret, renderEnv } from "../src/env-file.js";
import { sampleSettings } from "./settings.js";

test("quotes managed values so dotenv reads them back", () => {
  const rendered = renderEnv("", sampleSettings({
    CPANEL_HOST: "server 1.hostiq.ua",
    CLOUDFLARE_API_TOKEN: "ab\"cd",
  }));

  const parsed = parse(rendered);
  assert.equal(parsed.CPANEL_HOST, "server 1.hostiq.ua");
  assert.equal(parsed.CLOUDFLARE_API_TOKEN, "ab\"cd");
  assert.match(rendered, /CLOUDFLARE_API_TOKEN='ab"cd'/);
});

test("replaces a managed key once and preserves unrelated lines", () => {
  const existing = [
    "# keep",
    "OTHER=1",
    "CPANEL_PORT=1",
    "CPANEL_PORT=2",
  ].join("\n");

  const rendered = renderEnv(existing, sampleSettings({ CPANEL_PORT: "2083" }));
  const portLines = rendered.split("\n").filter((line) => line.startsWith("CPANEL_PORT="));

  assert.deepEqual(portLines, ["CPANEL_PORT='2083'"]);
  assert.match(rendered, /^# keep$/m);
  assert.match(rendered, /^OTHER=1$/m);
});

test("masks secrets", () => {
  assert.equal(maskSecret("abcdefgh"), "********efgh");
  assert.equal(maskSecret("short"), "********");
});
