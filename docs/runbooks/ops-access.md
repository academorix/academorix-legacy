# Ops access: Cloudflare Access on every Ops host

ACA-2140 (part 1 of ACA-2139, "Ops staff access"). Owner steps only: an agent never does any step on this
page. It changes who can open the Ops console, so you do it yourself, in the dashboards named below.

**What this sets up.** One Cloudflare Access application stands in front of the three Ops hosts:

| Host | Environment | How the request reaches the Ops Worker |
| --- | --- | --- |
| `ops.academorix.com` | production | Custom Domain of `academorix-operator`, later the edge Worker (`apps/edge`, ACA-2088) |
| `staging.ops.academorix.com` | staging | the edge Worker (`apps/edge`), binding `OPS` → `academorix-operator-staging` |
| `ops.academorix.online` | staging-aws (UAE) | zone route of `academorix-operator-staging-aws` on the `academorix.online` zone |

`ops.academorix.online` is on another zone (`academorix.online`), not on `academorix.com`, so the edge Worker
never serves it; it is retired once the edge owns the Ops routes (ACA-2088). Until then it stays in the same
Access application.

**What the code already does (ACA-2140).** The Ops Worker has no `workers.dev` address and no preview URLs in
any environment (`apps/operator/wrangler.jsonc`: `workers_dev: false`, `preview_urls: false`), so the hosts
above are the only way in. The edge test (`apps/edge/src/edge.test.ts`, "ACA-2140") proves that only
`ops.academorix.com` (production) and `staging.ops.academorix.com` (staging) reach the Ops binding, and that
look-alike hosts (`ops-x.`, `a.ops.`, a `workers.dev` host, an IP address) do not. The dev environment has no
Ops address at all.

**The token check (ACA-2141, part 3).** The Ops Worker (`apps/operator/worker/access.ts`) verifies the Access
token (`Cf-Access-Jwt-Assertion`: RS256 signature against `https://<team>/cdn-cgi/access/certs`, issuer, your
AUD tag, expiry) on every request, before it serves a page or forwards `/api/*`, using the two values you save
in step 4. The API keeps its own operator checks (roster, second factor) as well.

**Rules for every step.**

- No secret value goes into this repository, a ticket, a chat or a screenshot. The Zoho client secret is
  typed into Cloudflare only.
- This page holds no email address. The addresses of the `Ops staff` group and of the break-glass
  list are typed into Cloudflare only, by you.
- Do the steps in order. Step 5 (verify) must pass before you tell anyone the Ops console is open.

Time: about 60 minutes · Dashboards: Zoho Accounts, Cloudflare Zero Trust, Infisical · Profile: none

## Step 1. Zoho: create the login client

Zoho is the staff login (OpenID Connect). You create the client in Zoho; Cloudflare uses it.

1. In Cloudflare, find your team domain first: <https://one.dash.cloudflare.com> → account **Academorix** →
   **Settings** → **Custom Pages** (older dashboards: **Settings** → **General**) → **Team domain**. It looks
   like `<team>.cloudflareaccess.com`. Note it; you need it below and in step 4.
2. Open the Zoho API console of the data centre your Zoho organisation lives in (the one you sign in to Zoho
   Mail with): <https://api-console.zoho.com> for `.com`, or the same address ending `.eu`, `.in`, `.com.au`,
   `.jp`, `.sa` or `.ca`. Sign in as a Zoho organisation admin.
3. **Add Client** (or **Get Started** the first time) → **Server-based Applications** → **Create Now**.
4. Fill in:
   - **Client Name**: `Cloudflare Access (Academorix Ops)`
   - **Homepage URL**: `https://<team>.cloudflareaccess.com`
   - **Authorized Redirect URIs**: `https://<team>.cloudflareaccess.com/cdn-cgi/access/callback`
5. **Create**. Zoho shows the **Client ID** and **Client Secret** on the **Client Secret** tab. Leave this tab
   open for step 2; copy each value straight into Cloudflare. Don't paste them anywhere else.
6. **Settings** tab of the client: if it offers **Multi-DC**, turn it **off** (only your data centre's staff
   should sign in).

## Step 2. Cloudflare Zero Trust: the two login methods

1. <https://one.dash.cloudflare.com> → account **Academorix** → **Integrations** → **Identity providers**
   (older dashboards: **Settings** → **Authentication** → **Login methods**) → **Add new** (or **Add an
   identity provider**) → **OpenID Connect**.
2. Fill in, using your Zoho accounts domain (`accounts.zoho.com`, or `accounts.zoho.eu` and so on, the same
   data centre as step 1):
   - **Name**: `Zoho`
   - **App ID**: the Zoho **Client ID**
   - **Client secret**: the Zoho **Client Secret**
   - **Auth URL**: `https://accounts.zoho.com/oauth/v2/auth`
   - **Token URL**: `https://accounts.zoho.com/oauth/v2/token`
   - **Certificate URL**: `https://accounts.zoho.com/oauth/v2/keys`
   - **Proof Key for Code Exchange (PKCE)**: on
   - **OIDC Claims**: leave empty; **Scopes**: `openid email profile` (Cloudflare adds `openid email
     profile` by default; keep exactly these)
3. **Save** → **Test** next to `Zoho`. Sign in with your own `@figentra.com` Zoho account. The test page
   must show **Your connection works!** and your email address in the claims. Close the Zoho tab from step 1.
4. One-time PIN is the fallback: in the same list, if **One-time PIN** is not there, **Add new** →
   **One-time PIN** → **Save**. It needs no settings.
5. Leave any other login method as it is, but don't use it for Ops (step 3 picks only these two).

## Step 3. Cloudflare Zero Trust: one Access application for the three hosts

### 3.1 The `Ops staff` group and the two policies

Only the named people get in, not every `@figentra.com` address.

1. Zero Trust → **Access** → **Access groups** (newer dashboards: **Access controls** → **Rule groups**) →
   **Add a group**:
   - **Group name**: `Ops staff`
   - **Include** → **Selector** *Emails* → one value per person, exactly these two: the owner's address and
     Qossai's address (their Zoho `@figentra.com` addresses). Nobody else, no *Emails ending in* rule.
   - **Save**. Adding or removing a person later is done here only (6.2, 6.4).
2. Zero Trust → **Access** → **Policies** → **Add a policy**.
3. First policy:
   - **Policy name**: `Ops staff (Zoho)`
   - **Action**: **Allow**
   - **Session duration**: **Same as application session timeout**
   - **Add include** → **Selector** *Access groups* (or *Rule groups*) → **Value** `Ops staff`. Add no other
     include.
   - **Add require** → **Selector** *Login Methods* → **Value** `Zoho`.
   - **Save**.

   Passing Access only opens the Ops console's own sign-in page: its own login and second factor, and the
   operator roster, still apply behind Access.
4. Second policy, the break-glass one:
   - **Policy name**: `Ops break-glass (OTP, emergencies only)`
   - **Action**: **Allow**
   - **Session duration**: `1 hour`
   - **Add include** → **Selector** *Emails* → the break-glass addresses, one per value. Keep the list to
     one or two addresses. Use an address whose mailbox is **not** on Zoho, so it still works when Zoho is
     down.
   - **Add require** → **Selector** *Login Methods* → **Value** `One-time PIN`.
   - **Save**.

Break-glass is for an emergency only: Zoho is down or a Zoho account is locked while Ops must be reached.
Every use is reported to the team the same day (who, when, why) in a Linear issue on team ACA, and the
person signs out (step 6.3) when done.

### 3.2 The application

1. Zero Trust → **Access** → **Applications** → **Add an application** → **Self-hosted**.
2. **Application name**: `Academorix Ops`. **Session Duration**: `8 hours`.
3. **Add public hostname** three times:
   - **Subdomain** `ops`, **Domain** `academorix.com`, **Path** empty
   - **Subdomain** `staging.ops`, **Domain** `academorix.com`, **Path** empty
   - **Subdomain** `ops`, **Domain** `academorix.online`, **Path** empty
4. **Access policies** → **Select existing policies** → tick `Ops staff (Zoho)` and
   `Ops break-glass (OTP, emergencies only)` → **Confirm**. Order: `Ops staff (Zoho)` first. Add no other
   policy: no **Bypass**, no **Service Auth**, no *Everyone* include.
5. **Login methods**: turn **Accept all available identity providers** off; tick only `Zoho` and
   `One-time PIN`. **Instant Auth**: off (so people see both choices).
6. **Next** to the experience settings: **App Launcher visibility** on is fine. Leave the block page as
   Cloudflare's default.
7. **Next** to the advanced settings → **Cookie settings**:
   - **Same Site Attribute**: `Lax`
   - **Enable HTTP Only**: on
   - **Enable Binding Cookie**: on
   - **Enable automatic cloudflared authentication**: off
   - **Browser rendering**: off
   - **CORS**: leave off (the Ops page and its API calls are on the same host).
8. **Save** (or **Add application**).
9. **Service tokens**: none. Zero Trust → **Access** → **Service auth** → **Service Tokens** must not list a
   token for Ops, and the application has no Service Auth policy. Nothing automated signs in to Ops.

If **Domain** does not offer `academorix.online`, that zone is in another Cloudflare account. Then make a
second application the same way in that account for `ops.academorix.online` only, and save its AUD tag as
well (step 4, the `_ONLINE` name).

## Step 4. Save the AUD tag and the team domain in Infisical

ACA-2141 needs these two values to check the Access token. They are not passwords, but they are kept with
the other settings, never in the repository.

1. Zero Trust → **Access** → **Applications** → `Academorix Ops` → **Configure** → **Overview** (or
   **Basic information**) → **Application Audience (AUD) Tag** → copy.
2. <https://eu.infisical.com> → project **academorix-legacy** → environment **Production** → folder
   `/apps/operator` (create the folder if it does not exist: **Add folder** → `apps`, then inside it
   `operator`, like `/apps/web`) → **Add secret**:
   - `CF_ACCESS_AUD_OPS` = the AUD tag
   - `CF_ACCESS_TEAM_DOMAIN` = `<team>.cloudflareaccess.com` (the host only, no `https://`)
3. Do the same in environment **Staging**, folder `/apps/operator`, with the same two values (one application
   covers all three hosts, so it is one AUD tag). If step 3.2 needed a second application for
   `academorix.online`, add `CF_ACCESS_AUD_OPS_ONLINE` with that application's tag in **Staging** only.
4. Sync them into the Ops Workers (a human runs this on a machine signed in to Infisical and Cloudflare; values
   are never printed). From the repository root:

   ```bash
   bash tools/scripts/secrets/sync-to-worker.sh prod "" operator            # ops.academorix.com
   bash tools/scripts/secrets/sync-to-worker.sh staging staging operator    # staging.ops.academorix.com
   bash tools/scripts/secrets/sync-to-worker.sh staging staging-aws operator  # ops.academorix.online
   ```

   `OPS_CLAIM_SECRET` (ACA-2141) is the one real secret here: the key the Ops Worker signs the "this request passed
   Access" claim with. You generate it once (`openssl rand -base64 32`), save it in Infisical `/apps/operator` in each
   environment, and give the API the same value as the Encore secret `OpsClaimSecret` (set it in Infisical
   `/services/backend`, sync it, as in `integrations-and-secrets.md`). Never type it anywhere else. Each prints `set  CF_ACCESS_AUD_OPS  ->  worker academorix-operator...` and the same for
   `CF_ACCESS_TEAM_DOMAIN`; a `missing` line for `CF_ACCESS_AUD_OPS_ONLINE` is fine unless step 3.2 needed
   a second application.

   **Do this BEFORE the Ops Worker with the token check (ACA-2141) is deployed.** From that deploy on, the
   Ops Worker fails closed: with either value missing, or the Access keys unreachable, every request answers
   `503 Ops is unavailable.`; a request without a valid Access token answers `403 Forbidden.`. Nothing is let
   through "until it is configured". Only the dev Worker (no public address) has the check off
   (`ACCESS_MODE` in `apps/operator/wrangler.jsonc`).

   **Order of the secrets and the deploys (do not swap it).** `OpsClaimSecret` must be set on the API (Encore) AND
   `OPS_CLAIM_SECRET` on the Worker, with the same value, in an environment BEFORE the API version that checks the
   claim is deployed there. From that API deploy on, staging and production grant operator authority only to a
   request carrying a valid claim; a missing or different `OpsClaimSecret` means nobody is an operator in that
   environment (it fails closed: every Ops screen answers as if the person were not an operator), and the Worker
   without `OPS_CLAIM_SECRET` forwards no claim. So: (1) generate the value and save it in Infisical for the API
   and for the Worker; (2) sync it to the API's Encore secret and to the Worker (the commands above); (3) deploy the
   Worker; (4) deploy the API; (5) run step 5. Encore PR previews and the development environment do not need it.
   To rotate, set `OpsClaimSecret` to `new,old`, change the Worker's `OPS_CLAIM_SECRET` to `new`, then drop `old`.

### First operators (ACA-2142)

Cloudflare Access only lets people reach the Ops page; who may act as an **operator** is the Ops roster in the API. On a
new environment it is empty. Before step 5, set the secret `OpsBootstrapOperators` (Infisical `/services/backend`,
then the sync script, never `encore secret set` by hand) to the email addresses of the first one to five operators (the
same people as the `Ops staff` group). Each must already have a **verified** Academorix account: sign up and confirm
the address first. Within about 10 minutes the cron `ops-bootstrap` adds them (once; it never applies again, even if
everyone is removed later) and each gets seven days to set up a second factor on first sign-in. Nobody can add an
operator without being one: there is no other way in.

## Step 5. Verify

Use a private (incognito) browser window for each check, and close it between checks.

1. Open each of `https://ops.academorix.com`, `https://staging.ops.academorix.com` and
   `https://ops.academorix.online`. Each must show the Cloudflare Access login with two choices, **Zoho** and
   **One-time PIN**, never the Ops console itself.
2. On one host choose **Zoho** and sign in with the Zoho account of a person in the `Ops staff` group. The Ops
   console's own sign-in page opens. (The Ops console then asks for its own login and second factor, as
   before.)
3. In a new private window choose **One-time PIN** and enter an address that is **not** on the break-glass
   list. Access must refuse it: either no code arrives, or the code ends on **That account does not have
   access**.
4. In a new private window choose **Zoho** and sign in with a `@figentra.com` Zoho account that is **not** in
   the `Ops staff` group (or, if you have none, skip this and rely on check 3). Access must refuse it.
5. In a new private window choose **One-time PIN** with a break-glass address. The code arrives and the Ops
   sign-in page opens. Sign out afterwards (step 6.3).
6. From a terminal, the same without a browser (no login, so each must be sent to Access):

   ```bash
   for h in ops.academorix.com staging.ops.academorix.com ops.academorix.online; do
     curl -sS -o /dev/null -w "%{http_code} %{redirect_url} $h\n" "https://$h/"
   done
   # The Ops Worker of every environment (apps/operator/wrangler.jsonc names) on workers.dev.
   for w in academorix-operator academorix-operator-staging academorix-operator-staging-aws \
     academorix-operator-dev; do
     curl -sS -o /dev/null -w "%{http_code} $w.academorix.workers.dev\n" "https://$w.academorix.workers.dev/"
   done
   ```

**What you should see**

- Three `302` lines whose redirect goes to `https://<team>.cloudflareaccess.com/cdn-cgi/access/login/...`.
- Four `workers.dev` lines (production, staging, staging-aws, dev), none of them a `200` (Cloudflare answers
  an error for a Worker whose `workers.dev` address is off, or the host does not resolve and curl prints
  `000`).
- Checks 1 to 5 as described.

**If it fails**

- A host shows the Ops console without the Access login: Access does not cover it. Check its public hostname
  in the application (step 3.2, point 3). Fix it before anyone else visits.
- `Zoho` gives an error after the Zoho login: the redirect URI in Zoho does not match
  `https://<team>.cloudflareaccess.com/cdn-cgi/access/callback` exactly, or the accounts domain is from
  another data centre than the client.
- A person in the `Ops staff` group is refused: the first policy requires *Login Methods* `Zoho` and the
  person picked One-time PIN, or the email Zoho sends is not the one in the group. **Test** the login method
  (step 2.3) to see the email Zoho sends.
- A `workers.dev` address answers `200`: that Ops Worker was deployed before ACA-2140 landed. Its next deploy
  turns it off; until then tell the build lane.

## Step 6. Break-glass, offboarding and the quarterly review

### 6.1 Using break-glass

Only when Zoho is down or a Zoho account is locked and Ops is needed now. Sign in with **One-time PIN** with a
break-glass address. The session lasts 1 hour. Open a Linear issue on team ACA the same day: when, why, what
was done in Ops, and when the person signed out. No personal data in the issue beyond the role.

### 6.2 Offboarding (someone leaves the Ops team)

Do all three, in this order, the same day:

1. **Zoho**: Zoho Mail admin console → **Users** → the person → **Deactivate** (or remove them). From now on
   they cannot pass the `Zoho` login method. A session they already have lasts until it expires (at most
   8 hours).
2. **Cloudflare Access**: Zero Trust → **My Team** → **Users** → the person → **Revoke session**. This ends
   their Access session at once instead of at its expiry. Then **Access groups** → `Ops staff` → remove their
   address → **Save**. If they are on the break-glass list, remove their address from the `Ops break-glass`
   policy (step 3.1) → **Save**.
3. **Ops roster**: in the Ops console → **Operators** → the person → **Remove** with a reason (this is
   `removeOperatorRoster` / `removeOperator` in `services/platform/support`, which takes them off the roster
   ends the support sessions they had open and takes away their operator rights). The removal stays in
   **Change history** (the operator trail).

### 6.3 Signing out of Access

`https://<team>.cloudflareaccess.com/cdn-cgi/access/logout`, or the Ops host followed by
`/cdn-cgi/access/logout`.

### 6.4 Quarterly review (January, April, July, October)

1. Zero Trust → **Access** → **Access groups** and **Policies**: the `Ops staff` group lists exactly the people
   who still work on Ops (by email, no *Emails ending in* rule), the first policy includes only that group,
   the break-glass list is still one or two addresses, both still needed.
2. Zero Trust → **Logs** → **Access**: filter on the application `Academorix Ops` for the last 90 days. Every
   One-time PIN sign-in must match a break-glass Linear issue (6.1).
3. Ops console → **Operators** (the roster, `listOperators`) and **Change history**: everyone listed still works
   on Ops; everyone who left was removed (6.2) and their Zoho account is off.
4. Zoho Mail admin console → **Users**: nobody who left the Ops team is still active with a `@figentra.com`
   address.
5. Record the review as a Linear issue on team ACA titled `Ops access review <yyyy> Q<n>`: date, who
   reviewed (role), counts only (operators on the roster, break-glass addresses, One-time PIN sign-ins, people
   removed) and any fix made. No names or addresses in the issue. Close it when the fixes are done.

### 6.5 Operator identities, never an academy guest account

Operators help an academy or an organization only with their operator identity (the Ops console and a support
grant, which opens an audited Impersonation Session), never with an academy account added as a guest. An
organization that requires single sign-on refuses a guest holding an owner, admin or settings-managing role at
grant time and at every sign-in (`ORGANIZATION_GUEST_ROLE_REFUSED`, which points here), so such an account
can't sign in at all; ask the academy for a support grant instead.

## Step 7. Maintenance break-glass application (ACA-2928)

**Who does it.** The CTO (Idris), in the **Academorix** Cloudflare account, through the Cloudflare API with the
bodies below (the repository does not manage Access in code; agents make no Cloudflare writes). The owner then
signs in once on staging (`docs/runbooks/incident.md` section 5, "Setting up break-glass").

**What it is.** Turning maintenance mode ON from Ops while the API is down (`docs/runbooks/incident.md` section 5)
is its own Access application on one path of the two Ops hosts. It is the most specific match on that path, so it
wins over `Academorix Ops` there and only there. Its policy is an email allow list: the owner and the named
operators, typed into Cloudflare only (this page holds no address). The Academorix account's login methods
(One-time PIN, Cloudflare account login) send no groups, so the list is by email, not by group. The Ops Worker
checks the token against `https://academorix.cloudflareaccess.com/cdn-cgi/access/certs` and this application's
AUD tag (`BREAK_GLASS_ACCESS_AUD`, `apps/operator/wrangler.jsonc` `vars`); empty = break-glass off.

1. The policy (`{account_id}` = the Academorix account's id; one `include` line per allowed address):

   `POST https://api.cloudflare.com/client/v4/accounts/{account_id}/access/policies`

   ```json
   {
     "name": "Ops maintenance break-glass",
     "decision": "allow",
     "include": [{ "email": { "email": "<allowed address 1>" } }, { "email": { "email": "<allowed address 2>" } }],
     "session_duration": "1h"
   }
   ```

   Keep `result.id` as `BREAK_GLASS_POLICY_ID`. No *Everyone*, no *Emails ending in*, no **Bypass**, no service
   token.

2. The application:

   `POST https://api.cloudflare.com/client/v4/accounts/{account_id}/access/apps`

   ```json
   {
     "name": "Academorix Ops maintenance break-glass",
     "type": "self_hosted",
     "domain": "ops.academorix.com/ops-maintenance/break-glass",
     "destinations": [
       { "type": "public", "uri": "ops.academorix.com/ops-maintenance/break-glass" },
       { "type": "public", "uri": "staging.ops.academorix.com/ops-maintenance/break-glass" }
     ],
     "session_duration": "1h",
     "app_launcher_visible": false,
     "http_only_cookie_attribute": true,
     "same_site_cookie_attribute": "lax",
     "policies": [{ "id": "<BREAK_GLASS_POLICY_ID>", "precedence": 1 }]
   }
   ```

   `result.aud` is the AUD tag. It is configuration, not a secret: it goes into `BREAK_GLASS_ACCESS_AUD` for
   staging first, then production (`incident.md` section 5, steps 2 and 4).

3. Check: `GET .../access/apps/{app_id}` lists both destinations and only `BREAK_GLASS_POLICY_ID`. Then the owner's
   sign-in on staging (`incident.md` section 5, step 3).

Removing someone (6.2) includes this policy: take their address off it the same day. The quarterly review (6.4)
lists its addresses' count with the break-glass list's.
