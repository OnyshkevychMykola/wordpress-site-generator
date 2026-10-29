# Connection setup — design

Date: 2026-10-27

First slice of the WordPress site generator. This slice creates a TypeScript CLI that asks for Cloudflare, HOSTiQ cPanel, and SSH connection settings, stores them locally, and checks that each connection works.

Site creation, DNS changes, templates, palettes, fonts, and page copy are out of scope.

## Goal

A developer can run one command, enter connection values, and see a pass or fail for Cloudflare, cPanel, and SSH. A second command repeats the checks from the saved file without asking again.

Success means all three checks pass against the accounts the operator typed in. Failure of one check still reports the other two.

## Project

- Path: `wordpress-site-generator` in the workspace root, separate from `site-infrastructure-generation`.
- Runtime: Node.js 20 or newer, npm, TypeScript, `tsx`.
- Modules: `"type": "module"`.
- Prompts: `@inquirer/prompts`.
- Reading `.env`: `dotenv`.
- Tests: `node:test` via `tsx`.
- No linter and no bundler in this slice.

CLI text and the README are English. Code identifiers are English.

## Layout

```text
wordpress-site-generator/
  package.json
  tsconfig.json
  .gitignore
  .env.example
  README.md
  src/cli.ts
  src/result.ts
  src/env-file.ts
  src/prompt.ts
  src/check-all.ts
  src/checks/cloudflare.ts
  src/checks/cpanel.ts
  src/checks/ssh.ts
  test/env-file.test.ts
  test/cloudflare.test.ts
  test/cpanel.test.ts
  test/ssh.test.ts
```

`src/cli.ts` parses `setup` and `check`. Each check module exports a pure result parser and a function that performs the live call. Tests call the parsers and the SSH argument builder. Tests do not open the network.

## Environment file

Path: `.env` in the project root. The file is gitignored. `.env.example` lists the same keys with empty values and short comments.

| Key | Meaning | Default on first prompt |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token | none |
| `CPANEL_HOST` | cPanel hostname, no scheme and no port | none |
| `CPANEL_PORT` | cPanel HTTPS port | `2083` |
| `CPANEL_USERNAME` | cPanel username | none |
| `CPANEL_API_TOKEN` | cPanel API token | none |
| `SSH_HOST` | SSH hostname | current `CPANEL_HOST` |
| `SSH_PORT` | SSH port | `22` |
| `SSH_USERNAME` | SSH username | current `CPANEL_USERNAME` |
| `SSH_PRIVATE_KEY_PATH` | Path to the private key file on this machine | none |

The writer updates these keys and leaves any other lines in an existing `.env` unchanged. If a managed key appears more than once, the writer keeps one assignment and removes the duplicates. Values are written in single quotes when they contain no apostrophe, so Windows paths and embedded double quotes round-trip through dotenv. A value that contains an apostrophe is written in double quotes. The private key file contents are never copied into `.env`.

On platforms that support Unix file modes, `.env` is written with mode `0600`. Windows keeps the file private by not printing secrets and by gitignoring it.

## `setup`

`npm run setup` runs `tsx src/cli.ts setup`.

Prompt order:

1. `CLOUDFLARE_API_TOKEN` (masked)
2. `CPANEL_HOST`
3. `CPANEL_PORT`
4. `CPANEL_USERNAME`
5. `CPANEL_API_TOKEN` (masked)
6. `SSH_HOST`
7. `SSH_PORT`
8. `SSH_USERNAME`
9. `SSH_PRIVATE_KEY_PATH`

When `.env` already has a value, Enter keeps it. Secret fields show `********` plus the last four characters when the stored value is at least eight characters long; otherwise they show `********`. Other fields show the stored value as the editable default.

`SSH_HOST` defaults to the cPanel host, and `SSH_USERNAME` defaults to the cPanel username, only when that SSH value is still empty. A stored SSH value stays as the default even if the operator changes the cPanel value in the same run.

Cancelling the prompt exits `2` and does not write `.env`. After a successful write, `setup` uses the check exit code: `0` when all three pass, `1` otherwise.

Validation repeats the same field until it passes:

- Tokens are non-empty after trimming surrounding whitespace.
- Hosts match a single hostname or IPv4 address: letters, digits, dots, and hyphens; no scheme, colon, slash, space, or `..`.
- Ports are integers from 1 to 65535.
- The SSH key path is an existing regular file. A leading `~` is not expanded.

The command writes `.env` only after every field is valid, then runs the same checks as `check`. A failed check does not roll back the file.

## `check`

`npm run check` runs `tsx src/cli.ts check`.

If `.env` is missing, the command prints that `setup` has to be run first and exits `2`. It does not prompt and does not call the network.

If `.env` exists, checks run in this order: Cloudflare, cPanel, SSH. An empty required value fails that check locally. The other checks still run.

Output is one line per service: the service name, `ok` or `fail`, and a short reason on failure. The process exits `0` only when all three pass, and `1` otherwise.

An unknown command exits `2` with the two valid command names.

## Checks

Timeouts are 15 seconds for HTTP and 15 seconds for the SSH process. `ConnectTimeout=10` is also passed to `ssh`. A failure reason is a short sanitized message. Response bodies, tokens, and the `Authorization` header are not printed.

### Cloudflare

`GET https://api.cloudflare.com/client/v4/user/tokens/verify`

Header: `Authorization: Bearer <CLOUDFLARE_API_TOKEN>`

Pass when the HTTP status is 200, `success` is `true`, and `result.status` is `active`.

### cPanel

`GET https://<CPANEL_HOST>:<CPANEL_PORT>/execute/DomainInfo/list_domains`

Headers: `Authorization: cpanel <CPANEL_USERNAME>:<CPANEL_API_TOKEN>` and `Accept: application/json`.

TLS verification stays on. The hostname must match the certificate.

Pass when the HTTP status is 200–299 and `status` is `1`. The status may be a number or a numeric string, either at the top of the JSON body or inside the UAPI `result` object. A non-JSON body is reported as no JSON response. An HTTP or API failure includes the status code or the first cPanel error string.

### SSH

The command uses the system `ssh` executable and an argument array, not a shell string:

```text
ssh -i <key> -p <port> -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 <user>@<host> printf ok
```

`BatchMode=yes` stops password prompts. `StrictHostKeyChecking=accept-new` stores an unseen host key in the default `known_hosts` file.

Pass when the exit code is `0` and stdout, after trimming, is `ok`.

## Errors

Network errors, non-200 responses, unexpected JSON, a missing `ssh` executable, and a closed connection are check failures. They do not throw out of `check-all`. The summary still includes every service.

## Tests

- Cloudflare parser: active token passes; `success: false` and a non-active status fail.
- cPanel parser: `result.status` `1` passes; `0` and malformed JSON fail.
- SSH argument builder: key path, port, user, and host land in separate arguments; the remote command is `printf` and `ok`.
- `.env` writer: quotes values, replaces managed keys, and preserves an unrelated line.

No test uses live credentials or a live network.

## Later slices

Later work can add a site YAML file and commands that create DNS records, the hosting account resources, and WordPress. Those commands will read this `.env`. This slice does not define their schema.
