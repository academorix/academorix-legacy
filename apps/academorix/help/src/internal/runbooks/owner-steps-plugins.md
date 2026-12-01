# Owner steps: the WordPress plugin and the Shopify app

What only the owner can do to publish **Academorix widgets** on WordPress.org and **Academorix** on the Shopify App
Store, click by click. Agents build, test and package; the owner opens the accounts, holds the passwords, submits and
answers the reviewers. Row SITE-T38 (Linear ACA-1069).

**Never paste a password, SVN password, client id, client secret or token** into a chat, a Linear comment, a commit or
this file. The Shopify client id and secret go straight into Infisical (step S4); nothing else in these steps is a
secret. Where a step says "tell the lead", a one-line Linear comment on ACA-1069 is enough.

| Part | Where the code is | What it needs from the owner |
| --- | --- | --- |
| WordPress plugin `academorix-widgets` | `packages/shared/integrations/wordpress/` (`build.sh` makes the zip) | a WordPress.org account with two-step sign-in, the submission, the SVN password, the release commits |
| Shopify app + theme extension | `packages/shared/integrations/shopify/academorix-app/` (embedded app, a Worker) and `packages/shared/integrations/shopify/academorix-widgets/` (theme blocks) | a Partner account, a development store, the app, its client id + secret in Infisical, `app deploy`, the listing and its review |
| Fallback: the zip on `/download` | `downloads.academorix.com` + the landing's `/download` | one yes to publish the zip before WordPress.org approves |

Until a listing is live, both work without it: the WordPress zip installs by **Plugins, Add New, Upload Plugin**, and
a Shopify shop can paste the site address and publishable key into each block (the "by hand" route in
`packages/shared/integrations/shopify/academorix-widgets/README.md`).

---

## WordPress.org

### W1. The account (once, about 10 minutes)

1. Open <https://login.wordpress.org/register>. Username: one the company keeps (not a person's name, it shows as the
   plugin's author on every listing; `academorix` if free). Email: a shared company mailbox that the owner reads
   (the plugin team writes there, and a missed email can stall the review for weeks).
2. Confirm the email, set the password, store it in the owner's password manager.
3. Open <https://profiles.wordpress.org/> (signed in), then **Edit profile**, **Account & Security**, and turn on
   **Two-Factor Authentication** (an authenticator app; keep the backup codes in the password manager). WordPress.org
   requires two-step sign-in for anyone who can commit to a plugin.
4. On the same page, **Generate SVN password** comes later (W5): the SVN password is not the sign-in password.

### W2. The zip to submit (agent work, the owner checks one thing)

The build lane runs, on the box:

```bash
bash packages/shared/integrations/wordpress/scripts/build.sh          # writes packages/shared/integrations/wordpress/dist/academorix-widgets-<version>.zip
node --test packages/shared/integrations/wordpress/__tests__/     # header, readme.txt and the zip's version agree
```

and the **Plugin Check** plugin (WordPress.org's own checker) over the zip in a test WordPress, with no error left.
The owner only checks that the version on the zip's name is the one the lead named, and that the zip is under 10 MB
(WordPress.org refuses a larger upload).

### W3. Submit (the owner, about 5 minutes)

1. Signed in, open <https://wordpress.org/plugins/developers/add/>.
2. Tick the boxes (the guidelines, that the plugin is GPL-compatible, that the account owner is the developer).
3. **Plugin slug:** WordPress.org takes it from the zip's `Plugin Name` header. The page shows the slug it will use
   before you press submit; it must read **`academorix-widgets`**. If it shows anything else, do not submit; tell the
   lead (the slug can never change after approval).
4. **Upload** the zip from W2, then **Upload**.
5. A confirmation email arrives within minutes, then the review. The queue is usually one to several weeks; the
   number of plugins ahead of yours is shown on the same page.

### W4. The review (the owner answers, agents fix)

- The reviewers write from `plugins@wordpress.org`. **Reply to that email** (never open a new thread): it keeps your
  place in the queue.
- Forward each review email's text to the lead (a Linear comment on ACA-1069). An agent fixes what they ask, runs
  W2 again, and hands back the new zip.
- The owner replies "Updated, the new zip is attached" with the new zip, or uploads it on the same submit page if
  the email says so. Answer within a week: a submission with no reply for long is closed and has to start again.
- Usual asks for a plugin like ours, already handled in the code: every call to an outside service named under
  `== External services ==` in `readme.txt` (the academy's site and its loader), no remote code loaded without the
  admin's choice, escaped output, nonces on every form, a unique prefix (`academorix_widgets_`).

### W5. After approval: the first release (the owner, about 20 minutes)

The approval email gives the SVN address: `https://plugins.svn.wordpress.org/academorix-widgets/`. WordPress.org
uses SVN, not git. On the owner's Mac:

1. **The SVN password:** <https://profiles.wordpress.org/> → **Edit profile** → **Account & Security** →
   **Generate SVN password**. Copy it into the password manager. The SVN user name is the WordPress.org username.
2. In a terminal (names the folder first; nothing here prints a password):

   ```bash
   cd ~/Projects/figentra/products/academorix-legacy
   mkdir -p .scratch/wp-svn && cd .scratch/wp-svn
   svn checkout https://plugins.svn.wordpress.org/academorix-widgets/ academorix-widgets
   ```

3. The build lane hands over a folder `release/` (the unzipped plugin) and `assets/` (W6). Copy them in:

   ```bash
   cd academorix-widgets
   rsync -a --delete <release folder>/ trunk/
   rsync -a <assets folder>/ assets/
   svn add --force trunk assets
   svn copy trunk tags/<version>         # <version> = the Stable tag in readme.txt, e.g. 1.0.0
   svn status                            # read it: only the plugin's own files, nothing from .scratch
   svn commit -m "Release <version>"     # asks for the username and the SVN password
   ```

4. The listing is at <https://wordpress.org/plugins/academorix-widgets/> within about 15 minutes. It shows the
   version from `trunk/readme.txt`'s **Stable tag**, so the tag folder and the Stable tag must agree (the W2 test
   checks the readme; the owner checks the `svn copy` name).
5. Tell the lead the listing is live. The landing's "WordPress plugin and Shopify app" row moves from "coming" to
   live, and `/download`'s fallback link (F2) points to the listing instead.

**Later releases:** the same three commands with the new version: update `trunk/`, `svn copy trunk tags/<new>`,
commit. Never edit an existing `tags/<version>` folder.

### W6. The listing's pictures (agent work, from the brand)

Pictures sit in the SVN `assets/` folder, not in the plugin. Brand art only (lime, the slanted speed bars, no words
drawn into the picture), made by the design lane:

| File | Size (px) | Notes |
| --- | --- | --- |
| `icon-256x256.png` | 256 × 256 | the mark on a solid brand background |
| `icon-128x128.png` | 128 × 128 | the same, smaller |
| `icon.svg` | vector | optional; WordPress.org prefers it when present |
| `banner-1544x500.png` | 1544 × 500 | the header on high-density screens |
| `banner-772x250.png` | 772 × 250 | the header |
| `banner-1544x500-rtl.png`, `banner-772x250-rtl.png` | as above | the mirrored header for right-to-left languages (Arabic) |
| `screenshot-1.png` … `screenshot-6.png` | up to 1280 wide, PNG or JPG | in the order of `== Screenshots ==` in `readme.txt`, one caption per line there |

Keep each file under 1 MB (WordPress.org's limit is higher, but the listing loads them all). Screenshots show the
settings screen (Settings, Academorix), the Connect step, a block in the block editor and a widget on a page, with
fixture data only, never a real child.

---

## Shopify

Shopify moved app set-up to the **Dev Dashboard** (<https://dev.shopify.com/dashboard>) in 2025; the **Partner
Dashboard** (<https://partners.shopify.com>) keeps the App Store listing, payouts and the review. If a link below
sends you from one to the other, follow it: the buttons have the same names.

### S1. The Partner account (once, about 10 minutes)

1. <https://www.shopify.com/partners>, **Join now**. Sign in with a Shopify account on the same shared company
   mailbox as W1.
2. **Business name:** the company's legal name exactly as the landing's legal pages give it (the company-name rule
   in `apps/academorix/landing/scripts/company-name-rule.mjs` is the source). **Website:** `https://academorix.com`.
3. Turn on two-step sign-in: account menu, **Account settings** (or **Security**), **Two-step authentication**.
4. **Settings**, **Payouts**: leave empty for now. The app is free (no charge, no Billing API), so payouts are not
   needed to list it.

### S2. A development store (once, 5 minutes)

1. Partner Dashboard, **Stores**, **Add store**, **Create development store**, purpose **To test and build apps**.
2. Name: `academorix-dev` (its address becomes `academorix-dev.myshopify.com`). Build version: the current one.
3. Keep its admin password in the password manager. This store is where the app and the blocks are tried before
   review; the reviewers also get its address (S7).

### S3. The app (the owner runs one CLI command, about 5 minutes)

The app's one configuration is `packages/shared/integrations/shopify/academorix-app/shopify.app.toml` (embedded, **no access
scopes**, the three privacy webhooks, the theme extension folder). Create and link the app from there, never from
`../academorix-widgets`:

```bash
cd ~/Projects/figentra/products/academorix-legacy/packages/integrations/shopify/academorix-app
npx --yes @shopify/cli@latest app config link
```

1. The CLI opens the browser to sign in: use the S1 account.
2. **Create this project as a new app?** Yes. **App name:** `Academorix`.
3. The CLI writes the new app's `client_id` into the toml. **Do not commit that line**: run
   `git restore shopify.app.toml` once S4 is done. The client id is not a password, but the repository rule is that
   no client id, secret or token is ever written into it; the Worker reads it from its secret instead.

### S4. The client id and secret into Infisical (never pasted anywhere else)

1. Dev Dashboard (or Partner Dashboard, **Apps**), the app **Academorix**, **Settings** (or **Client credentials**).
2. Copy **Client ID** straight into Infisical, project Academorix, folder `/apps/shopify-app`, as
   `SHOPIFY_API_KEY`, once for `staging` and once for `prod`.
3. **Client secret**, **Reveal**, copy into the same folder as `SHOPIFY_API_SECRET`. Close the tab.
4. Copy both into the Worker (values go from Infisical to `wrangler secret put` through stdin, never printed):

   ```bash
   cd ~/Projects/figentra/products/academorix-legacy
   pnpm academorix secrets sync-shopify-app staging
   ```

   (named in `packages/shared/integrations/shopify/academorix-app/README.md`, "Names and secrets"). If that script is not in your
   checkout yet, stop here and tell the lead; do not run `wrangler secret put` by hand.
5. Tell the lead "Shopify client id and secret are in Infisical" (no value). `GET /health` on the Worker then lists no
   missing name.

### S5. URLs and the first deploy (the owner, about 10 minutes)

1. The lead gives the Worker's address (staging first, e.g. `https://shopify-app.<staging host>`). In the app's
   **Configuration** (or in `shopify.app.toml` through the lead): **App URL** = that address, **Allowed redirection
   URL** = the same address. Embedded: on.
2. From `packages/shared/integrations/shopify/academorix-app`:

   ```bash
   npx --yes @shopify/cli@latest app deploy
   ```

   It uploads a new app version with the theme extension (`academorix-widgets`) and the privacy webhooks. Owner
   only: never an agent or CI (the app README says why).
3. If the CLI refuses the extension folder outside the app's own folder, stop and tell the lead (the fix is a move
   in the repo, not a change on the dashboard).

### S6. Try it on the development store (the owner or the tester, about 15 minutes)

1. Dev Dashboard, the app, **Test on development store** (or **Select store**), pick `academorix-dev`, **Install**.
2. Shopify admin, **Apps**, **Academorix**: the connect screen loads inside admin, in the admin's language (English,
   Arabic or Russian).
3. **Connect to Academorix** with the shop's address; approve in the console as an admin of a test academy; the
   screen shows **Connected** with the academy's name and the key's last four.
4. **Online Store**, **Themes**, **Customize**, **Add block**, **Academorix**, **Timetable**: the timetable shows with
   nothing pasted. Turn on the **Open-day banner** under **App embeds**.
5. **Leave** on the app screen, then uninstall the app: the console marks the shop as left.
6. Anything that differs, a sentence each to the lead. The app README lists the four things only a real store can
   prove (the metafield in the theme, the extension folder, App Bridge under the CSP, token exchange with no scopes).

### S7. The App Store listing (the owner fills, agents write the words)

Partner Dashboard, **Apps**, **Academorix**, **Distribution**, **Shopify App Store**, **Create listing** (English
first; Arabic after the English one is approved). The words come from the lead as a text file; the owner pastes them
and uploads the pictures.

| Field | What goes in | Size |
| --- | --- | --- |
| App icon | the mark on a solid brand background, no words, no rounded corners (Shopify rounds them) | 1200 × 1200 px, PNG or JPG |
| App name | `Academorix` | at most 30 characters |
| App card subtitle / introduction | one line on what the blocks do (timetable, trial booking, open days in your theme) | the form counts the limit |
| Feature media | one image (or a short video) of a block in a theme | 1600 × 900 px (16:9) |
| Desktop screenshots | the connect screen, the theme editor with a block, two or three blocks on a storefront | 1600 × 900 px, 3 to 6 |
| Mobile screenshots (optional) | a block on a phone | 900 × 1600 px |
| Pricing | **Free** | |
| Category | Store design (or the closest the form offers for theme blocks) | |
| Privacy policy URL | `https://academorix.com/legal/privacy` | |
| Support | the shared support mailbox and `https://help.academorix.com` | |
| Data | "This app does not collect customer data": no scopes, no protected customer data | |

Fixture data only on every picture, never a real child or academy. No words drawn into a picture beyond what the
screen itself shows.

### S8. Submit for review (the owner)

1. In the listing, **App testing information**: the development store's address, a staff account on it for the
   reviewer (Shopify admin, **Settings**, **Users and permissions**, **Add staff**), and a demo academy in Academorix
   whose admin can approve the connect (the lead creates it on staging and gives the sign-in through the password
   manager share, never in chat). Add a 2-minute screencast of S6 steps 2 to 4 (the lead records it on staging).
2. **Emergency developer contact:** the shared mailbox and the owner's phone.
3. **Submit for review.** Shopify's automated checks run first (they need the privacy webhooks answering 200 and the
   app loading embedded); the human review usually takes one to several weeks. Messages come by email and in the
   Partner Dashboard; send each one's text to the lead, as in W4.
4. Before submitting for real, the app's **App URL** must be the **production** Worker (S5 with `prod`), and S4
   step 4 run with `prod`. Production follows the production approval flow: the lead asks, the owner says yes.

---

## Fallback: the zip on `/download`

Until WordPress.org approves (and for sites that cannot install from the directory), the same zip is offered by Academorix:

- **F1. Where:** `https://downloads.academorix.com/wordpress/academorix-widgets-<version>.zip`, next to the desktop
  installers, with its SHA-256 in the same `SHA256SUMS.txt`. Uploaded by the release workflow, never by hand.
- **F2. On the landing:** `/download` gets a "WordPress plugin" row (the zip, its version and SHA-256, and the
  install line "Plugins, Add New, Upload Plugin"); once W5 is done the row links to the WordPress.org listing first
  and keeps the zip as the second link. The help centre's "Widgets on WordPress" page says the same.
- **F3. The owner's part:** one yes on ACA-1069 ("publish the WordPress zip on /download") before the first upload.
  The zip holds no key, no secret and no academy data (the W2 test checks the contents), so nothing else is needed.

Shopify has no zip fallback: a theme app extension only installs through the app. Until the listing is live, a shop
installs the app from a **custom distribution** link (Partner Dashboard, the app, **Distribution**, **Custom
distribution**, one link per shop; the owner makes each link on request), or uses the by-hand route.

## Checklist

- [ ] W1 WordPress.org account with two-step sign-in
- [ ] W3 submitted, slug `academorix-widgets`
- [ ] W4 review answered; approved
- [ ] W5 first release committed; listing live
- [ ] S1 Partner account with two-step sign-in
- [ ] S2 development store `academorix-dev`
- [ ] S3 app created and linked (toml change not committed)
- [ ] S4 client id + secret in Infisical `/apps/shopify-app` (staging, prod); synced to the Worker
- [ ] S5 App URL set; `app deploy` done
- [ ] S6 tried on the development store
- [ ] S7 listing filled
- [ ] S8 submitted; approved
- [ ] F3 yes to the zip on `/download`
