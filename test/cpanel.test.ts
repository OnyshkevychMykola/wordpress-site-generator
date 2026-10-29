import assert from "node:assert/strict";
import test from "node:test";
import { checkCpanel, parseCpanelResponse } from "../src/checks/cpanel.js";

const settings = {
  host: "server123.hostiq.ua",
  port: "2083",
  username: "user",
  token: "cp-token-value",
};

test("top-level status 1 passes", () => {
  assert.deepEqual(parseCpanelResponse(200, { status: 1 }), {
    service: "cPanel",
    status: "ok",
  });
});

test("nested UAPI status 1 passes", () => {
  assert.equal(parseCpanelResponse(200, { result: { status: 1 } }).status, "ok");
});

test("a numeric string status passes", () => {
  assert.equal(parseCpanelResponse(200, { status: "1" }).status, "ok");
  assert.equal(parseCpanelResponse(200, { result: { status: "1" } }).status, "ok");
});

test("API status 0 reports the cPanel error", () => {
  const result = parseCpanelResponse(200, { status: 0, errors: ["Access denied"] });
  assert.equal(result.status, "fail");
  assert.equal(result.reason, "cPanel API error: Access denied");
});

test("a non-JSON body is not reported as a rejected token", () => {
  assert.equal(parseCpanelResponse(200, null).reason, "cPanel did not return JSON");
});

test("an HTTP error includes the status code", () => {
  assert.equal(parseCpanelResponse(401, { status: 1 }).reason, "cPanel HTTP error: 401");
});

test("list_domains is called with the cpanel token header", async () => {
  let url = "";
  let method = "";
  let authorization = "";
  let accept = "";
  const result = await checkCpanel(settings, async (input, init) => {
    url = input;
    method = init?.method ?? "";
    authorization = init?.headers?.Authorization ?? "";
    accept = init?.headers?.Accept ?? "";
    return { status: 200, json: async () => ({ status: 1 }) };
  });

  assert.equal(result.status, "ok");
  assert.equal(url, "https://server123.hostiq.ua:2083/execute/DomainInfo/list_domains");
  assert.equal(method, "GET");
  assert.equal(authorization, "cpanel user:cp-token-value");
  assert.equal(accept, "application/json");
});

test("incomplete settings do not call fetch", async () => {
  let called = false;
  const result = await checkCpanel({ ...settings, token: " " }, async () => {
    called = true;
    throw new Error("network");
  });

  assert.equal(called, false);
  assert.equal(result.status, "fail");
});
