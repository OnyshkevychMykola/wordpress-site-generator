import assert from "node:assert/strict";
import test from "node:test";
import { buildSshArgs, checkSsh, parseSshResult } from "../src/checks/ssh.js";

test("builds ssh arguments without a shell string", () => {
  assert.deepEqual(buildSshArgs({
    keyPath: "C:\\keys\\id_ed25519",
    port: "22",
    username: "user",
    host: "server123.hostiq.ua",
  }), [
    "-i", "C:\\keys\\id_ed25519",
    "-p", "22",
    "-o", "BatchMode=yes",
    "-o", "StrictHostKeyChecking=accept-new",
    "-o", "ConnectTimeout=10",
    "user@server123.hostiq.ua",
    "printf",
    "ok",
  ]);
});

test("passes only when ssh prints ok", () => {
  assert.equal(parseSshResult(0, "ok\n").status, "ok");
  assert.equal(parseSshResult(1, "ok").status, "fail");
  assert.equal(parseSshResult(0, "no").status, "fail");
});

test("a missing key file does not spawn ssh", async () => {
  let called = false;
  const result = await checkSsh({
    keyPath: "C:\\keys\\missing-id",
    port: "22",
    username: "user",
    host: "server123.hostiq.ua",
  }, () => {
    called = true;
    throw new Error("spawn");
  });

  assert.equal(called, false);
  assert.equal(result.status, "fail");
  assert.equal(result.reason, "Private key file was not found");
});
