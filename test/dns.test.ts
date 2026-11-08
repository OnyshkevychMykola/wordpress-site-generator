import assert from "node:assert/strict";
import test from "node:test";
import { planDnsChange, upsertARecord, zoneCandidates, type FetchLike } from "../src/dns.js";

const token = "cf-token-value";
const hostname = "demo.example.com";
const ipv4 = "203.0.113.10";

test("walks hostname suffixes from longest to shortest", () => {
  assert.deepEqual(zoneCandidates("demo.example.com"), ["demo.example.com", "example.com", "com"]);
});

test("plans create, update, unchanged, and conflicts", () => {
  assert.deepEqual(planDnsChange({ aRecords: [], cnameCount: 0, ipv4 }), { action: "create" });
  assert.deepEqual(planDnsChange({
    aRecords: [{ id: "rec1", content: ipv4 }],
    cnameCount: 0,
    ipv4,
  }), { action: "unchanged" });
  assert.deepEqual(planDnsChange({
    aRecords: [{ id: "rec1", content: "198.51.100.20" }],
    cnameCount: 0,
    ipv4,
  }), { action: "update", id: "rec1" });
  assert.equal(planDnsChange({
    aRecords: [{ id: "rec1", content: ipv4 }, { id: "rec2", content: ipv4 }],
    cnameCount: 0,
    ipv4,
  }).action, "fail");
  assert.equal(planDnsChange({
    aRecords: [{ id: "rec1", content: ipv4 }],
    cnameCount: 1,
    ipv4,
  }).action, "fail");
});

test("creates a DNS-only A record in the longest matching zone", async () => {
  const calls: Array<{ url: string; method: string; body?: string; authorization?: string }> = [];
  const result = await upsertARecord({
    token,
    hostname,
    ipv4,
    fetchImpl: mockFetch(calls, { aRecords: [], cnameRecords: [] }),
  });

  assert.deepEqual(result, { action: "created", hostname, ipv4 });
  const zoneNames = calls
    .filter((call) => new URL(call.url).pathname === "/client/v4/zones")
    .map((call) => new URL(call.url).searchParams.get("name"));
  assert.deepEqual(zoneNames, ["demo.example.com", "example.com"]);
  const post = calls.find((call) => call.method === "POST");
  assert.equal(post?.authorization, "Bearer cf-token-value");
  assert.deepEqual(JSON.parse(post?.body ?? ""), {
    type: "A",
    name: hostname,
    content: ipv4,
    ttl: 1,
    proxied: false,
  });
});

test("leaves a matching A record unchanged", async () => {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const result = await upsertARecord({
    token,
    hostname,
    ipv4,
    fetchImpl: mockFetch(calls, { aRecords: [{ id: "rec1", content: ipv4 }] }),
  });

  assert.equal(result.action, "unchanged");
  assert.equal(calls.some((call) => call.method === "POST" || call.method === "PATCH"), false);
});

test("does not replace an occupied name when onExisting is skip", async () => {
  const calls: Array<{ url: string; method: string; body?: string; authorization?: string }> = [];
  await assert.rejects(() => upsertARecord({
    token,
    hostname,
    ipv4,
    onExisting: "skip",
    fetchImpl: mockFetch(calls, { aRecords: [{ id: "rec1", content: "198.51.100.20" }] }),
  }), /already uses/);
  assert.equal(calls.some((call) => call.method === "POST" || call.method === "PATCH"), false);
  assert.equal(planDnsChange({
    aRecords: [],
    cnameCount: 0,
    ipv4,
    onExisting: "skip",
  }).action, "create");
});

test("patches only the IP when the A record differs", async () => {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const result = await upsertARecord({
    token,
    hostname,
    ipv4,
    fetchImpl: mockFetch(calls, { aRecords: [{ id: "rec1", content: "198.51.100.20" }] }),
  });

  assert.equal(result.action, "updated");
  const patch = calls.find((call) => call.method === "PATCH");
  assert.equal(patch?.url, "https://api.cloudflare.com/client/v4/zones/zone1/dns_records/rec1");
  assert.equal(patch?.body, JSON.stringify({ content: ipv4 }));
});

test("does not write when a CNAME already uses the name", async () => {
  const calls: Array<{ url: string; method: string; body?: string; authorization?: string }> = [];
  await assert.rejects(() => upsertARecord({
    token,
    hostname,
    ipv4,
    fetchImpl: mockFetch(calls, { cnameRecords: [{ id: "cname1", content: "target.example.com" }] }),
  }), /CNAME/);
  assert.equal(calls.some((call) => call.method === "POST" || call.method === "PATCH"), false);
});

function mockFetch(
  calls: Array<{ url: string; method: string; body?: string; authorization?: string }>,
  records: { aRecords?: Array<{ id: string; content: string; proxied?: boolean }>; cnameRecords?: Array<{ id: string; content: string }> },
): FetchLike {
  return async (input, init) => {
    calls.push({
      url: input,
      method: init?.method ?? "GET",
      body: init?.body,
      authorization: init?.headers?.Authorization,
    });
    const url = new URL(input);
    if (url.pathname === "/client/v4/zones") {
      const name = url.searchParams.get("name");
      const result = name === "example.com" ? [{ id: "zone1", name }] : [];
      return { status: 200, json: async () => ({ success: true, result }) };
    }
    if (url.pathname === "/client/v4/zones/zone1/dns_records" && (init?.method ?? "GET") === "GET") {
      const result = url.searchParams.get("type") === "CNAME" ? records.cnameRecords ?? [] : records.aRecords ?? [];
      return { status: 200, json: async () => ({ success: true, result }) };
    }
    return { status: 200, json: async () => ({ success: true, result: { id: "new" } }) };
  };
}

test("creates a proxied record when proxied is true", async () => {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  await upsertARecord({ token, hostname, ipv4, proxied: true, fetchImpl: mockFetch(calls, { aRecords: [], cnameRecords: [] }) });
  const post = calls.find((call) => call.method === "POST");
  assert.equal(JSON.parse(post?.body ?? "").proxied, true);
});

test("turns the proxy on for a record with the right address", async () => {
  assert.deepEqual(planDnsChange({
    aRecords: [{ id: "rec1", content: ipv4, proxied: false }],
    cnameCount: 0,
    ipv4,
    proxied: true,
  }), { action: "update", id: "rec1" });
  assert.deepEqual(planDnsChange({
    aRecords: [{ id: "rec1", content: ipv4, proxied: true }],
    cnameCount: 0,
    ipv4,
    proxied: true,
  }), { action: "unchanged" });
  assert.deepEqual(planDnsChange({
    aRecords: [{ id: "rec1", content: ipv4, proxied: false }],
    cnameCount: 0,
    ipv4,
    proxied: true,
    onExisting: "skip",
  }), { action: "unchanged" });
  assert.deepEqual(planDnsChange({
    aRecords: [{ id: "rec1", content: ipv4, proxied: false }],
    cnameCount: 0,
    ipv4,
  }), { action: "unchanged" });

  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const result = await upsertARecord({
    token,
    hostname,
    ipv4,
    proxied: true,
    fetchImpl: mockFetch(calls, { aRecords: [{ id: "rec1", content: ipv4, proxied: false }] }),
  });
  assert.equal(result.action, "updated");
  const patch = calls.find((call) => call.method === "PATCH");
  assert.equal(patch?.body, JSON.stringify({ content: ipv4, proxied: true }));
});
