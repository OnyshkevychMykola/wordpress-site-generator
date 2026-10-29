import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { isHost, isPort, isPrivateKeyFile, isToken, isUsername } from "../src/validate.js";

test("accepts a hostname or IPv4 address", () => {
  assert.equal(isHost("server123.hostiq.ua"), true);
  assert.equal(isHost("203.0.113.10"), true);
  assert.equal(isHost("https://server123.hostiq.ua"), false);
  assert.equal(isHost("server123.hostiq.ua:2083"), false);
  assert.equal(isHost("server123.hostiq.ua/path"), false);
  assert.equal(isHost("server 123"), false);
  assert.equal(isHost("server..hostiq.ua"), false);
});

test("accepts ports from 1 to 65535", () => {
  assert.equal(isPort("1"), true);
  assert.equal(isPort("2083"), true);
  assert.equal(isPort("65535"), true);
  assert.equal(isPort("0"), false);
  assert.equal(isPort("65536"), false);
  assert.equal(isPort("22abc"), false);
});

test("tokens and usernames must be non-empty", () => {
  assert.equal(isToken("  secret  "), true);
  assert.equal(isToken("   "), false);
  assert.equal(isUsername("cpuser"), true);
  assert.equal(isUsername("  "), false);
  assert.equal(isUsername("user:name"), false);
  assert.equal(isUsername("user\nname"), false);
});

test("private key path must be an existing file", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "wp-key-"));
  const keyPath = path.join(directory, "id_ed25519");
  writeFileSync(keyPath, "key");

  assert.equal(isPrivateKeyFile(keyPath), true);
  assert.equal(isPrivateKeyFile(path.join(directory, "missing")), false);
  assert.equal(isPrivateKeyFile("~/id_ed25519"), false);
});
