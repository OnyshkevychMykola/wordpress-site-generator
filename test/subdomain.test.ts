import assert from "node:assert/strict";
import test from "node:test";
import { ensureSubdomain, planSubdomain, readDomainList, type FetchLike } from "../src/subdomain.js";

const domains = {
  mainDomain: "developsnow.com",
  addonDomains: [] as string[],
  subDomains: [] as string[],
  parkedDomains: [] as string[],
};

test("plans a direct subdomain in its own directory", () => {
  assert.deepEqual(planSubdomain("shop.developsnow.com", domains), {
    action: "create",
    label: "shop",
    rootDomain: "developsnow.com",
    directory: "public_html/shop",
  });
});

test("leaves an existing subdomain unchanged", () => {
  assert.deepEqual(planSubdomain("shop.developsnow.com", {
    ...domains,
    subDomains: ["shop.developsnow.com"],
  }), { action: "unchanged" });
});

test("refuses the main domain, www, addons, parked names, and nested names", () => {
  assert.equal(planSubdomain("developsnow.com", domains).action, "fail");
  const wwwPlan = planSubdomain("www.developsnow.com", domains);
  assert.equal(wwwPlan.action, "fail");
  if (wwwPlan.action === "fail") assert.match(wwwPlan.reason, /www/);
  const parkedPlan = planSubdomain("old.developsnow.com", {
    ...domains,
    parkedDomains: ["old.developsnow.com"],
  });
  assert.equal(parkedPlan.action, "fail");
  if (parkedPlan.action === "fail") assert.match(parkedPlan.reason, /parked/);
  assert.equal(planSubdomain("blog.shop.developsnow.com", domains).action, "fail");
});

test("reads the domain list from the UAPI envelope", () => {
  assert.deepEqual(readDomainList({
    result: {
      status: 1,
      data: {
        main_domain: "developsnow.com",
        addon_domains: ["other.example"],
        sub_domains: ["panel.developsnow.com"],
        parked_domains: [],
      },
    },
  }), {
    mainDomain: "developsnow.com",
    addonDomains: ["other.example"],
    subDomains: ["panel.developsnow.com"],
    parkedDomains: [],
  });
});

test("creates the subdomain once and skips it on the next call", async () => {
  const calls: string[] = [];
  const created = await ensureSubdomain({
    ...connection,
    hostname: "shop.developsnow.com",
    fetchImpl: mockFetch(calls, []),
  });
  assert.deepEqual(created, {
    action: "created",
    hostname: "shop.developsnow.com",
    directory: "public_html/shop",
  });
  const createUrl = new URL(calls[1]);
  assert.equal(createUrl.pathname, "/execute/SubDomain/addsubdomain");
  assert.equal(createUrl.searchParams.get("domain"), "shop");
  assert.equal(createUrl.searchParams.get("rootdomain"), "developsnow.com");
  assert.equal(createUrl.searchParams.get("dir"), "public_html/shop");

  const secondCalls: string[] = [];
  const again = await ensureSubdomain({
    ...connection,
    hostname: "shop.developsnow.com",
    fetchImpl: mockFetch(secondCalls, ["shop.developsnow.com"]),
  });
  assert.equal(again.action, "unchanged");
  assert.equal(secondCalls.length, 1);
});

const connection = {
  host: "server.example",
  port: "2083",
  username: "user",
  token: "cp-token-value",
};

function mockFetch(calls: string[], subDomains: string[]): FetchLike {
  return async (input, init) => {
    calls.push(input);
    assert.equal(init?.headers?.Authorization, "cpanel user:cp-token-value");
    if (input.includes("/execute/DomainInfo/list_domains")) {
      return {
        status: 200,
        json: async () => ({
          result: {
            status: 1,
            data: {
              main_domain: "developsnow.com",
              addon_domains: [],
              sub_domains: subDomains,
              parked_domains: [],
            },
          },
        }),
      };
    }
    return { status: 200, json: async () => ({ result: { status: 1, data: null } }) };
  };
}
