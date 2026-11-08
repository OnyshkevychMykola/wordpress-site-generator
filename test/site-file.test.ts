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

test("reads a client content source and document root", () => {
  const site = parseSiteFile(`
site:
  hostname: developsnow.com
  ipv4: 45.94.159.104
  documentRoot: public_html
  content: client
  source: ../client-website
`);
  assert.equal(site.content, "client");
  assert.equal(site.source, "../client-website");
  assert.equal(site.documentRoot, "public_html");
  assert.equal(site.template, undefined);
});

test("rejects client content without a source and content mixed with a template", () => {
  assert.throws(() => parseSiteFile(`
site:
  hostname: developsnow.com
  ipv4: 45.94.159.104
  content: client
`), SiteFileError);
  assert.throws(() => parseSiteFile(`
site:
  hostname: shop.example.com
  ipv4: 203.0.113.10
  template: wedding
  content: client
  source: ../client-website
`), SiteFileError);
  assert.throws(() => parseSiteFile(`
site:
  hostname: developsnow.com
  ipv4: 45.94.159.104
  documentRoot: public_html/../secret
  content: client
  source: ../client-website
`), SiteFileError);
});

test("reads proxied and www for the main domain", () => {
  const site = parseSiteFile(`
site:
  hostname: developsnow.com
  ipv4: 45.94.159.104
  documentRoot: public_html
  content: client
  source: ../client-website
  proxied: true
  www: true
`);
  assert.equal(site.proxied, true);
  assert.equal(site.www, true);
});

test("rejects www on a subdomain and non-boolean flags", () => {
  assert.throws(() => parseSiteFile(`
site:
  hostname: shop.example.com
  ipv4: 203.0.113.10
  www: true
`), SiteFileError);
  assert.throws(() => parseSiteFile(`
site:
  hostname: shop.example.com
  ipv4: 203.0.113.10
  proxied: yes please
`), SiteFileError);
});
