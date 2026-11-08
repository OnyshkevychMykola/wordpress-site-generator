import assert from "node:assert/strict";
import test from "node:test";
import { removeDatabase } from "../src/database.js";
import { assertDestroyable, DestroyError, destroySite, removeFilesScript, removeSiteFiles } from "../src/destroy.js";
import { deleteARecord, planDnsRemoval } from "../src/dns.js";
import { removeEnvKeys } from "../src/env-file.js";
import { planSubdomainRemoval } from "../src/subdomain.js";
import type { FetchLike } from "../src/checks/cloudflare.js";
import type { SshRunner } from "../src/checks/ssh.js";

const hostname = "shop.developsnow.com";
const ipv4 = "45.94.159.104";

test("removes one matching A record and refuses a different address", () => {
  assert.deepEqual(planDnsRemoval({
    aRecords: [{ id: "rec1", content: ipv4 }],
    cnameCount: 0,
    ipv4,
  }), { action: "remove", id: "rec1" });
  assert.equal(planDnsRemoval({ aRecords: [], cnameCount: 0, ipv4 }).action, "unchanged");
  const other = planDnsRemoval({
    aRecords: [{ id: "rec1", content: "198.51.100.20" }],
    cnameCount: 0,
    ipv4,
  });
  assert.equal(other.action, "fail");
  assert.equal(planDnsRemoval({
    aRecords: [{ id: "rec1", content: ipv4 }, { id: "rec2", content: ipv4 }],
    cnameCount: 0,
    ipv4,
  }).action, "fail");
});

test("deletes only the matching DNS record", async () => {
  const calls: Array<{ url: string; method: string }> = [];
  const removed = await deleteARecord({
    token: "cf-token",
    hostname,
    ipv4,
    fetchImpl: dnsFetch(calls, [{ id: "rec1", content: ipv4 }]),
  });
  assert.equal(removed.action, "removed");
  const deleted = calls.find((call) => call.method === "DELETE");
  assert.equal(deleted?.url, "https://api.cloudflare.com/client/v4/zones/zone1/dns_records/rec1");

  const refused: Array<{ url: string; method: string }> = [];
  await assert.rejects(() => deleteARecord({
    token: "cf-token",
    hostname,
    ipv4,
    fetchImpl: dnsFetch(refused, [{ id: "rec1", content: "198.51.100.20" }]),
  }), /different address/);
  assert.equal(refused.some((call) => call.method === "DELETE"), false);
});

test("removes only this subdomain and refuses the main site", () => {
  const domains = {
    mainDomain: "developsnow.com",
    addonDomains: [],
    subDomains: ["shop.developsnow.com", "panel.developsnow.com"],
    parkedDomains: [],
  };
  assert.deepEqual(planSubdomainRemoval(hostname, domains), { action: "remove", hostname });
  assert.equal(planSubdomainRemoval("developsnow.com", domains).action, "fail");
  assert.equal(planSubdomainRemoval("www.developsnow.com", domains).action, "fail");
  assert.equal(planSubdomainRemoval("gone.developsnow.com", domains).action, "unchanged");
});

test("deletes the prefixed database and user and leaves other names", async () => {
  const calls: string[] = [];
  const removed = await removeDatabase({
    host: "server.example",
    port: "2083",
    username: "hhqsi195",
    token: "cp-token",
    hostname,
    fetchImpl: cpanelFetch(calls, {
      databases: ["hhqsi195_shop", "hhqsi195_other"],
      users: ["hhqsi195_shop", "hhqsi195_other"],
      subDomains: [],
    }),
  });
  assert.equal(removed.action, "removed");
  assert.equal(removed.database, "hhqsi195_shop");
  const deleted = calls.map((url) => new URL(url)).filter((url) => url.pathname.includes("delete_"));
  assert.deepEqual(deleted.map((url) => url.searchParams.get("name")), ["hhqsi195_shop", "hhqsi195_shop"]);
  assert.equal(deleted.some((url) => url.searchParams.get("name") === "hhqsi195_other"), false);
});

test("removes only the site directory and keeps local secrets for other sites", async () => {
  const script = removeFilesScript("shop");
  assert.match(script, /public_html\/shop/);
  assert.match(script, /\[ -L /);
  assert.doesNotMatch(script, /public_html\/\*/);
  const calls: string[] = [];
  const removed = await removeSiteFiles({
    ssh: { host: "server.example", port: "21098", username: "hhqsi195", keyPath: "key" },
    hostname,
    run: sshRun(calls, "removed"),
  });
  assert.equal(removed, "removed");
  assert.match(calls[0], /rm -rf "\$HOME\/public_html\/shop"/);

  const env = removeEnvKeys([
    "CLOUDFLARE_API_TOKEN='cf'",
    "DB_SHOP_DEVELOPSNOW_COM_PASSWORD='secret'",
    "DB_OTHER_EXAMPLE_COM_PASSWORD='keep'",
    "WP_SHOP_DEVELOPSNOW_COM_ADMIN_PASSWORD='secret'",
  ].join("\n"), [
    "DB_SHOP_DEVELOPSNOW_COM_PASSWORD",
    "WP_SHOP_DEVELOPSNOW_COM_ADMIN_PASSWORD",
  ]);
  assert.match(env, /CLOUDFLARE_API_TOKEN='cf'/);
  assert.match(env, /DB_OTHER_EXAMPLE_COM_PASSWORD='keep'/);
  assert.doesNotMatch(env, /SHOP_DEVELOPSNOW/);
});

test("stops before hosting changes when the DNS address does not match", async () => {
  const calls: string[] = [];
  const ssh: string[] = [];
  await assert.rejects(() => destroySite({
    cloudflareToken: "cf-token",
    hostname,
    ipv4,
    cpanel: { host: "server.example", port: "2083", username: "hhqsi195", token: "cp-token" },
    ssh: { host: "server.example", port: "21098", username: "hhqsi195", keyPath: "key" },
    fetchImpl: combinedFetch(calls, { aContent: "198.51.100.20", subDomains: [hostname], databases: ["hhqsi195_shop"] }),
    run: sshRun(ssh, "removed"),
  }), /different address/);
  assert.equal(calls.some((url) => url.includes("delete_") || url.includes("delsubdomain")), false);
  assert.equal(ssh.length, 0);
});

test("removes the site pieces and does nothing when they are already gone", async () => {
  const calls: string[] = [];
  const ssh: string[] = [];
  const removed = await destroySite({
    cloudflareToken: "cf-token",
    hostname,
    ipv4,
    cpanel: { host: "server.example", port: "2083", username: "hhqsi195", token: "cp-token" },
    ssh: { host: "server.example", port: "21098", username: "hhqsi195", keyPath: "key" },
    fetchImpl: combinedFetch(calls, { aContent: ipv4, subDomains: [hostname], databases: ["hhqsi195_shop"] }),
    run: sshRun(ssh, "removed"),
  });
  assert.equal(removed, "removed");
  assert.equal(calls.some((url) => url.includes("/dns_records/rec1")), true);
  assert.equal(calls.some((url) => url.includes("delete_database")), true);
  const subdomain = calls.map((url) => new URL(url)).find((url) => url.pathname.endsWith("/delsubdomain"));
  assert.equal(subdomain?.searchParams.get("domain"), hostname);

  const againCalls: string[] = [];
  const again = await destroySite({
    cloudflareToken: "cf-token",
    hostname,
    ipv4,
    cpanel: { host: "server.example", port: "2083", username: "hhqsi195", token: "cp-token" },
    ssh: { host: "server.example", port: "21098", username: "hhqsi195", keyPath: "key" },
    fetchImpl: combinedFetch(againCalls, { aContent: "", subDomains: [], databases: [] }),
    run: sshRun([], "unchanged"),
  });
  assert.equal(again, "unchanged");
  assert.equal(againCalls.some((url) => url.includes("delete_") || url.includes("delsubdomain")), false);
});

function dnsFetch(calls: Array<{ url: string; method: string }>, aRecords: Array<{ id: string; content: string }>): FetchLike {
  return async (input, init) => {
    calls.push({ url: input, method: init?.method ?? "GET" });
    const url = new URL(input);
    if (url.pathname === "/client/v4/zones") {
      const result = url.searchParams.get("name") === "developsnow.com" ? [{ id: "zone1" }] : [];
      return json({ success: true, result });
    }
    if ((init?.method ?? "GET") === "GET") {
      const result = url.searchParams.get("type") === "A" ? aRecords : [];
      return json({ success: true, result });
    }
    return json({ success: true, result: { id: "rec1" } });
  };
}

function cpanelFetch(calls: string[], state: { databases: string[]; users: string[]; subDomains: string[] }): FetchLike {
  return async (input) => {
    calls.push(input);
    if (input.includes("/DomainInfo/list_domains")) return cpanel({ main_domain: "developsnow.com", sub_domains: state.subDomains, addon_domains: [], parked_domains: [] });
    if (input.includes("/Mysql/get_restrictions")) return cpanel({ prefix: "hhqsi195_", max_database_name_length: 64, max_username_length: 16 });
    if (input.includes("/Mysql/list_databases")) return cpanel(state.databases.map((database) => ({ database })));
    if (input.includes("/Mysql/list_users")) return cpanel(state.users.map((user) => ({ user })));
    return cpanel(null);
  };
}

function combinedFetch(calls: string[], state: { aContent: string; subDomains: string[]; databases: string[] }): FetchLike {
  return async (input, init) => {
    calls.push(input);
    const url = new URL(input);
    if (url.hostname === "api.cloudflare.com") {
      if (url.pathname === "/client/v4/zones") {
        const result = url.searchParams.get("name") === "developsnow.com" ? [{ id: "zone1" }] : [];
        return json({ success: true, result });
      }
      if ((init?.method ?? "GET") === "GET") {
        const result = url.searchParams.get("type") === "A" && state.aContent ? [{ id: "rec1", content: state.aContent }] : [];
        return json({ success: true, result });
      }
      return json({ success: true, result: { id: "rec1" } });
    }
    return cpanelFetch(calls, { databases: state.databases, users: state.databases, subDomains: state.subDomains })(input, init);
  };
}

function sshRun(calls: string[], stdout: string): SshRunner {
  return async (args) => {
    calls.push(args.at(-1) ?? "");
    return { exitCode: 0, stdout, stderr: "" };
  };
}

function json(body: unknown) {
  return { status: 200, json: async () => body };
}

function cpanel(data: unknown) {
  return json({ result: { status: 1, data } });
}

test("destroy refuses the main domain before touching anything", async () => {
  assert.throws(() => assertDestroyable("developsnow.com", "public_html"), DestroyError);
  assert.throws(() => assertDestroyable("developsnow.com"), DestroyError);
  assert.throws(() => assertDestroyable("www.developsnow.com"), DestroyError);
  assert.doesNotThrow(() => assertDestroyable("shop.developsnow.com"));
  assert.doesNotThrow(() => assertDestroyable("shop.developsnow.com", "public_html/shop"));

  let called = false;
  await assert.rejects(() => destroySite({
    cloudflareToken: "cf",
    hostname: "developsnow.com",
    documentRoot: "public_html",
    ipv4,
    cpanel: { host: "server.example", port: "2083", username: "hhqsi195", token: "cp" },
    ssh: { host: "server.example", port: "22", username: "hhqsi195", keyPath: "C:/keys/id" },
    fetchImpl: async () => {
      called = true;
      return { status: 200, json: async () => ({ success: true, result: [] }) };
    },
    run: async () => {
      called = true;
      return { exitCode: 0, stdout: "removed", stderr: "" };
    },
  }), DestroyError);
  assert.equal(called, false);
});
