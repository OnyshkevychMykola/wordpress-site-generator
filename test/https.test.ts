import assert from "node:assert/strict";
import test from "node:test";
import type { FetchLike } from "../src/checks/cloudflare.js";
import { ensureHttps, wordpressHttpsScript } from "../src/https.js";

test("updates WordPress only after comparing both addresses", () => {
  const script = wordpressHttpsScript({ label: "shop", url: "https://shop.developsnow.com" });
  assert.match(script, /\$HOME\/public_html\/shop/);
  assert.match(script, /wp option get home/);
  assert.match(script, /wp option get siteurl/);
  assert.match(script, /\[ "\$home" = 'https:\/\/shop\.developsnow\.com' \] && \[ "\$siteurl" = 'https:\/\/shop\.developsnow\.com' \]/);
  assert.match(script, /echo unchanged/);
  assert.match(script, /wp option update home 'https:\/\/shop\.developsnow\.com'/);
  assert.match(script, /wp option update siteurl 'https:\/\/shop\.developsnow\.com'/);
  assert.match(script, /echo created/);
  assert.doesNotMatch(script, /htaccess|plugin/);
});

test("leaves an existing certificate and https address unchanged", async () => {
  const calls: string[] = [];
  const result = await ensureHttps({
    ...httpsInput,
    fetchImpl: async (url) => {
      calls.push(url);
      return cpanelOk([realCertificate]);
    },
    run: async () => ({ exitCode: 0, stdout: "unchanged\n", stderr: "" }),
    pageFetch: async (url) => ({ status: url.endsWith("/wp-admin/") ? 302 : 200 }),
  });
  assert.equal(result.action, "unchanged");
  assert.equal(result.url, "https://shop.developsnow.com");
  assert.equal(calls.some((url) => url.includes("start_autossl_check")), false);
});

test("starts AutoSSL once and polls until a certificate appears", async () => {
  const calls: string[] = [];
  let listed = 0;
  let remoteCommand = "";
  const pages: string[] = [];
  const result = await ensureHttps({
    ...httpsInput,
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes("installed_hosts")) {
        listed += 1;
        return cpanelOk(listed === 1 ? [] : [realCertificate]);
      }
      return cpanelOk(null);
    },
    sleep: async () => {},
    run: async (args) => {
      remoteCommand = args.at(-1) ?? "";
      return { exitCode: 0, stdout: "created\n", stderr: "" };
    },
    pageFetch: async (url) => {
      pages.push(url);
      return { status: 200 };
    },
  });
  assert.equal(result.action, "created");
  assert.equal(calls.filter((url) => url.includes("start_autossl_check")).length, 1);
  assert.equal(listed, 2);
  assert.match(remoteCommand, /wp option update home/);
  assert.deepEqual(pages, [
    "https://shop.developsnow.com/",
    "https://shop.developsnow.com/wp-admin/",
  ]);
});

test("does not treat a self-signed certificate as ready", async () => {
  const calls: string[] = [];
  let listed = 0;
  await ensureHttps({
    ...httpsInput,
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes("installed_hosts")) {
        listed += 1;
        return cpanelOk(listed === 1 ? [selfSignedCertificate] : [realCertificate]);
      }
      return cpanelOk(null);
    },
    sleep: async () => {},
    run: async () => ({ exitCode: 0, stdout: "unchanged\n", stderr: "" }),
    pageFetch: async () => ({ status: 200 }),
  });
  assert.equal(calls.filter((url) => url.includes("start_autossl_check")).length, 1);
});

test("does not change WordPress while the certificate is missing", async () => {
  let sshCalled = false;
  let pagesCalled = false;
  let clock = 0;
  await assert.rejects(() => ensureHttps({
    ...httpsInput,
    fetchImpl: async (url) => cpanelOk(url.includes("installed_hosts") ? [] : null),
    sleep: async (ms) => {
      clock += ms;
    },
    now: () => clock,
    run: async () => {
      sshCalled = true;
      return { exitCode: 0, stdout: "created\n", stderr: "" };
    },
    pageFetch: async () => {
      pagesCalled = true;
      return { status: 200 };
    },
  }), /Run npm run https again/);
  assert.equal(sshCalled, false);
  assert.equal(pagesCalled, false);
});

test("hides the cPanel token when AutoSSL fails", async () => {
  await assert.rejects(() => ensureHttps({
    ...httpsInput,
    token: "secret-token",
    fetchImpl: async () => ({
      status: 200,
      json: async () => ({ status: 0, errors: ["rejected secret-token"] }),
    }),
  }), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /\[redacted\]/);
    assert.doesNotMatch(error.message, /secret-token/);
    return true;
  });
});

test("rejects a page that is not available over https", async () => {
  await assert.rejects(() => ensureHttps({
    ...httpsInput,
    fetchImpl: async () => cpanelOk([realCertificate]),
    run: async () => ({ exitCode: 0, stdout: "unchanged\n", stderr: "" }),
    pageFetch: async () => ({ status: 500 }),
  }), /HTTPS check failed/);
});

const httpsInput = {
  host: "server.example",
  port: "2083",
  username: "hhqsi195",
  token: "cpanel-token",
  ssh: { host: "server.example", port: "21098", username: "hhqsi195", keyPath: "C:/keys/id" },
  hostname: "shop.developsnow.com",
};

const realCertificate = {
  servername: "shop.developsnow.com",
  certificate: { is_self_signed: 0, domains: ["shop.developsnow.com"] },
};

const selfSignedCertificate = {
  servername: "shop.developsnow.com",
  certificate: { is_self_signed: 1, domains: ["shop.developsnow.com"] },
};

function cpanelOk(data: unknown): Awaited<ReturnType<FetchLike>> {
  return { status: 200, json: async () => ({ status: 1, data }) };
}

test("main domain checks WordPress in public_html and needs no subdomain", async () => {
  const script = wordpressHttpsScript({ documentRoot: "public_html", url: "https://developsnow.com" });
  assert.match(script, /--path="\$HOME\/public_html"/);
  assert.doesNotMatch(script, /public_html\//);

  let remoteCommand = "";
  const result = await ensureHttps({
    ...httpsInput,
    hostname: "developsnow.com",
    documentRoot: "public_html",
    fetchImpl: async () => cpanelOk([{
      servername: "developsnow.com",
      certificate: { is_self_signed: 0, domains: ["developsnow.com"] },
    }]),
    run: async (args) => {
      remoteCommand = args.at(-1) ?? "";
      return { exitCode: 0, stdout: "unchanged\n", stderr: "" };
    },
    pageFetch: async () => ({ status: 200 }),
  });
  assert.equal(result.url, "https://developsnow.com");
  assert.match(remoteCommand, /\$HOME\/public_html"/);
});

test("an apex hostname without documentRoot stops before any request", async () => {
  let called = false;
  await assert.rejects(() => ensureHttps({
    ...httpsInput,
    hostname: "developsnow.com",
    fetchImpl: async () => {
      called = true;
      return cpanelOk([]);
    },
  }), /documentRoot/);
  assert.equal(called, false);
});
