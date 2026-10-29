import assert from "node:assert/strict";
import test from "node:test";
import { assignEnvKeys } from "../src/env-file.js";
import {
  databaseEnvKey,
  ensureDatabase,
  planDatabase,
  readMysqlNames,
  readMysqlRestrictions,
  type FetchLike,
} from "../src/database.js";

test("stores the site database password under a hostname key", () => {
  assert.equal(databaseEnvKey("shop.developsnow.com", "PASSWORD"), "DB_SHOP_DEVELOPSNOW_COM_PASSWORD");
  const rendered = assignEnvKeys("CLOUDFLARE_API_TOKEN='cf-token'\n", {
    DB_SHOP_DEVELOPSNOW_COM_PASSWORD: "Aa1!secret-value",
  });
  assert.match(rendered, /^CLOUDFLARE_API_TOKEN='cf-token'$/m);
  assert.match(rendered, /^DB_SHOP_DEVELOPSNOW_COM_PASSWORD='Aa1!secret-value'$/m);
});

test("plans a prefixed database and skips names that already exist", () => {
  assert.deepEqual(planDatabase({
    label: "shop",
    prefix: "hhqsi195_",
    maxDatabaseLength: 64,
    maxUsernameLength: 16,
    databases: [],
    users: [],
  }), {
    action: "ready",
    short: "shop",
    full: "hhqsi195_shop",
    createDatabase: true,
    createUser: true,
  });
  const existing = planDatabase({
    label: "shop",
    prefix: "hhqsi195_",
    maxDatabaseLength: 64,
    maxUsernameLength: 16,
    databases: ["hhqsi195_shop"],
    users: ["hhqsi195_shop"],
  });
  assert.equal(existing.action, "ready");
  if (existing.action === "ready") {
    assert.equal(existing.createDatabase, false);
    assert.equal(existing.createUser, false);
  }
});

test("reads MySQL restrictions and database names", () => {
  assert.deepEqual(readMysqlRestrictions({
    result: { data: { max_database_name_length: 64, max_username_length: 16, prefix: "hhqsi195_" } },
  }), { prefix: "hhqsi195_", maxDatabaseLength: 64, maxUsernameLength: 16 });
  assert.deepEqual(readMysqlNames({
    result: { data: [{ database: "hhqsi195_shop" }] },
  }), ["hhqsi195_shop"]);
});

test("creates the missing database and user, then does nothing on the next run", async () => {
  const calls: string[] = [];
  const created = await ensureDatabase({
    ...connection,
    hostname: "shop.developsnow.com",
    passwordGenerator: () => "Aa1!generated-password",
    fetchImpl: mockFetch(calls, { databases: [], users: [] }),
  });
  assert.equal(created.action, "created");
  assert.equal(created.database, "hhqsi195_shop");
  assert.equal(created.password, "Aa1!generated-password");
  const createUser = calls.map((url) => new URL(url)).find((url) => url.pathname.endsWith("/create_user"));
  const createDatabase = calls.map((url) => new URL(url)).find((url) => url.pathname.endsWith("/create_database"));
  assert.equal(createDatabase?.searchParams.get("name"), "hhqsi195_shop");
  assert.equal(createUser?.searchParams.get("name"), "hhqsi195_shop");
  assert.equal(createUser?.searchParams.get("password"), "Aa1!generated-password");
  const grant = calls.map((url) => new URL(url)).find((url) => url.pathname.endsWith("/set_privileges_on_database"));
  assert.equal(grant?.searchParams.get("user"), "hhqsi195_shop");
  assert.equal(grant?.searchParams.get("database"), "hhqsi195_shop");
  assert.equal(grant?.searchParams.get("privileges"), "ALL PRIVILEGES");

  const secondCalls: string[] = [];
  const again = await ensureDatabase({
    ...connection,
    hostname: "shop.developsnow.com",
    passwordGenerator: () => "should-not-be-used",
    fetchImpl: mockFetch(secondCalls, { databases: ["hhqsi195_shop"], users: ["hhqsi195_shop"] }),
  });
  assert.equal(again.action, "unchanged");
  assert.equal(again.password, undefined);
  assert.equal(secondCalls.some((url) => url.includes("create_database") || url.includes("create_user")), false);
});

const connection = {
  host: "server.example",
  port: "2083",
  username: "hhqsi195",
  token: "cp-token-value",
};

function mockFetch(calls: string[], state: { databases: string[]; users: string[] }): FetchLike {
  return async (input, init) => {
    calls.push(input);
    assert.equal(init?.headers?.Authorization, "cpanel hhqsi195:cp-token-value");
    if (input.includes("/DomainInfo/list_domains")) {
      return json({ result: { status: 1, data: { main_domain: "developsnow.com" } } });
    }
    if (input.includes("/Mysql/get_restrictions")) {
      return json({ result: { status: 1, data: { max_database_name_length: 64, max_username_length: 16, prefix: "hhqsi195_" } } });
    }
    if (input.includes("/Mysql/list_databases")) {
      return json({ result: { status: 1, data: state.databases.map((database) => ({ database })) } });
    }
    if (input.includes("/Mysql/list_users")) {
      return json({ result: { status: 1, data: state.users.map((user) => ({ user })) } });
    }
    return json({ result: { status: 1, data: null } });
  };
}

function json(body: unknown): { status: number; json: () => Promise<unknown> } {
  return { status: 200, json: async () => body };
}
