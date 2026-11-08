import assert from "node:assert/strict";
import test from "node:test";
import { runSiteSteps, siteStepPlan, type SiteSteps } from "../src/site-run.js";

test("runs every site step when each one succeeds", async () => {
  const ran: string[] = [];
  const code = await runSiteSteps(recordingSteps(ran, {}));
  assert.equal(code, 0);
  assert.deepEqual(ran, ["dns", "subdomain", "database", "wordpress", "theme", "layout", "content", "https"]);
});

test("stops at the first failed site step", async () => {
  const ran: string[] = [];
  const code = await runSiteSteps(recordingSteps(ran, { database: 1 }));
  assert.equal(code, 1);
  assert.deepEqual(ran, ["dns", "subdomain", "database"]);
});

function recordingSteps(ran: string[], failures: Partial<Record<keyof SiteSteps, number>>): SiteSteps {
  const step = (name: keyof SiteSteps) => async () => {
    ran.push(name);
    return failures[name] ?? 0;
  };
  return {
    dns: step("dns"),
    subdomain: step("subdomain"),
    database: step("database"),
    wordpress: step("wordpress"),
    theme: step("theme"),
    layout: step("layout"),
    content: step("content"),
    https: step("https"),
  };
}

test("main domain with client content runs only dns, content, and https", () => {
  const plan = siteStepPlan({ content: "client", mainDomain: true });
  assert.deepEqual(plan, {
    runSubdomain: false,
    runDatabase: false,
    runWordpress: false,
    runTheme: false,
    runLayout: false,
    runContent: true,
  });
});

test("a subdomain client site still installs WordPress before content", () => {
  const plan = siteStepPlan({ content: "client" });
  assert.equal(plan.runSubdomain, true);
  assert.equal(plan.runDatabase, true);
  assert.equal(plan.runWordpress, true);
  assert.equal(plan.runContent, true);
  assert.equal(plan.runLayout, false);
});
