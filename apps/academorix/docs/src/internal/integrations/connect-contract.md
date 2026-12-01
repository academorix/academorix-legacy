# Connect contract: plugin / app <-> Academorix

One file the WordPress plugin, the Shopify app and the backend all follow. Boards: `EmbedWordPress`,
`EmbedShopify` ("Connect: an admin says yes", "Connected", "When the key doesn't fit"), and the console's
`EmbedUsage` / `EmbedKeys`. Owner of this file: the connect lane (w10-connect). A change goes through it.

## The rule

A plugin or app asks to connect ONE shop address to an academy. An academy admin says yes in the **console**
(never on a public site host: a site host never sets or reads the console's session cookie, and the sites
Worker drops `Cookie` and `Authorization`). Yes adds the shop's address to the allowed sites of a NEW
publishable key, recorded in the audit log. The plugin or app then holds **the publishable key** (public
by design, safe in page source) and the connection's **left proof** (below), which does one thing only: it lets
the shop tell Academorix it left, so the console can believe it. It never holds a secret key, a session or a
token that can do more than show the academy's public widgets.

The only other values a plugin handles are the two one-time values of a connect attempt (`code`, `poll`),
which expire 10 minutes after they are made and are useless afterwards. Keep them in memory or a short-lived
store (the admin page's memory, a WordPress transient with a 10 minute life, the Shopify app's session
storage), never in an option, metafield or file that outlives the attempt, and never log them or send them to
the shop's server.

The **left proof** is different: it lives as long as the connection, so it is kept with the key (a WordPress
option, the Shopify app installation's metafield) and sent only to address 4. Keep it where only the shop's
admins and the plugin's own code can read it: never in page source a visitor sees, never in a theme setting, never
in a log, never in a public metafield in the clear (the Shopify app seals it with its client secret). Forget it
when the connection ends (Disconnect, uninstall, a new key).

## The approval page: in the console

Decision: the approval page lives in the console, at `<console>/connect/wordpress` and
`<console>/connect/shopify` (a console route, outside the console shell, like `/desktop/authorize`). It looks
exactly like the board's page (the signed-in person, the question, three lines, Cancel and Allow). The board
draws it in a browser on the academy's site host; only the address differs, so the session never touches a
public host. The plugin never builds this address: the server returns it as `approveUrl`.

Signed out: the console signs the person in and comes back to the same address. Nothing is approved by
opening the address: the person presses Allow.

## Addresses

`<api>` is the API origin of the environment the academy's site lives in, read from the site's own host
(`apps/sites/sites/wrangler.jsonc` has one API per environment, and a key only exists in its own environment):

| Site host | `<api>` |
| --- | --- |
| `*.sites.academorix.com` and an academy's own domain | `https://api.academorix.com` (production) |
| `*.sites-staging.academorix.com` | `https://staging.api.academorix.com` (staging) |
| `*.sites.academorix.online` | `https://api.academorix.online` (the UAE staging) |

The WordPress plugin makes this choice in `academorix_widgets_api_origin_for_host()` (a PHP test pins each
row).

**Default region.** Only the UAE cell is live today, so the table above is the whole of it: a site's host
names the environment, and the API answers for the default region (the UAE). There is no region in the
request and none in the answer, and a plugin or app must not send one or guess one. When a second region
opens (ADR 0046, phase 1), the request code and the publishable key gain the region tag, and the plugin
follows the key's tag to the region's own host (`api.<region>.academorix.com`); until then a key made
through this contract belongs to the default region. (Do not confuse this with `requestRegion` below: that
is a coarse country name the approval page shows to the admin, not a region of the platform.) All bodies are JSON; all answers are JSON. No cookies, no
`Authorization`, no API key: these four are public on purpose (start, poll, left, and the existing
`widget-access`).

Who calls them: the plugin's admin page in the admin's own browser, or the plugin's server. A browser call is
`fetch` with `credentials: "omit"` and `Content-Type: application/json`. The API answers any origin that sends
no credentials (`Access-Control-Allow-Origin: *`, the preflight for a JSON body included: Encore's default
`allow_origins_without_credentials`, which `services/encore.app` does not narrow), so a WordPress admin page on
the shop's own origin can call them directly. A call that carries credentials gets no CORS answer.

### 1. Start: `POST <api>/sites/connect/requests`

Request:

```json
{
  "platform": "wordpress",
  "shop": "https://www.elitesports.example",
  "returnPath": "/wp-admin/options-general.php?page=academorix"
}
```

- `platform`: `wordpress` or `shopify`.
- `shop`: the shop's own public address. A bare host gets `https://`. It must be an `https` origin with no
  path, query or user name, a public name (never an IP, `localhost` or an Academorix address) and never a
  wildcard. For Shopify send the storefront's public address (`https://shop.elitesports.example`), not the
  `*.myshopify.com` admin address, unless the shop has no other address.
- `returnPath` (optional): where "Back to your site" leads after the answer, a path on `shop` that starts with
  one `/` (at most 200 characters, no `//`, no scheme).

Answer `200`:

```json
{
  "code": "kJ3…(43 characters)",
  "poll": "Zp9…(43 characters)",
  "approveUrl": "https://app.academorix.com/connect/wordpress?code=kJ3…",
  "expiresAt": "2026-11-16T10:30:00.000Z"
}
```

`code` is random (32 bytes, base64url), single use and expires 10 minutes after it is made (`expiresAt`).
`poll` is a second random value only the plugin holds: it is what reads the answer, so a copied address cannot.
The server stores a SHA-256 of each, never the values. Open `approveUrl` in the admin's browser (a new tab, or
the Shopify admin's redirect to a top-level window). Limits: 20 starts an hour per IP, 6 per shop address per
10 minutes (`429`, code `rate_limited`). Bad input: `400` with a code `marketing_connect_platform`,
`marketing_connect_shop_<problem>` (`empty`, `address`, `https`, `path`, `host`, `wildcard`) or
`marketing_connect_return_path`.

### 2. Poll: `POST <api>/sites/connect/poll`

Request `{ "code": "…", "poll": "…" }`, every 2 to 3 seconds, until `expiresAt`. Limit 400 per 10 minutes per code (and 1200 per 10 minutes per address).

| `state` | Meaning | What the plugin shows |
| --- | --- | --- |
| `pending` | nobody has answered yet | "Waiting for an admin in Academorix" with a Cancel |
| `declined` | the admin pressed Cancel | back to the Connect button |
| `expired` | 10 minutes passed, or the code or poll is unknown (the same answer for both) | "That took too long. Connect again." |
| `approved` | the admin pressed Allow | the Connected card (below) |

`approved` also carries:

```json
{
  "state": "approved",
  "key": "pk_live_ae1_7Gq2………Hc9L",
  "kind": "live",
  "shop": "https://www.elitesports.example",
  "academyName": "Elite Sports Academy",
  "siteHost": "elitesports.sites.academorix.com",
  "approvedByName": "Mariam Saleh",   // only when the admin chose to show their name
  "approvedAt": "2026-11-14T07:20:00.000Z",
  "leftProof": "Vq4…(43 characters)"
}
```

`approvedByName` is **optional**: it is present only when the approving admin chose to show their name to
the shop's side (`showApproverName`, below; the default is that it is not shown), and absent from the answer
otherwise. A plugin must work without it.

`leftProof` is the connection's left proof (43 base64url characters, the shape of `code`): send it back on
address 4 so the console believes "the shop left". It is the same on every poll of one request (Academorix works
it out from your `poll` value, so a lost answer is simply read again) and Academorix keeps only its SHA-256. It is
present on the approved answer of the request that made or renewed the connection; it is **absent** when a newer
Allow of the same shop replaced this request (that newer request's poll carries the proof), and from an API older
than this field. A plugin must work without it: `left` without a proof is recorded and shown nowhere.

The plugin saves `key`, `shop`, `academyName`, `siteHost`, `approvedByName` (when present), `approvedAt` and
`leftProof` (when present; see the rule above for where it may live) the first time it sees `approved`, then
forgets `code` and `poll`. The answer stays readable until
`expiresAt`. The Connected card draws: status "Connected" and `academyName`; Key (the prefix, `…`, the last
four); This site (`shop` host) with "On the key's allowed sites"; "Connected by `approvedByName` ·
`approvedAt`" (the shop's own timezone and language) only when the name came; "Manage widgets in
Academorix"; Disconnect.

### 3. Is it still connected? Use the existing `GET <api>/sites/widget-access?host=<siteHost>&key=<key>`

Answers `{ "sites": ["https://www.elitesports.example", …], "test": false }` while the key works, or `404`
(`not_found`) when the key is stopped, rotated out or not this academy's. Compare the shop's own origin with
`sites` (an exact origin, or `https://*.example.com` for one more label). Not on the list, or `404`, is the
board's "When the key doesn't fit": "This site isn't on the key's allowed sites. Visitors see a link to your
website instead." with "Fix in Academorix" (opens `https://<siteHost>`'s console via the console address the
plugin already has, or the Keys screen at `<console>/website/widgets?tab=keys`), and for a stopped key "The key
was revoked on <date>. Connect again to show widgets." with Connect. Check at most once an hour and when the
settings page opens.

### 4. Tell Academorix the shop left: `POST <api>/sites/connect/left`

Request:

```json
{
  "host": "<siteHost>",
  "key": "<key>",
  "shop": "<shop>",
  "leftProof": "<leftProof from the approved poll>"
}
```

Sent when the admin presses Disconnect in the plugin, and when the Shopify app is uninstalled (its
`app/uninstalled` webhook). Answer is always `{ "ok": true }` and never says whether anything matched or whether
the proof was right. It changes nothing about access: it only marks the connection "the shop disconnected". The
plugin forgets its own copy of the key and of the proof at the same time.

**Proven or not.** This address is public, so Academorix believes it only with the proof: when `leftProof` matches
the connection's (compared timing-safe with the SHA-256 Academorix kept), the mark is **proven**, and the console
shows "<shop> left on <date>. Remove its address from the key." and offers the admin the one-click Disconnect that
removes the address from the key. Without `leftProof`, or with a wrong one, the call is recorded **unproven** and
the console shows nothing: a warning on a call anyone could send would nudge an admin to cut a shop off. An
unproven call never undoes a proven mark. A connection made before this field existed has no proof, so its `left`
stays unproven until the shop connects again. (A public call cannot safely remove an address either way: the key
and the shop's address are both public, so anyone could cut an academy's site off.)

A new Allow of the same shop (the shop connected again) renews the connection on the same key: the new request's
poll carries a new proof, the old proof stops proving anything, and an old mark is cleared.

Disconnect in the console (an admin, in Academorix) removes the shop's address from the key's allowed sites
and, when that leaves the key with no site, stops the key. The plugin finds out through address 3.

## What the approval page reads and sends (console only, never a plugin)

These two calls are the console's, made with the admin's own session; a plugin or app never calls them and
sends no new field because of them.

- **Read before Allow** (`GET /marketing/site/widget-connect?code=…`, the console's approval page). The answer
  gains `requestRegion`: `string | null`, a coarse country name taken from the edge's country header
  ("United Arab Emirates"), or `null` when the edge did not say. It is never the address, never a city and
  never stored with the request. The page shows it as "Asked from <country>" so an admin can see a request
  that does not come from where they expect; `null` shows no line.
- **Allow** (`approveWidgetConnect`). The call takes `showApproverName`: `boolean`, default `false`. Only when
  it is `true` does the poll's `approved` answer carry `approvedByName` (and so the plugin's "Connected by"
  line); the console offers it as an unticked choice on the approval page. The audit log always records who
  approved, whatever this choice is.

## Names the console writes

The new key is named `WordPress site` (platform `wordpress`) or `Shop` (platform `shopify`), kind `live`,
sites `[shop]`, created by the approving admin. Audit actions: `site.widget_connection_approved`,
`site.widget_connection_removed` (the key's first characters, the shop's address, who; never a whole key).
A shop already connected on a working key of that academy is not given a second key: Allow answers with the
same connection, renewed (a new left proof for the new request, the old mark cleared). Disconnect in the console
forgets the connection's proof with the connection.

## What this file does not settle

- Where the plugin zip and the Shopify app are installed from: the builders say in their READMEs; the console's
  Install steps say "search Academorix widgets" and carry no address of ours.
- The loader (`data-key`, the elements, `/embed/v1/loader.js`) is unchanged: `apps/sites/sites/public/embed/`.

## Shopify

The theme extension (`shopify/academorix-widgets`) has no server and no Connect step: the merchant pastes the
site address and the publishable key into the block's settings. That by-hand route is what the console's
Shopify card shows and it stays as the fallback. A small embedded app beside it
(`shopify/academorix-app`, its own README) is the one-click route: it follows this contract, uses only the
public endpoints above (start, poll, left) and holds the publishable key and the connection's left proof (sealed
with the app's client secret, never in the clear), and it sends `/sites/connect/left` with the proof on Leave and
when the app is uninstalled. It sends no new field because of the console notes above. The
EmbedShopify board's "Connect: an admin says yes" screen is the console's approval page, the same one the
plugin uses.
