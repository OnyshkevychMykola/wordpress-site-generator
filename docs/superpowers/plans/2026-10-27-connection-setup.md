# Connection setup implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A TypeScript CLI that stores Cloudflare, cPanel, and SSH settings in `.env` and reports whether each connection works.

**Architecture:** Pure parsers and an `.env` renderer are tested without the network. `setup` prompts, writes `.env`, then runs the same checks as `check`. Each check returns a result and does not throw.

**Tech Stack:** Node.js 20+, TypeScript, tsx, `@inquirer/prompts`, dotenv, node:test.

**Spec:** `docs/superpowers/specs/2026-10-27-connection-setup-design.md`

## Global Constraints

- Node.js 20 or newer, npm, TypeScript, `tsx`, `"type": "module"`.
- Prompts use `@inquirer/prompts`. `.env` is read with `dotenv`.
- Tests use `node:test` through `tsx` and do not open the network.
- No linter and no bundler.
- CLI text and the README are English. Identifiers are English.
- HTTP timeout is 15 seconds. The SSH process timeout is 15 seconds, with `ConnectTimeout=10`.
- TLS verification stays on. Secrets and the `Authorization` header are never printed.
- Do not commit unless the operator asks. This folder is not a git repository yet.

---

### Task 1: Scaffold

**Files:**
- Create: `package.json`, `tsconfig.json`, `.gitignore`, `.env.example`

- [ ] Add the npm scripts `setup`, `check`, and `test` (`tsx --test test`).
- [ ] Install dependencies.

### Task 2: `.env` writer

**Files:**
- Test: `test/env-file.test.ts`
- Create: `src/env-file.ts`

**Interfaces:**
- Produces: `MANAGED_KEYS`, `ConnectionSettings`, `renderEnv(existing: string, values: ConnectionSettings): string`, `maskSecret(value: string): string`, `readSettings(envPath: string): ConnectionSettings`, `writeSettings(envPath: string, values: ConnectionSettings): void`

- [ ] Failing tests: quoted values round-trip through `dotenv.parse`, duplicate managed keys collapse, an unrelated line and a comment stay.
- [ ] Implement the writer. Quote every managed value. Write mode `0600`.

### Task 3: Field validation

**Files:**
- Test: `test/validate.test.ts`
- Create: `src/validate.ts`

**Interfaces:**
- Produces: `isToken`, `isHost`, `isPort`, `isUsername`, `isPrivateKeyFile(path: string): boolean`

- [ ] Hosts reject schemes, ports, slashes, spaces, and `..`. Ports are integers 1–65535. Tokens and usernames are non-empty after trim. Usernames reject CR, LF, and `:`.
- [ ] A key path passes only when it is an existing regular file. Do not expand `~`.

### Task 4: Cloudflare and cPanel checks

**Files:**
- Test: `test/cloudflare.test.ts`, `test/cpanel.test.ts`
- Create: `src/checks/cloudflare.ts`, `src/checks/cpanel.ts`

**Interfaces:**
- Produces: `parseCloudflareVerify(status: number, body: unknown): CheckResult`
- Produces: `checkCloudflare(token: string, fetchImpl?: typeof fetch): Promise<CheckResult>`
- Produces: `parseCpanelUserInfo(status: number, body: unknown): CheckResult`
- Produces: `checkCpanel(settings: { host: string; port: string; username: string; token: string }, fetchImpl?: typeof fetch): Promise<CheckResult>`
- `CheckResult` is `{ service: "Cloudflare" | "cPanel" | "SSH"; status: "ok" | "fail"; reason?: string }`

- [ ] Active Cloudflare token passes. `success: false` and a non-active status fail.
- [ ] cPanel `result.status === 1` passes. `0` and a non-object body fail.
- [ ] An empty credential does not call `fetch`.

Pass rules from the spec: Cloudflare HTTP 200, `success === true`, `result.status === "active"`. cPanel HTTP 200 and UAPI `result.status === 1`. Endpoint `GET /execute/Variables/get_user_information` with `Authorization: cpanel <user>:<token>`.

### Task 5: SSH check

**Files:**
- Test: `test/ssh.test.ts`
- Create: `src/checks/ssh.ts`

**Interfaces:**
- Produces: `buildSshArgs(input: { keyPath: string; port: string; username: string; host: string }): string[]`
- Produces: `parseSshResult(exitCode: number | null, stdout: string): CheckResult`
- Produces: `checkSsh(input, spawnImpl?): Promise<CheckResult>`

- [ ] Arguments are `-i`, key, `-p`, port, `-o BatchMode=yes`, `-o StrictHostKeyChecking=accept-new`, `-o ConnectTimeout=10`, `user@host`, `printf`, `ok`.
- [ ] Exit 0 and stdout `ok` passes. Any other exit or stdout fails.
- [ ] A missing key file does not spawn `ssh`.

### Task 6: Summary, prompts, CLI

**Files:**
- Test: `test/check-all.test.ts`
- Create: `src/check-all.ts`, `src/prompt.ts`, `src/cli.ts`, `README.md`

**Interfaces:**
- Produces: `formatCheckLine(result: CheckResult): string`, `checksExitCode(results: CheckResult[]): 0 | 1`, `checkAll(settings: ConnectionSettings): Promise<CheckResult[]>`
- Produces: `promptForSettings(existing: ConnectionSettings): Promise<ConnectionSettings>`
- CLI: `setup` and `check`.

- [ ] Lines look like `Cloudflare ok` and `cPanel fail  reason`. Exit 0 only when every status is `ok`.
- [ ] `check` with no `.env` prints `Run npm run setup first.` and exits 2.
- [ ] An unknown command prints `Unknown command. Use setup or check.` and exits 2.
- [ ] Cancelling a prompt exits 2 and does not write `.env`.
- [ ] `SSH_HOST` and `SSH_USERNAME` default from cPanel only when the stored SSH value is empty.
- [ ] Secret prompts show `********` plus the last four characters when the stored value is at least eight characters.

- [ ] Run `npm test` and expect every test to pass.

Execution of this plan skips git commits: the operator did not ask for a repository.
