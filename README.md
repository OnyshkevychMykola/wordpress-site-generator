# WordPress site generator

Connection setup for Cloudflare, HOSTiQ cPanel, and SSH.

## Requirements

- Node.js 20 or newer
- OpenSSH client available as `ssh`

## Commands

```bash
npm install
npm run setup
npm run check
```

`setup` asks for the connection values, writes `.env`, and checks Cloudflare, cPanel, and SSH. Press Enter to keep a saved value. `check` reads `.env` and runs the same checks without asking.

`dns` creates or updates one DNS-only A record in an existing Cloudflare zone:

```bash
npm run dns -- sites/site.yaml
```

Copy `sites/site.yaml.example` and set `site.hostname` plus `site.ipv4`. The zone must already exist in the account. A matching A record is left unchanged. A different IP is updated without changing the proxy flag. Several A records, or a CNAME on the same name, stop the command before any write.

`proxied: true` turns the Cloudflare proxy (orange cloud) on for the record; `proxied: false` turns it off. Without `proxied`, a new record is DNS-only and an existing record keeps its flag. For the main domain, `www: true` (needs `documentRoot: public_html`) applies the same address and flag to `www.<hostname>` too. With `onExisting: skip`, an existing record's proxy flag is not changed.

Set `onExisting: skip` to keep an occupied name unchanged. The command then creates a record only when that hostname has no A or CNAME record. Use a free name, such as a new subdomain, for the new site.

`subdomain` adds that hostname in cPanel when it is one label under the account's main domain:

```bash
npm run subdomain -- sites/site.yaml
```

`shop.example.com` is created with the document root `public_html/shop`. The main domain, `www`, addon domains, parked domains, and an existing subdomain are left as they are. A second run prints `unchanged`.

`database` creates one MySQL database and one user for that subdomain. The names sent to cPanel include the account prefix from `Mysql::get_restrictions`, for example `hhqsi195_shop`. The password is written to `.env` and is not printed. An existing database or user is left in place, including its password.

```bash
npm run database -- sites/site.yaml
```

`wordpress` installs WordPress into that subdomain directory over SSH. It uses the database credentials already stored in `.env`. The site URL is `http://` plus the hostname. The admin password is written to `.env` and is not printed. An existing installation is left unchanged. cPanel files already in the directory (`.htaccess`, `.user.ini`, `php.ini`, `.well-known`, `cgi-bin`) stay in place. A placeholder `index.html` is removed so it does not hide WordPress.

```bash
npm run wordpress -- sites/site.yaml
```

`theme` installs and activates the Kadence theme in that WordPress directory. No plugin is installed. An already active Kadence theme is left unchanged.

```bash
npm run theme -- sites/site.yaml
```

`https` checks that cPanel has a real (not self-signed) certificate for that hostname. If there is none, it asks cPanel to run AutoSSL and waits; this needs AutoSSL on the account. Then it sets the WordPress address to `https://`. An existing certificate and an address that is already https are left unchanged. The command then checks that the homepage and wp-admin respond. It does not change DNS or the Cloudflare proxy. For the main domain, set `documentRoot: public_html` in the site file: WordPress is then looked up in `public_html` instead of `public_html/<name>`. A hostname with two labels and no `documentRoot` is rejected before any request.

If the account has no AutoSSL, install a Cloudflare Origin certificate in cPanel by hand (SSL/TLS → Installation), set Cloudflare to Full (strict), and keep the proxy on. This command then sees the installed certificate as ready.

```bash
npm run https -- sites/site.yaml
```

`layout` installs one home page when `site.yaml` sets `template`. `business-card` is a company page. `wedding` is an invitation with the couple, date, places, plan, and notes. It does not add photos, music, or an RSVP form. `language` can be `uk`, `en`, or `custom`. A custom language also needs `locale`, such as `de_DE`. The same template and language on a later run leaves the page unchanged. A different template or language updates the home page. Without `template`, the command does nothing.

`content` fills an existing WordPress directory from `client-website`. It uploads the child theme, referenced images, and page files, then installs plugins on the server and creates or updates pages, news, and vacancies. It does not install WordPress, change `wp-config.php`, or create users. Set `content: client`, `source`, and `documentRoot: public_html` for the account's main domain. A later run updates the same pages. The vacancies, pages, and translations in `client-website` are reset to their source values on every run; new vacancies added in the admin are left alone.

```bash
npm run content -- sites/client.yaml
```

```bash
npm run layout -- sites/site.yaml
```

`site` runs those steps in order: DNS, subdomain, database, WordPress, theme, layout, content, and HTTPS. A site with `template` skips the Kadence theme step. A site with `content: client` skips Kadence and layout, then runs `content`. A step that is already done stays unchanged. The command stops at the first failure, and the next run continues from the remaining work. `setup` stays separate. For the main domain (`documentRoot: public_html`, `content: client`), `site` skips the subdomain, database, and WordPress steps, because the hosting already installed WordPress there, and runs DNS, content, and HTTPS only. A main-domain site file without `content: client` is rejected.

```bash
npm run site -- sites/site.yaml
```

`destroy` removes only the site in the YAML file. It deletes that hostname's A record when the address matches, its MySQL database and user, its cPanel subdomain, and `public_html/<label>`. It then removes that site's database and WordPress keys from `.env`. It does not delete the Cloudflare zone, the main domain, other DNS records, other databases, or the hosting account. Type the hostname when asked. `--yes` skips that question. It refuses the main domain (`documentRoot: public_html` or a two-label hostname) before any change.

```bash
npm run destroy -- sites/site.yaml
```

Exit code `0` means the checks passed or the DNS record was created, updated, or already correct. Exit code `1` means a check or the Cloudflare API failed. Exit code `2` means setup was cancelled, `.env` or the site file is missing, or the command name is unknown.

The private key stays on this machine. `.env` stores only its path and is gitignored.
