import assert from "node:assert/strict";
import test from "node:test";
import { parseSiteFile, SiteFileError } from "../src/site-file.js";

test("reads hostname and ipv4 and ignores later fields", () => {
  const site = parseSiteFile(`
site:
  hostname: demo.example.com
  ipv4: 203.0.113.10
  title: Later
`);
  assert.deepEqual(site, { hostname: "demo.example.com", ipv4: "203.0.113.10", onExisting: "update" });
});

test("rejects a missing address", () => {
  assert.throws(() => parseSiteFile("site:\n  hostname: demo.example.com\n"), SiteFileError);
});

test("reads onExisting skip", () => {
  const site = parseSiteFile(`
site:
  hostname: demo.example.com
  ipv4: 203.0.113.10
  onExisting: skip
`);
  assert.equal(site.onExisting, "skip");
});

test("rejects an unknown onExisting value", () => {
  assert.throws(() => parseSiteFile(`
site:
  hostname: demo.example.com
  ipv4: 203.0.113.10
  onExisting: add
`), SiteFileError);
});

test("rejects an IPv4 address used as the hostname", () => {
  assert.throws(
    () => parseSiteFile("site:\n  hostname: 203.0.113.10\n  ipv4: 203.0.113.10\n"),
    SiteFileError,
  );
});
