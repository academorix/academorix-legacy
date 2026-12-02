# Cloudflare Stream: owner checklist (community video)

Spec 055 (PR 874), ADR 0034. Community clips, live streams and replays run on Cloudflare Stream.
Everything else in the community (feed, stories with photos, comments, reactions) works without it.

**Data residency.** The owner wants all data kept in the UAE (Encore environments `staging-aws`
and `production-aws`, AWS me-central-1). Cloudflare Stream stores and serves video from Cloudflare's own
global network, not in the UAE. So for an academy whose data must stay in the UAE, video stays off
(`CloudflareStream` = `off`) unless Cloudflare confirms in writing that Stream video can be kept
in-region. Posts, photos and comments stay in the UAE backend either way
(`apps/academorix/docs/src/internal/policies/dpia-academy-community.md`, risk 11).

> **Warning: do not set a real `CloudflareStream` value in production yet.** The secret is
> platform-wide, not per academy. A valid value turns community video on for **every academy
> whose community is ready** and **stores that academy's children's video outside the UAE** on
> Cloudflare's network. Since 2026-11-15 the registry (`services/community/community/src/modules/live/services/registry.service.ts`)
> also needs the platform flag `community.video.available` (off in every environment, platform only,
> not tenant-overridable): with the flag off a valid secret still leaves video off, and video already
> stored can always be deleted. Turn the flag on only with the owner's written decision on residency
> (Cloudflare's in-region confirmation, or an accepted exception) and the signed community privacy
> assessment. Setting the secret alone does nothing; the flag alone does nothing either.

Values are never written here, in a file, a test, a log or a chat. Only names. The API token, the
signing key and the stream key of a live session are secrets. The account id, the customer code
and a video id are not.

## 0. Before anything: the secret must exist everywhere

The backend declares `secret("CloudflareStream")`. Encore refuses to provision an environment while
a declared secret is undefined, so **every environment needs a value before the community code
deploys**. Where video should stay off, the value is the single word `off`.

1. Open Infisical → project Academorix → each environment (`dev`, `staging`, `prod`) → path
   `/services/backend`. The Encore environments `staging-aws` and `production-aws` are assumed to read
   Infisical `staging` and `prod` (no separate Infisical environment for them); if they get their
   own, add `CloudflareStream` there too.
2. If `CloudflareStream` is missing, add it with the value `off`. Save.
   Use `off`, not an empty value: the sync below skips a secret that is empty when you name it.
3. Sync it (section 5).

Video stays off until a full value replaces `off` (`services/community/community/src/modules/live/services/registry.service.ts`).

## 1. Turn Stream on for the account

1. Sign in at `https://dash.cloudflare.com` and choose the Academorix account.
2. In the left menu open **Stream** (it may sit under **Media**).
3. Follow the prompt to subscribe. Stream is billed for minutes stored and minutes delivered
   (`apps/academorix/docs/src/internal/specs/055-academy-community/design.md` §9). Note the plan you picked.
4. Copy the **Account ID**: account home → the menu (⋯) on the account's row → **Copy account ID**
   (or any zone's **Overview** page, API section). It is 32 letters and digits.

## 2. Find the customer code

1. Stream → **Videos** (or **Live inputs**). Open any video or live input.
2. Its playback address reads `customer-<CODE>.cloudflarestream.com`. The part between
   `customer-` and `.cloudflarestream.com` is the customer code.
3. If Stream is empty, upload any short test clip with no people in it (Stream → Videos →
   Upload), read the address, then delete the clip.

## 3. Create the API token (Stream: Edit on this account, nothing else)

1. Top right → **My Profile** → **API Tokens** → **Create Token**.
2. At the bottom, **Create Custom Token** → **Get started**.
3. Token name: `academorix-stream-<environment>` (for example `academorix-stream-prod`). One token
   per environment is recommended, so one can be revoked without touching the others.
4. **Permissions**: one row only: **Account** → **Stream** → **Edit**.
5. **Account Resources**: **Include** → the Academorix account. Not "All accounts".
6. Leave **Zone Resources** empty (Stream is an account permission). Leave Client IP filtering
   empty. TTL: optional; if you set an end date, add a calendar reminder to rotate it.
7. **Continue to summary** → check it says "Stream: Edit" on the one account → **Create Token**.
8. The token is shown once. Keep the page open and go straight to section 4. Do not paste it
   anywhere else.

## 4. Build the secret value with the script

From the repository root, on a Mac (it uses `pbcopy`; on Linux `wl-copy`):

```bash
pnpm academorix secrets cloudflare-stream-setup
```

What it does (`packages/academorix/cli/src/core/scripts/secrets/cloudflare-stream-setup.sh`):

1. Checks that `curl`, `jq` and a clipboard tool are installed.
2. Asks for the **account id** (checks it is 32 hex characters) and the **customer code** (letters
   and digits only).
3. Asks for the **API token**. Typing is hidden.
4. Calls Cloudflare once: `POST /accounts/<account id>/stream/keys`, which creates a new **signing
   key** for this environment. Cloudflare returns its private key once; the script keeps it in a
   shell variable only. If Cloudflare refuses, the token lacks Stream: Edit on this account.
5. Puts **one line on the clipboard**:
   `accountId|customerCode|apiToken|keyId|pemBase64` (five values, `|` between them, the private
   key base64-encoded). Nothing is printed, written to a file or put on a command line.
6. Prints only the signing key id (not secret) and the next steps.

Run it once per environment. Each run creates a new signing key at Cloudflare.

## 5. Paste into Infisical and sync to Encore

1. Infisical → project Academorix → the environment → `/services/backend`.
2. Open `CloudflareStream` (it exists from section 0) → replace `off` with the clipboard → Save.
3. Copy something else straight away, so the value leaves your clipboard.
4. Sync that one secret to Encore (`packages/academorix/cli/src/core/scripts/secrets/sync-to-encore.sh`; staging must be
   targeted by environment, `apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md`):

   ```bash
   # development (the smoke test in section 6 runs here)
   pnpm academorix secrets sync-to-encore dev dev CloudflareStream
   # staging
   pnpm academorix secrets sync-to-encore staging env=staging CloudflareStream
   # production
   pnpm academorix secrets sync-to-encore prod prod CloudflareStream
   # UAE staging (AWS me-central-1; assumes it reads Infisical staging)
   pnpm academorix secrets sync-to-encore staging env=staging-aws CloudflareStream
   # UAE production (AWS me-central-1; assumes it reads Infisical prod)
   pnpm academorix secrets sync-to-encore prod env=production-aws CloudflareStream
   ```

   For `staging-aws` and `production-aws`, keep the value `off` unless Cloudflare has confirmed in
   writing that Stream video can be kept in the UAE (data residency, above). Two things to watch:
   - `staging-aws` is a development-type environment and `production-aws` a production-type one
     (`services/platform/service-kit/env-config.ts`). `dev dev` sets the value for every development-type
     environment and `prod prod` for every production-type one, so without its own value
     `staging-aws` takes the development value and `production-aws` the production value. A
     per-environment value (`env=`) outranks the per-type one, so always run the `env=staging-aws`
     and `env=production-aws` lines too.
   - Those lines copy what Infisical `staging` and `prod` hold. Run them while that value is `off`.
     If Infisical already holds a full value there, the UAE environment would get it: stop and set
     `off` for that one environment instead (a separate Infisical value, or by hand in Encore).

5. Check the name is set (names only, never values):
   `pnpm academorix secrets doctor --type development --env staging`, and the same with
   `--env staging-aws`, and `--type production --env production-aws`.
6. A new value reaches running code after the next deploy (CI `backend.yml`).

**Order:** development first, then the smoke test, then staging and production only after the
DPIA condition for video is met (`apps/academorix/docs/src/internal/policies/dpia-academy-community.md`, risk 6: Cloudflare's
terms cover Stream and the privacy notice names Cloudflare for video). `staging-aws` and
`production-aws` also need risk 11's condition: Cloudflare's written confirmation that Stream video can
be kept in the UAE.

## 6. Real-account smoke test

There is **no script** for this in the repository. `services/community/community/src/modules/video/__tests__/cloudflare.test.ts`
tests the adapter with an injected `fetch`, never a real account, and ADR 0034 records that no
call has yet reached a real Cloudflare account. So the first run is by hand, in a **development
cloud environment**:

- the `community` module is **on in staging and off in production** (owner decision 2026-11-15:
  production waits for the owner's signature on the community privacy assessment, CD-9). Any cloud
  environment that is not production reads as staging for flags (`selectEnvName` in
  `services/platform/service-kit/env-config.ts`, `flagEnv` in `services/platform/config/src/modules/flags/services/store.service.ts`). A Platform
  Operator switches it on for a production test academy only, once the academy has the moderation
  contact and safeguarding lead below;
- with a valid `CloudflareStream` value AND the platform flag `community.video.available` on, the
  real provider is used in any environment (`registry.ts`); without the flag it is not;
- cron jobs (the purge) run in cloud environments, not under `encore run`.

Use test content only: no real child, no real academy.

### You need

- the development console and a mobile development build pointed at the same environment
  (clips are uploaded from the mobile composer; the console composer takes photos only);
- a test academy with a **moderation contact** (Console → Settings → Privacy → Community) and at
  least **one person on the safeguarding lead rota** (Console → Settings → Safeguarding); without
  both, posting, clips and live are refused;
- a staff account that can post and go live (owner or admin), and a second account (a guardian in
  the same team);
- a short video, under 60 seconds, with no people in it;
- a streaming app on a computer, for example OBS.

### Steps

1. **Video is on.** Mobile → Community → New post: "Add video (up to 60s)" is offered. (If it
   isn't, the secret is not a valid value or the deploy has not happened.)
2. **Request a clip upload.** Pick the test video. The app asks the server for an upload address
   (`POST /community/clips`). Cloudflare → Stream → Videos: a new video appears. Open it: its
   metadata holds the academy id and `community_clip` only (no name), and signed URLs are required.
3. **Upload.** The app sends the file straight to Cloudflare. The video goes from processing to
   ready in the dashboard.
4. **Post it.** Tag nobody, tick "no athletes are shown", choose the test team, publish. The post
   may show "preparing" until Cloudflare is ready.
5. **Play it with a signed URL.** Sign in as the guardian, open the post: the clip plays.
6. **Check a bare address is refused.** In a terminal, with the customer code and the video id from
   the dashboard (neither is secret):
   `curl -sI https://customer-<CODE>.cloudflarestream.com/<VIDEO_ID>/manifest/video.m3u8`
   It must not answer `200`.
7. **Start a live input.** Console → Communication → Community → **Go live** → pick the test team,
   a title → **Start live session**. The **Server address** and **Stream key** are shown once.
   Copy them into OBS (Settings → Stream → Service: Custom) and start streaming. Do not paste the
   stream key anywhere else. Cloudflare → Stream → Live inputs: a new input shows as connected.
8. **Watch it.** As the guardian, open the live session: it plays within a few seconds.
9. **Optional: pause.** As the guardian, Report → Child safety. Viewers see "paused for review".
   As the safeguarding lead, open the moderation queue and approve: it resumes. (A link already
   issued keeps working for up to 15 minutes; this is expected, DPIA risk 5.)
10. **End it.** Console → **End stream**. Cloudflare: the input is disabled; a recording appears
    under Videos. As the guardian, the replay plays.
11. **Confirm deletion.**
    - Set "Days a live stream replay stays" to `0` (Console → Settings → Privacy → Community,
      `community.live.replayDays`), then run a second short stream (steps 7 and 10). On **End
      stream** the live input and its recordings are deleted at Cloudflare at once. Check Live
      inputs and Videos.
    - Request a clip upload and do not post it. After a day, plus up to an hour for the hourly
      purge (`community-purge`), it is gone from Cloudflare.
    - A removed post's clip goes 30 days after removal, and a replay at the end of its window;
      these need not be waited for.
12. **Clean up.** Delete the test post, then delete any test videos and live inputs left in the
    Cloudflare dashboard. Put replay days back to 7. Stop OBS.

Tell the launch session the date and the result, so ADR 0034 ("no call has been made to a real
Cloudflare account") and the DPIA can be updated.

## Turning video off again

Set `CloudflareStream` to `off` in Infisical for that environment, sync it (section 5, with
`env=staging-aws` or `env=production-aws` for the UAE environments) and deploy. The clients hide clip upload and Go live.

With the secret `off` the service can no longer reach Cloudflare. The purges and academy erasure
then skip the video they would have deleted, and it stays in the account. So turning video off for
good is two steps:

1. Set the secret `off`, sync it and deploy.
2. Delete what is left in the dashboard: Stream → Videos (select all → Delete) and Stream → Live
   inputs (each → Delete).

Then revoke the API token (My Profile → API Tokens → the token → Delete). Don't revoke it while the
secret still holds it: every delete then fails (next section).

## An academy stuck in `erasing`

Community deletes an erased academy's video at Cloudflare before its rows (clips, replays, live
inputs). A "not found" answer counts as deleted. Any other error (a revoked or expired token, an
outage) stops the erasure before a row is deleted, so the references survive. The subscription
`community-tenant-erasure` then retries with backoff (1 minute doubling to 6 hours, 40 tries,
about eight days). Each failure logs the error
`community erasure: a video provider delete failed; the academy stays erasing until a retry succeeds`
with the academy's `tenantId`, and tenancy keeps the academy in `erasing` until community reports.

1. Find the cause in the error: usually a 401 or 403, which means the token was revoked or lost
   Stream: Edit.
2. Fix the token (sections 3 to 5) and deploy. The next retry succeeds, and the academy flips to
   `erased` within the hour.
3. If the eight days have passed, the message is dead-lettered. There is no re-drive tool yet:
   ask the launch session to publish tenancy's `tenant-erasure-requested` v1 with `kind: "due"`
   for that academy again. Every service's handler is idempotent, so the ones already done change
   nothing.

Before community's first deploy in an environment, check that no academy is already erasing
(`SELECT count(*) FROM tenants WHERE status = 'erasing'` on tenancy's database gives 0). An academy
that started erasing before community existed never gets community's receipt unless `due` is
published again (step 3).
