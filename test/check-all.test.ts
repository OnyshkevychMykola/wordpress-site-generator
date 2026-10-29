import assert from "node:assert/strict";
import test from "node:test";
import { checksExitCode, formatCheckLine } from "../src/check-all.js";

test("formats one line per service", () => {
  assert.equal(formatCheckLine({ service: "Cloudflare", status: "ok" }), "Cloudflare ok");
  assert.equal(
    formatCheckLine({ service: "cPanel", status: "fail", reason: "cPanel rejected the token" }),
    "cPanel fail  cPanel rejected the token",
  );
});

test("exits 0 only when every check passes", () => {
  assert.equal(checksExitCode([
    { service: "Cloudflare", status: "ok" },
    { service: "cPanel", status: "ok" },
    { service: "SSH", status: "ok" },
  ]), 0);
  assert.equal(checksExitCode([
    { service: "Cloudflare", status: "ok" },
    { service: "cPanel", status: "fail", reason: "down" },
    { service: "SSH", status: "ok" },
  ]), 1);
});
