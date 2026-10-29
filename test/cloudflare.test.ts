import assert from "node:assert/strict";
import test from "node:test";
import { checkCloudflare, parseCloudflareVerify } from "../src/checks/cloudflare.js";

test("an active token passes", () => {
  assert.deepEqual(parseCloudflareVerify(200, { success: true, result: { status: "active" } }), {
    service: "Cloudflare",
    status: "ok",
  });
});

test("success false fails", () => {
  const result = parseCloudflareVerify(200, { success: false, result: { status: "active" } });
  assert.equal(result.status, "fail");
  assert.equal(result.service, "Cloudflare");
});

test("a non-active status fails", () => {
  const result = parseCloudflareVerify(200, { success: true, result: { status: "disabled" } });
  assert.equal(result.status, "fail");
});

test("an empty token does not call fetch", async () => {
  let called = false;
  const result = await checkCloudflare("   ", async () => {
    called = true;
    throw new Error("network");
  });

  assert.equal(called, false);
  assert.equal(result.status, "fail");
  assert.equal(result.reason, "CLOUDFLARE_API_TOKEN is empty");
});
