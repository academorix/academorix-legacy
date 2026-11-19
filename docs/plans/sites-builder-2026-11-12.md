# Plan: academy websites and the Website editor (sites-builder)

- Date: 2026-11-12. Author: the `sites-builder` worker (Claude Opus 5.5) for the "Academorix Launching" session.
- Branch: local `feat/sites-builder`, from `feat/seo-geo` at `d37897b0e`.
- Status: **revised after the independent review** (`.claude/worktrees/REVIEW-SITES-BUILDER-PLAN-2026-11-12.md`).
  Stages 1–3a are approved as revised here. **Stage 4 is a redesign awaiting its own review** (§8, §9).
- Inputs read: ADR-0021 with its amendments, `REVIEW-SEO-GEO-2026-11-12.md`, `SEO-GEO-AUDIT-2026-11-11.md`,
  `apps/sites`, `@academorix/domain/site`, marketing `site.ts` / `site-purge.ts`, tenancy `site-host.ts`, the
  console `website-editor.tsx`, `docs/standards/ui.md`, the flag catalogue, `services/platform/files`, presence
  and studio-sync notes, two read-only surveys of `integrate/launch`, and the design canvas export in
  `.claude/worktrees/site-builder-canvas/` (the canvas link itself does not open for this account).
- Owner decisions (through the launch session; the owner can reverse any):
  - **Option A**: one "Website" editor with Pages / Design / Brand tabs, a Settings drawer, one draft, one
    Publish, and the preview switcher Website / Mobile app / Email / Invoice.
  - Brand edits the single source of truth and carries its own permission.
  - Settings → Branding is untouched until the flag is on.
  - All of plan v1's open questions are accepted as recommended, except where the review decisions below
    override them.
  - This work ships behind flags, after the launch.

> **Day 1, everything on (owner, 15 Nov).** "Everything is enabled on day 1" replaces "behind flags, after
> the launch" above and the off defaults in §11 and §18.5. On in development, staging and production:
> `sites.builder`, `sites.renderer`, `sites.coedit` and `sites.widgets` (all still tenant-overridable), and
> on the sites Worker `SITES_WIDGETS=on` with `SITES_EMBED_FRAMING=keys` (frames open by publishable key or
> the console origin only) in production, staging and staging-aws. To turn one off: a Platform Operator
> sets the flag off on the academy's page in Ops (one academy) or on Ops → Flags (every academy), with a
> reason, no deploy; the widget frames go off per Worker by setting `SITES_WIDGETS` to "off" in
> `apps/sites/wrangler.jsonc` and deploying. Details: `apps/sites/README.md` "Day 1, everything on".

Marks: **[canvas]** drawn on the canvas · **[not drawn]** designed here, needs the owner's look ·
**[owner?]** open, with my recommendation.

---

## 0. Changes after review

Each finding was checked against the code at `feat/sites-builder` and the remote refs before changing the plan.

| Finding | Verified | What changed in this plan |
| --- | --- | --- |
| F1 live data publishes unchosen items and internal names | Yes. No source has a public flag. `events.title` and `venue` are free text. Team names are staff-written. | No "all" mode anywhere: every item is chosen per item, default empty (§4, §6). **Public labels are typed in the site document**, and nothing free-text from tenancy, scheduling or commerce is sent. Private sessions are excluded. Groups under 6 places get no schedule or availability. Trials show "Bookable" or nothing. Owning screens show "Shown on the website" (Stage 3a). Sentinel test over every free-text column (§14). |
| F2 image gate | Plan text | Stage 4 redesigned (§8): three choices; an audited declaration listed in Publish; copies made at Publish; preview from private storage; short max-age with new keys; withdrawal on archive, departure and erasure; the logo and share image behind the same gate. |
| F3 forms | Yes. `clientIpFrom` falls back to `X-Forwarded-For` (`services/lib/rate-limit.ts:56-59`). `trial_bookings.child_name` is NOT NULL (people migration 1:244). | Stage 4 redesigned (§9): Worker-only bearer, Origin check, signed timestamp and nonce, opaque trial key, a web trial is a request, redirect from the document, 12-month retention, no marketing tick, batched notifications, Turnstile from day one. |
| F4 v1 / v2 kept apart only by the console | Yes. `publishSite` returns early on `same(draft, published)` (`site.ts:180`). | Separate `/marketing/site/v2` endpoints. The old PUT refuses a v2 draft, and the old GET answers `canEdit: false` with the last v1 draft. Publish compares (document, renderer). `classic_published` / `classic_draft` columns. The Worker declares `accept=v2`. Deploy order. Both checks at publish, and the safety check again on read (§5, §11). |
| F5 freshness claim, no take-down | Yes. The Next fetch cache is stale-while-revalidate, and the purge is skipped without a token. | `/sites/data` is fetched `no-store` by the Worker, and marketing's cache is keyed on tenant + published version with a hard TTL. Source-change purges (team-changed, trial-session-changed, a plan deactivation) start in Stage 1. `PUT /marketing/site/unpublish`. A defined render when data fails. No freshness figure is promised beyond what is enforced (§6.1). |
| F6 the editor as a read path around permissions | Plan text | Selections are re-checked against the caller's grants on every v2 save, through internal checks in each owning service. Fees need commerce's plan-read permission. Preview shows what the token's user could select (§6.2, §10). |
| F7 brand publish order and authority | Plan text | Preflight the site first. Tenancy's apply takes tenant and user from AuthData and re-checks its own permission and entitlement. Apply is idempotent on the publish key. Results are reported separately. The half state is named. The staged draft is audited (§7.2). |
| F8 preview token | Plan text | Bound at mint to tenant, user and one validated console origin. Sent to the API in a header. Deleted on sign-out, Publish and permission change. A static same-origin bridge. The header exception applies only to a 200 (§10, R1). |
| F9 real time over-scoped | Plan text | **3b (Yjs, `site-sync`) moved to after launch.** 3a keeps presence avatars and "editing this section" markers only, has no audit per autosave, a 256 KB draft cap, and timed re-admission (§3, §13). |
| F10 migration number, flag-off claims, bundle | Yes. Marketing 11 exists on `origin/fix/round5-2026-10-25` (`11_ab_tests_imports`). | Numbers are reserved against `origin/*`: marketing **12**, files **9**, re-checked at merge. Gates are stated per unauthenticated endpoint. The classic identity test covers the whole document. The script test allows Next's own scripts only. Bundle and font budget in `smoke:cf` (§11, §14). |
| F11 coaches | Plan text | Coaches section **dropped** until its own design (§15). |
| F12 Register exposes `ten_…` | Yes. `/people/public/:tenantId/…` (`crm/registrations.ts:181, 427`). | Register is a typed link only until the enquiry form exists (Stage 4). The safety check refuses any link carrying an internal id pattern or `/people/public/` (§5.1). |
| F13 SEO | Plan text | Programme detail pages **dropped**. JSON-LD nodes only when complete (Event start with an offset from the zone). Academy-typed outbound links get `rel="nofollow ugc noopener noreferrer"`. Section anchors are prefixed `s-` (§4, §11). |

Also dropped from scope: `branding.localizedName`, programme detail pages, and type pairings beyond the vetted fonts. Kept
at the owner's request: the Mobile app / Email / Invoice samples. Decisions on the review's owner questions are in §16.

---

## 1. Constraints

| # | Constraint | Consequence |
| --- | --- | --- |
| K1 | Site hosts sit inside the console cookie domain. The Worker strips `Cookie`/`Authorization` and sets no cookie. | Nothing relies on a cookie. Preview, forms and data are authorised by host, or by a token sent in a header. |
| K2 | CSP: `connect-src 'self'`, `form-action 'self'`, `img-src 'self' https: data:`, `font-src 'self'`, `frame-ancestors 'none'`, plus XFO DENY. | Forms post to the Worker itself. Fonts are self-hosted. The preview exception is narrow (R1). Turnstile (Stage 4) needs its own scoped request (R6). |
| K3 | `script-src 'unsafe-inline'` remains (review R2). | No script from content. Public pages ship no client JS of ours. The preview bridge is a static same-origin file. |
| K4 | Images never point at our hosts (`httpsUrl`). | Public site images live on the storage provider's host (Stage 4). |
| K5 | `/sites/resolve` answers one `not_found`, with no tenant id. | Every public endpoint does the same, takes the tenant from the host, and returns no id that works elsewhere. |
| K6 | Dependency versions, the Worker entry, the headers and the SEO code belong to seo-geo. | Changes there are requests (§12). R1 and R2 are granted. |
| K7 | ONE source of truth for brand. | Brand lives in tenancy. Site-only design values are explicit and few (§7). |
| K8 | Off by default. The flag-off path behaves exactly as today. | Flags plus a publish-time renderer snapshot, the classic document kept byte for byte, and gates stated per endpoint (§11). |
| K9 | No personal data on a public site. | Every public label is typed in the site document. Live data is numbers, times, prices and keys only. Groups under 6 are not shown. There is a sentinel test (§14). |
| K10 | The base is `feat/seo-geo`, not `integrate/launch`. | Stage 2 needs the launch head merged (R3; the launch session sends it). |

---

## 2. What exists today (short)

- **Content and storage:** `SiteDocument` v1 (six section kinds, plain text per language), stored in
  marketing `site_documents` (draft + published + version).
- **Endpoints:** `GET|PUT /marketing/site`, `PUT /marketing/site/publish` (`site.content.edit`, audited),
  and the `site-purge.ts` purge.
- **Render:** `apps/sites` uses server components and plain CSS, with no client JS. It has a Worker smoke
  test (`smoke:cf`).
- **Brand:** tenancy `branding.theme` (on the launch branch; the `tenants.theme` column on this branch),
  `PATCH /tenancy/theme`, `settings.tenant.edit` + `academyBranding`. Consumers are listed in §7.1.
- **Live-data sources:**
  - Teams are tenancy `structure_teams`. A team snapshot includes age rule, registration window, plan
    price and branch name.
  - Recurring training is scheduling `series` (wall-time start, RRULE, zone).
  - Sessions are scheduling `events`, with kind `training|match|trial|private_session`, plus `bookable`
    and `capacity`.
  - Plans are commerce `membership_plans` (cadence, `price_minor`, currency, active).
  - Branches are tenancy `structure_nodes` (address, city, sports, optional location).
  - None of these has a public flag.
- **Leads and consent:** the academy CRM is in people (`leads`, `trial_bookings`, sign-in endpoints). The
  public registration flow is keyed by `:tenantId`. Consent lives in care/safety `consents` (no row means
  no). `feat/community` brings `safety.consent-changed` and CD-22.

---

## 3. The editor: one "Website" editor (Option A), Stage 3a

A full-screen console route, `/website`, behind `sites.builder`. These patterns are written into
`docs/standards/ui.md` **first**: the editor frame, the section list with drag handles, the section
library, the device-width preview, the preview switcher and the presence markers.

```
top bar: ← Back · name · [Draft · N unpublished changes] · Website|Mobile app|Email|Invoice ·
         Desktop|Tablet|Phone · Language ▾ · presence avatars · Undo · Redo · Settings · Publish
left 300 px: tabs Pages | Design | Brand        centre: preview         right 340 px: settings of the selection
```

- **Pages tab [canvas]:** page list (add, rename, reorder, hide, remove; home cannot be removed). Then the
  header row, the sections (drag handle, "Live data" tag, hidden marker), "+ Add section", and the footer row.
- **Design tab [canvas]:** style preset (Bold / Clean / Night) and light/dark (follow the visitor / light /
  dark). Type comes **only** from the vetted fonts (§7.3). It is site-only and applies to every page.
- **Brand tab [canvas OptionA]:** logo light/dark, icon, brand and second colour with the contrast check.
  It edits tenancy's branding through a staged copy (§7.2) and needs the brand permission. It is read-only
  otherwise, with the canvas line "Only the owner and admins can change the brand". The academy name shows
  read-only, with "Contact support to change your academy's name" (no rename; no name per language).
- **Settings drawer [not drawn]:**
  - site title and search text;
  - per-page title, search text, share image (typed `https` until Stage 4) and "don't index";
  - languages (on/off, default);
  - domain (read-only hosts and the primary host, with a link to Settings → Domains);
  - **Take the website offline** (unpublish, §6.1).
- **Section library [canvas AddSection]:** only the kinds that exist are listed (no "coming soon").
- **Pickers (F6):**
  - Each live section's item picker lists records through the **owning service's own console endpoint**,
    so it shows only what the editor may read.
  - Each chosen item gets a **public label** field (required, per language), prefilled with nothing.
  - The internal name shows beside it in the editor only.
  - The fees picker exists only for a caller with commerce's plan-read permission.
- **"Shown on the website" (F1):** the team, plan, trial and branch screens show a chip when the published
  site names that record. Marketing exposes `GET /marketing/site/references?kind=` (internal ids of
  chosen records, members with read access), and each owning screen reads it through its hook.
- **Drag and drop:** `@dnd-kit/sortable` (already in the console) with its keyboard sensor, a live-region
  announcement, a `•••` menu (Move up / down, Duplicate, Hide, Remove) and the same actions as a
  `ContextMenu`.
- **Undo / redo:** local operation history.
- **Autosave:**
  - Debounced at 800 ms against `PUT /marketing/site/v2` (optimistic version; a conflict reloads and says so).
  - **No audit per autosave.** One `site.draft_saved` per editing session (first save after 30 minutes
    idle or after a publish). Publish is audited as today.
  - The draft is capped at **256 KB** (in the safety check).
- **Presence (3a only):**
  - A `site` room in the presence service, admitted by a marketing internal access check
    (`site.content.edit` for the caller's tenant).
  - Avatars, and an "editing this section" marker that carries the section id only, if presence's
    `isContentFree` accepts a structural id. Otherwise the marker reads "editing this page".
  - Re-admission is re-checked every 60 s, so a removed permission drops the member.
  - No shared draft, no merge, no cursors.
- **Publish [not drawn]:** a `ConfirmDialog` with the change summary (`siteChanges`). Brand changes are
  listed apart: "applies to the app, emails and invoices". They are left out entirely when the publisher
  lacks the brand permission. The answer reports the site and the brand separately (§7.2).
- **Old editor:**
  - Settings → Website and Settings → Branding stay as they are while `sites.builder` is off.
  - With it on, each shows one `Notice` with "Open the Website editor".
  - A v2 draft makes the old GET answer `canEdit: false`, server-side (§5.2).
- **Phone width:** a read-only preview and Publish.

---

## 4. The section catalogue

Source: **doc** = typed in the site document. **live** = numbers, times, prices and keys read at render
time for items the academy **chose one by one** (never "all"). **brand** = tenancy branding. Every public
label is doc. Nothing free-text comes from tenancy, scheduling or commerce.

### Frame

| Part | Fields | Source | Stage |
| --- | --- | --- | --- |
| Announcement bar | text (≤ 120), optional link, hidden | doc | 1 |
| Header | logo + academy name (brand); links (≤ 8); optional button; language link; current page marked (`aria-current`); phone menu as `<details>` | doc + brand | 1 |
| Footer | tagline; links; language list; © year + name; "Powered by Academorix" (plain text) | doc + brand | 1 |

### Text and images

| Section | Fields | Stage |
| --- | --- | --- |
| Hero | eyebrow, heading, supporting line, background brand / pattern (CSS-drawn slanted bars in the academy's colours) / plain, layout start / centre / split, two buttons | 1 (photo: Stage 4) |
| Text | heading, body | 1 (image: Stage 4) |
| Feature list | heading, intro, items ≤ 12, tone plain / dark / brand | 1 |
| Numbers strip | ≤ 4 {value (≤ 12 chars), label}: the academy's own statements, never a live count | 1 |
| Questions and answers | ≤ 20 items, as `<details>`; `FAQPage` JSON-LD | 1 |
| Call to action | heading, line, two links, tone | 1 |
| Contact details (v1) | v1 fields; "Get directions" plain link from the address | 1 |
| Events, typed (v1) | unchanged | 1 |
| Gallery, partners | Stage 4 (redesign under review) | 4 |

### From your academy (live; each item chosen, each label typed)

| Section | Per chosen item (doc) | Live values sent | Excluded | Stage |
| --- | --- | --- | --- | --- |
| Programmes | team ref, **public name**, description (optional) | age range (age rule min/max), weekly slots (weekday, start, end), fee (plan `price_minor`, currency, cadence) only when `showFee` and the saver may read plans, availability word only for capacity ≥ 6 | teams with capacity < 6 or archived; team, plan and branch names; plan description | 1 |
| Weekly schedule | team ref, **public name** | weekday, start, end from active weekly series | `private_session` series, teams with capacity < 6, series titles, venues, coaches | 1 |
| Trials | event ref, **public label**, optional **place** text | wall-clock start/end in the academy zone, "Bookable" when `bookable` and not full (no count) | kinds other than `trial`, cancelled, past, event title, venue, notes | 1 |
| Fees | plan ref, **public name**, optional description | `price_minor`, currency, cadence | inactive plans, the plan's own name and description | 1 |
| Branches | branch ref, **public name**, **address** (typed) | sports (keys → `sport(key)` names), location rounded to 4 dp | the branch's stored name, address, facilities, capacity | 1 |

Register / Book buttons are **typed links** (a page or `https://`) until Stage 4's enquiry form exists
(F12). Programme detail pages and the coaches section are out of this plan (§15).

Common fields on every section: `id` (stable, `[a-z0-9_-]{2,24}`), `hidden`, `spacing`, and `anchor`
(slug; rendered as `id="s-<anchor>"`, so content never names an element the bridge or a script looks up).

---

## 5. `SiteDocument` v2, v1 compatibility, and the server-side split

### 5.1 Schema (in `@academorix/domain/site-v2`)

```ts
interface SiteDocumentV2 {
  schema: 2; defaultLocale: SiteLocale; locales: SiteLocale[];
  design: { preset: "bold" | "clean" | "night"; mode: "system" | "light" | "dark" };
  announcement: { text: SiteText; link: SiteLink | null; hidden?: boolean } | null;
  header: { links: SiteLink[]; button: SiteLink | null };
  footer: { links: SiteLink[]; tagline?: SiteText };
  pages: { id; path; title; hidden?; sections: SiteSectionV2[]; seo? }[];
  seo: SiteSeo;
}
/** A record the academy chose to show, with the name the public sees. */
interface SiteChoice { ref: string /* tea_ / pln_ / sco_ / evt_ — internal */; label: SiteText;
                       description?: SiteText; place?: SiteText; address?: SiteText }
// live sections carry `items: SiteChoice[]` (default []), never a mode
```

**The rule that decides safety versus completeness (F4):** anything that reaches an HTML attribute, a URL, an
id, a style or JSON-LD is **safety** and is checked on every save, at publish, and again on read. Required
text in the default language, existing link targets and non-empty choices are **completeness**, checked at
publish.

**Safety checks:**
- shapes, enums, limits and the 256 KB size;
- link schemes (page path, `https:`, `mailto:`, `tel:`), with no internal-id pattern
  (`/\b(ten|ath|per|usr|fil|gdn|stf)_/`) and no `/people/public/` in any link;
- ids, anchors and record-ref format;
- languages.

### 5.2 v1 → v2, and keeping them apart on the server (F4)

- `upgradeSite` is pure and total. v1 maps one to one onto v2 kinds with positional ids (`p0`, `p0s0`),
  the "clean" preset, and nothing invented. No stored row is rewritten.
- **Separate endpoints for the builder:**
  - `GET /marketing/site/v2` returns the draft as v2 (upgraded from v1 on the fly).
  - `PUT /marketing/site/v2` saves; it needs `sites.builder`, the safety check and the selection re-check (F6).
  - `PUT /marketing/site/v2/publish`.
  - `PUT /marketing/site/v2/revert` returns to the classic site, audited.
  - `PUT /marketing/site/unpublish` is audited and purges.
- **The old endpoints refuse v2:**
  - `PUT /marketing/site` answers `failed_precondition` when the stored draft is schema 2.
  - `GET /marketing/site` answers `canEdit: false` with the last v1 draft (`classic_draft`). The old editor
    already honours `canEdit`.
- **Migration (marketing 12)** adds three columns to `site_documents`:
  - `published_renderer` (NULL = classic, `v2`);
  - `classic_published`, the last v1 published document, kept at the first v2 publish;
  - `classic_draft`, the last v1 draft, kept at the first v2 save.
- **Publish compares (document, renderer)**, so turning on `sites.renderer` and publishing an unchanged v1
  site switches it. Revert restores `classic_published` with renderer NULL.
- **Publish checks:** the v2 publish runs safety and completeness. `publicSiteView` re-runs the safety
  check per section on read and drops any section that fails it (logged with the section id only).
- **The Worker states what it renders:** `GET /sites/resolve?host=&accept=v2`.
  - A caller without `accept=v2` (an older or rolled-back Worker) gets `classic_published` (or the v1
    `published`), else `not_found`.
  - A caller with it gets the v2 public view when the renderer is v2.
- **Deploy order:** Worker with the v2 renderer first, API second. Roll back the Worker only together with
  the `accept` fallback above (in place from the first API deploy).

### 5.3 Public projection

`publicSiteView` keeps **whitelisted keys only**, nested links and items included. It drops hidden pages,
sections and the announcement, and replaces each live section's `items` with nothing. The public labels
travel in the live payload, keyed by an opaque per-site key (§6.1). Test: no internal-id pattern and no
unknown stored key in any public answer.

---

## 6. The public read model (Stage 1)

### 6.1 `GET /sites/data?host=`

- **Access:** `auth: false`. Rate-limited per IP (`hitIp`) and per tenant. The tenant comes from the host.
- **Answers `not_found`** (same as resolve) for an unknown host, an unpublished site, a suspended academy,
  or a published document with no live section. That is the gate while the flags are off: nothing v2 can
  be published.
- **Answer:** `{ timeZone, sections: [{ sectionId, kind, items: [...] }] }`, with items as in §4.
  - Each item carries `key` = the first 12 base32 characters of HMAC-SHA256(per-tenant salt, ref). It is
    stable, works nowhere else, and is never the ref.
  - The salt is a random value stored in the academy's `site_documents` row. It is not an Encore secret,
    so no human value is needed. It must not be derivable from the ref.
  - The item's `label` / `description` / `place` / `address` are copied from the published document.
  - Money is integer minor units plus ISO currency.
- **Composition:**
  - Marketing calls **new internal whitelisted reads**, one per owning service: tenancy
    (`siteTeams`, `siteBranches`), scheduling (`siteWeeklySlots`, `siteTrials`), commerce (`sitePlans`).
  - Each takes `{ tenantId, refs }` from marketing (tenant from the resolved host) and returns typed
    numbers, times and enums only. No free-text column is selected (the SQL names its columns), and each
    has a test that the result keys are exactly the expected set.
- **Cache:**
  - Marketing caches the composed answer in Encore cache keyed **tenant + published version**, with a hard
    TTL of 120 s.
  - The Worker fetches `/sites/data` with `cache: "no-store"`, so there is no stale-while-revalidate for
    data.
  - Source changes drop marketing's entry and purge the hosts in Stage 1. Marketing subscribes to tenancy
    `team-changed` (archive), scheduling `trial-session-changed` and `session-changed` (cancel), and the
    plan deactivation through a new commerce topic `plan-changed` or a direct internal call from commerce
    (whichever commerce's owner prefers; named at build). The subscriber acts only when the record is
    referenced by the published document.
  - Un-choosing is a publish (it purges).
  - The purge is best effort (`SitesRevalidateToken` unset = no purge), and marketing's TTL is the hard
    bound on live values. **No other freshness figure is promised.** Published page text follows
    resolve's own 60 s cache plus the purge, as today.
- **When `/sites/data` fails:** the page renders 200 without its live sections. Each live section shows a
  short neutral line ("This list is not available right now"). The live JSON-LD nodes are omitted, the
  failure is logged (host and status only), and the answer carries `Cache-Control: no-store`.
- **Unpublish:** `PUT /marketing/site/unpublish` (`site.content.edit`, audited `site.unpublished`) sets
  `published` NULL (keeping `classic_*`), drops the cache and purges. After the next purge, or 60 s at
  most, resolve answers `not_found`.

### 6.2 Choosing is re-checked on the server (F6)

- Every v2 save re-checks each `ref` through the owning service's internal `siteChoicesAllowed({ refs })`.
  It is called **with the caller's AuthData**: tenancy for teams and branches within the caller's grants,
  scheduling for trial events within grants, commerce for plans (its plan-read permission).
- A ref the caller may not read is refused (`permission_denied`, naming the field).
- `showFee: true` needs the plan-read permission too.

### 6.3 Floors and words

- Capacity < 6 means the team is not shown in the schedule, programmes or availability.
- Availability words: "Places available" / "Few places left" (≤ 20 % left, only when capacity ≥ 10) /
  "Full", computed in tenancy from the registration window (`capacity`, `registered`) or the team capacity.
  No count leaves.
- Trials: "Bookable" or nothing.

---

## 7. Brand and theme

### 7.1 Who reads brand (`integrate/launch`)

| Consumer | Reads | Through |
| --- | --- | --- |
| Console theme, favicon | full theme | `/me/config` → `theme-sync.tsx` |
| Console switchers, avatars, documents | name, logoUrl, brandColor | tenancy snapshot |
| Signed-out screens (console, mobile) | name, logo pair, brandColor | `/config/bootstrap` |
| Mobile app | full theme, logo, brandColor, name | `/me/config` |
| Emails | name, logo, palette, contact, fromName, replyTo, shortName | `tenancy.brandingFor` → `email-frame.ts` |
| Invoice PDF | name, palette band / keyline, hosted logo | `brandingFor` |
| Certificates, till, wallet passes | name only | local copies / `brandingFor` |
| Academy sites | name, logoUrl, brandColor, theme.primary, theme.favicon | `/sites/resolve` |
| Landing pay page | name, logoUrl | `brandingFor` |
| Desktop app | none | n/a |

**R4 (fixed in Stage 1, its own commit):** an uploaded favicon is a `fil_…` ref that the public site
dropped. `/sites/resolve` now answers its `brand-assets` URL through a new internal files read, which
answers only for a clean `brand_logo` attached to that academy.

### 7.2 Brand tab: staged theme, one Publish (F7) — Stage 2

- **Staging:** tenancy setting `branding.themeDraft` (operator-only key) with its base version.
  `PATCH /tenancy/theme/draft` takes tenant and user from AuthData, requires `settings.tenant.edit` +
  `academyBranding`, validates, and is idempotent. It is **audited** (`settings.updated`, "Branding (staged)").
- **Publish order:**
  1. Marketing preflights everything on the site side: flag, version, safety and completeness, selection
     re-check.
  2. If the publisher holds the brand permission and a staged theme exists, marketing calls tenancy's
     `applyThemeDraft({ idempotencyKey })` **as the caller**. Tenancy reads tenant and user from AuthData,
     re-checks permission and entitlement, compares the base version, applies through the same code as
     `PATCH /tenancy/theme`, and is idempotent on the publish key.
  3. The site is published.
- **The answer is `{ site: ok | {error}, brand: ok | skipped | {error} }`.** The dialog reads, for example,
  "Brand applied. Website not published: …".
- **The only possible half state is brand-new / site-old.** It is accepted: the site reads the brand live,
  so the site shows the new brand on its old content.
- **The site reads the brand live.** A save on the old Branding page also changes the site immediately.
  "One draft" holds inside the editor, not for the old page (said in the editor's Brand tab note).

### 7.3 Design tab: site-only values

`{ preset: bold | clean | night; mode: system | light | dark }`, with fonts from the **vetted list only**:
- Barlow Condensed / Barlow, with Changa / Tajawal for Arabic, as the brand baseline. Russian falls back to
  system fonts, since Barlow has no Cyrillic.
- No other pairings in this plan.
- Colours come from the brand theme. From Stage 2 they are computed with `@academorix/theming`, if it
  builds for workerd within the budget (§11). Otherwise they stay on `apps/sites/lib/color.ts`
  (AA-checked), and that is reported.
- Shape follows `theme.radius`.

### 7.4 Preview switcher samples (kept at the owner's request) — Stage 2

Mobile app, Email and Invoice are **samples drawn from the staged theme** using the branding editor's
existing samples (on `integrate/launch`), plus an HTML invoice sample. They are labelled "Sample". A real PDF
preview is deferred.

---

## 8. Stage 4 redesign: images and the consent gate (for review; not approved to build)

1. **Three choices at upload, no fourth.** One is required:
   - **No people are shown.** A declaration.
   - **Only children from our roster, all tagged.** Each one is checked.
   - **Other people are shown** (children not on the roster, parents, staff without their own yes): the
     image **cannot be used** in this version. The UI says why.
2. **The declaration is an audit event:** `site.image_declared` records who, when, the declaration text
   version and the image id. Publish's dialog lists "N photos declared as showing no people, by <name>".
3. **Tagged children:**
   - Each needs Consent Centre photo = yes AND marketing = yes. No decision means no.
   - This is CD-22's consent core: shared from `feat/community` if merged by then, else duplicated with a
     note.
   - Tagging needs the existing roster read permission.
   - Refusals are reported **at save** with a total count, never per tag action.
4. **Every public image goes through the gate:** gallery, hero, text, partners, the **share images**
   (from Stage 4 a `SiteImageRef`; existing typed URLs stay readable, not editable in the editor), and the
   **Brand logo upload** (it carries the "no people" declaration).
5. **Public copies are made at Publish** for the images the published document references, under a **new
   random key**. Anything no longer referenced is deleted at Publish.
6. **Preview** serves draft images from private storage through the preview token route, `no-store`.
7. **Public objects** are WebP variants only (EXIF stripped by decoding), with
   `Cache-Control: public, max-age=300`, never `immutable`. Before any image ships, staging must confirm
   the bucket is not listable, its host is outside `academorix.com`, and what CDN cache sits in front.
8. **Withdrawal** fires on any of:
   - consent withdrawn (photo or marketing);
   - athlete archived, departed or erased;
   - a sweep **every hour**.

   It deletes the public objects, marks the image withdrawn, purges the hosts, audits (ids only), and tells
   owners and admins (no child name). A **re-publish uses a new key.** An **athlete erasure handler**
   removes tags from `site_images`.
9. **Plain words** in the UI and the consent text: removal stops new views; it cannot recall copies others
   saved.
10. **Storage:** marketing `site_images` (migration number reserved at build against `origin/*`) and files
    purpose `site_image` (files migration **9** only if a constraint is needed). No SVG.

## 9. Stage 4 redesign: forms (for review; not approved to build)

1. **Turnstile from day one.**
   - A Cloudflare Turnstile widget on form pages only.
   - It needs a scoped CSP request: `script-src` / `frame-src` `https://challenges.cloudflare.com` on pages
     with a visible form section (R6).
   - The site key is a public config value; the secret is an Encore `secret()` set by the owner.
2. **Only the sites Worker may call `POST /sites/forms`:**
   - a bearer secret by name (`SitesFormsToken`, the `SitesRevalidateToken` pattern; value set by the
     owner);
   - the forwarded visitor IP is trusted only with that bearer;
   - the Worker requires `Origin` equal to the site origin.
3. **The form must exist:** the API refuses unless the published document has a visible form section of
   that kind.
4. **Signed fields:** the timestamp and nonce are HMAC-signed per render and per host (a named secret set
   by the owner). Form pages are `Cache-Control: no-store`. Too fast, replayed or expired means dropped.
5. **Opaque trial key:** the trial is named by the §6.1 per-tenant HMAC key, never a position.
6. **A web trial is a request:** status `requested`, takes **no seat**, and waits for staff.
   `trial_bookings.child_name` becomes nullable for source `website` (people migration, number reserved
   at build).
7. **Redirects:** success is a 303 to a path from the published document. An error re-renders the form
   (200, `no-store`); `?error=` is an enumerated code. No personal data in a URL, no echo store.
8. **Fields:** parent's name, email and/or phone, child's age band, programme key, message (≤ 1,000).
   **No marketing tick.**
9. **Notice:** above the button, with a link to the academy's privacy page: "<Academy> will use these
   details to answer you. Kept for 12 months unless you join."
10. **Retention and erasure:** an unconverted website lead is purged after **12 months**. An erasure route
    by email or phone runs from the console (`leads.manage`).
11. **Staff notifications are batched:** one per academy per 15 minutes, with a count and no child detail.
12. **Creates** a people lead (`source = website`) through `people.createWebsiteLead`. **Never** an
    account, guardian, athlete or child record.

---

## 10. Preview (Stage 3a; R1 granted)

- **Minting:** `POST /marketing/site/v2/preview` (`site.content.edit`, `sites.builder`). The token is
  32 random bytes in marketing's cache for 10 minutes, bound to `{ tenant, user, consoleOrigin }`.
  - `consoleOrigin` is the mint call's own `Origin`, accepted only if it is exactly one of the
    environment's console origins: the academy's workspace host `https://<slug>.academorix.com` or
    `console.` in production, the staging console host in staging, `http://localhost:<port>` in
    development.
  - Never a wildcard, never a site host.
  - Renewal extends the same token when the request presents it in `X-Preview-Token`; only the
    token's hash is stored, so a renewal without it mints a new token.
  - Sign-out (the console calls `DELETE …/preview`), Publish, and a permission change (re-checked on every
    read through iam's internal permission check) end it.
- **View handle (review H1):** the token never rides a URL. The console sends it in a header to
  `POST /marketing/site/v2/preview/view` (`sensitive`, `sites.builder`), which validates it as the
  read would and answers `{ handle, expiresAt }`: 24 random bytes, base64url (32 characters), kept 60 s
  under its SHA-256 and bound to the token's grant hash. Several handles may live at once. DELETE ends
  the grant, so its handles stop resolving. Mint, view and the read are `sensitive: true`.
- **Route on the Worker:** `/~preview/<handle>/<path>`. The Worker sends the handle to the API in
  `X-Preview-Token` (`GET /sites/preview?host=`), never in a query; a raw token there is `not_found`.
  Our code never logs the path. Cloudflare's request log records URLs, which now hold only a handle
  that is dead after 60 s. Preview pages send `Referrer-Policy: no-referrer` (review L3).
- **Answer:**
  - The API checks that the token's tenant equals the host's tenant.
  - It returns the draft through `upgradeSite` → `publicSiteView` with live data for the draft's choices,
    i.e. what the token's user could choose (F6).
  - An invalid or expired token answers `not_found` **before any draft is read**.
- **R1 (on this branch, independently reviewed before merge):**
  - **Path:** only for a pathname matching `^/(?:(?:en|ar|ru)/)?~preview/`.
  - **Status:** only on a **200** answer.
  - **Headers:**
    - `Referrer-Policy: no-referrer`;
    - `frame-ancestors <the token's console origin>` (passed from the API answer, re-validated against
      the env list in the Worker), and no `X-Frame-Options`;
    - `Cache-Control: no-store`;
    - `X-Robots-Tag: noindex, nofollow` always.
  - **Test:** no other path or status gets the exception, and an invalid token is a plain 404.
- **Bridge:** a static same-origin file, `/preview-bridge.js` (`script-src 'self'`). It reads the one
  console origin from a server-rendered `data-console-origin` attribute and uses it for both `targetOrigin`
  and the `event.origin` check. It finds sections by comparing `data-section` attribute values to the
  message id, never by building a selector. Messages carry ids only.

---

## 11. Flags, gates and the flag-off guarantee

| Flag | Default (dev / staging / prod) | Gates |
| --- | --- | --- |
| `sites.builder` | on / on / on (day 1, owner 15 Nov), tenant-overridable | the `/website` editor, `/marketing/site/v2*` (server-checked with `config.capabilityFlag`), preview mint, the Notices on the old pages |
| `sites.renderer` | on / on / on (day 1, owner 15 Nov), tenant-overridable | read at publish; recorded in `published_renderer` |

Gates of the **unauthenticated** endpoints (they cannot read flags):
- `/sites/resolve` serves v2 only when the published renderer is v2 **and** the Worker sent `accept=v2`.
- `/sites/data` answers only for a published v2 document with live sections; otherwise `not_found`.
- `/sites/preview` answers only for a valid token, which only the flag-gated mint creates.
- With both flags off, none of these can produce a v2 answer.

**Flag-off tests:**
- the classic `/sites/resolve` JSON equals a stored snapshot;
- the **whole classic document, `<head>` included**, rendered for the existing fixtures, equals a stored
  snapshot with only build hashes normalised. The layout branches on the renderer: v2 styles and fonts are
  static files (`public/v2/site.css`, `public/v2/fonts/*`) linked only by v2 pages, so the classic `<head>`
  does not change;
- the old console pages show no Notice, and the old PUT/GET behave as today for v1 drafts;
- the v2 endpoints refuse with the flag off.

**Script test:** every `<script>` in a rendered page is either JSON-LD, a same-origin `/_next/` file, or one
of Next's own inline bootstraps (matched by its known prefixes). Anything else fails. On preview pages,
`/preview-bridge.js` is allowed too.

**Budgets in `smoke:cf`:**
- the Worker bundle no larger than the measured base + 15 %;
- per page, at most two font families and 150 KB of fonts;
- v2 CSS at most 30 KB.

**Migrations (reserved against `origin/*`, re-checked at merge):** marketing **12** (`site_renderer`:
`published_renderer`, `classic_published`, `classic_draft`, the data salt), files **9** if needed, and people
TBD (Stage 4).

**SEO (F13):**
- canonical, hreflang over `locales`, and sitemap entries for real pages only;
- JSON-LD nodes only when complete (`Event` with start/end carrying the zone's offset; `Course` is not
  emitted without a description);
- academy-typed outbound links `rel="nofollow ugc noopener noreferrer"`.

---

## 12. Requests to the launch session

- **R1** (granted): preview header exception, on this branch, as in §10.
- **R2** (granted): `@fontsource/barlow`, `barlow-condensed` and `changa` at lockfile versions; workspace
  `@academorix/theming` (Stage 2, subject to the budget). `@academorix/brand` is not needed in Stage 1 (the
  hero bars are CSS).
- **R3** (answered 2026-11-12): merge `origin/integrate/launch` (a81ed65a1 at that date; it moves as PR
  #875 takes more branches) at the start of Stage 2, once Stage 2 is released.
- **R4** (in progress): the favicon fix as its own cherry-pickable commit.
- **R5**: `feat/community` before Stage 4, else duplicate the rule.
- **R6** (new, Stage 4): Turnstile CSP on form pages only (`script-src` / `frame-src`
  `https://challenges.cloudflare.com`), plus three owner-set secrets by name: `SitesFormsToken`,
  `SitesFormSigningKey`, `TurnstileSecretKey`.

---

## 13. Stages

**Stage 1: the redesigned public site** (seo-geo base)
- R4 commit.
- Domain v2: types, `upgradeSite`, safety / completeness checks, `publicSiteView`, `siteChanges`.
- Marketing migration 12, `/marketing/site/v2` GET/PUT/publish/revert, unpublish, the old-endpoint guards,
  `published_renderer` snapshot, resolve `accept=v2`, `/sites/data`.
- Internal reads and choice re-checks in tenancy, scheduling and commerce; source-change purges.
- `apps/sites`:
  - classic untouched (whole-document snapshot);
  - the v2 frame and sections (§4), v2 CSS and fonts as static files;
  - JSON-LD (complete nodes only);
  - en / ar / ru, RTL, light / dark, phone first, 44 px targets, no client JS.
- Budgets in `smoke:cf`.
- A demo site published through the v2 API, and screenshots.

**Stage 2: Design and Brand** (needs R3; starts with a merge of `origin/integrate/launch`, released by the
launch session after the independent Stage 1 review)
- Design values applied through theming or `color.ts` (budget decides).
- Tenancy staged theme, `applyThemeDraft`, audit.
- The samples.
- Dark-mode buttons (approved 2026-11-12): primary buttons in dark mode use the light brand fill with ink
  text, so they keep their contrast and weight on dark grounds.
- A v2-styled not-found page (approved 2026-11-12): a redesigned academy shows its own frame (header,
  footer, fonts, mode) on a missing path instead of the classic look; same 404 status, no live data.

**Status, 2026-11-12:** Stage 1 done (live run clean). The owner started Stages 2 and 3a the same day
(after-launch work, behind `sites.builder` / `sites.renderer`); built and independently reviewed, in
verification under the shared lock. Before any merge the launch session runs an independent review of
Stages 1, 2 and 3a together, with a security focus on the R1 preview header exception and on the payloads
that reach public pages. The editor preview shows the staged brand (owner's recommended option); public
pages always show the live brand.

**Open follow-ups** (from the Stage 1 report, 2026-11-12; done in the stage named)
- Commerce purges the website's data cache when a plan is retired or repriced (as tenancy and scheduling
  already do for teams and sessions); until then a retired plan drops off the site at the 120 s TTL.
  Stage 2.
- Branch sports in the public data are sport keys; the site shows them through localised sport names
  (en / ar / ru) from `@academorix/domain`, never the raw key. Stage 2.
- The screenshot demo academy is named from a lower-case test tag ("demo academy"); the demo and the live
  run use a properly cased academy name. Fixed for the live run (it seeds the Elite Sports Academy demo
  world); the replay demo test follows in Stage 2.

**Stage 3a: the Website editor** (behind `sites.builder`)
- ui.md patterns first.
- The editor (§3), preview (§10, R1), pickers with re-checks, "Shown on the website" chips.
- Presence avatars and markers, autosave without per-save audit, Publish with the split result, unpublish
  and revert in Settings.

**Stage 4:** the §8 / §9 redesign is reviewed first; nothing is built before that review.

**Stage 3b: the shared live draft** (behind `sites.coedit`; started 2026-11-12 at the owner's request):
§18.

**After launch, outside this plan:** coaches, programme detail pages, a
real invoice PDF preview, academy rename / name per language, more type pairings, the CSP nonce, and a
live-data projection.

---

## 14. Test plan

- **Domain:**
  - `upgradeSite` (corpus, idempotence);
  - the safety check (schemes, `javascript:` / `data:` / whitespace tricks, internal-id patterns and
    `/people/public/` in links, ids, anchors, 256 KB);
  - completeness;
  - `publicSiteView` (whitelist, nested keys, unknown stored keys, hidden items, no ref);
  - `siteChanges`.
- **Encore (through the heavy lock):**
  - **Isolation:** for `/sites/data`, `/sites/preview` and `/marketing/site/v2*`, B's host never gets A's
    data, and unknown, unpublished, suspended and no-live-section all answer the same `not_found`.
  - **Sentinel (F1):** seed a unique sentinel string in **every free-text column** of the owning tables:
    - tenancy: team name, branch name / address / facilities, staff name / email;
    - scheduling: series title, event title / venue / notes, resource names;
    - commerce: plan name / description, product name / description;
    - people: names.

    Choose those records in a published v2 site, walk the whole `/sites/data`, `/sites/resolve` and preview
    payloads, and assert that no sentinel, no `@`, no phone pattern and no internal id pattern appears.
  - **Exact key sets** of each internal read.
  - **Floors:** a capacity-5 team is absent; a private session is absent; a cancelled trial is absent.
  - **Re-check:** choosing a team outside the caller's grants is refused; `showFee` and plan choice without
    plan-read are refused.
  - **v1 / v2 guards:** the old PUT refuses a v2 draft; the old GET answers `canEdit: false` with
    `classic_draft`; a renderer-only publish switches; revert restores; `accept` fallback.
  - **Unpublish:** answers `not_found` afterwards, audited.
  - **Purge:** archiving a chosen team drops the cache entry.
  - **R4:** a clean attached favicon gets its URL, anything else null; the ref never leaks.
- **apps/sites (node tests and `smoke:cf`):**
  - every v2 section renders, also in ar (RTL) and without optional fields;
  - the classic whole-document snapshot;
  - the script test;
  - JSON-LD completeness;
  - the data-failure render (no live sections, 200, `no-store`);
  - budgets;
  - R1 headers (Stage 3a).
- **Console:** keyboard reorder, autosave conflict, publish summary and split result, Brand read-only
  without permission, pickers list only readable records, old pages unchanged with the flag off.
- **Screenshots:** desktop 1440 and phone 390, en and ar, light and dark, into
  `.claude/worktrees/sites-builder-preview/`, with an honest weak-points list.

---

## 15. Not built in this plan

- Academy-authored HTML, CSS, script, embeds or iframes.
- Third-party maps or widgets (Turnstile is the one approved exception, Stage 4).
- A blog, shop, payments or visitor accounts on the site.
- Analytics on academy sites.
- Site-only brand colours, logos or names.
- Font upload or unvetted faces.
- Live head counts, rosters, results or attendance.
- **"All" selections.**
- Free text from tenancy, scheduling or commerce on a public page.
- Photos with "other people".
- Coaches.
- Programme detail pages.
- `branding.localizedName` and academy rename.
- Cursors and carets (3b, §18, shares section-level markers only).
- Version history beyond revert-to-classic.
- Scheduled publishing.
- AI-written content.
- Custom website domains switched on (review S2).
- Removal of the old Settings pages.

---

## 16. Decisions and remaining owner questions

Decided by the launch session (owner can reverse):
- one Publish;
- explicit choices only;
- a floor of 6;
- typed public labels;
- fees need plan-read;
- Turnstile from day one;
- 12-month lead retention;
- no marketing tick;
- no "other people" photos in v1;
- the staff "no people" declaration is acceptable **with** audit and the Publish listing;
- coaches and programme detail pages dropped;
- 3b after launch;
- this work is after launch, behind flags.

**Owner decision, 2026-11-12** ("Recommendation approved, and yes for the site we will purchase it"):
- The separate sites domain will be bought and is a **prerequisite for Stage 4 forms**. Stage 4 stays
  gated on the domain being live (not bought yet).
- The review-driven defaults stand:
  - no group under 6 shown;
  - a staff declaration for photos, audited and re-shown at Publish;
  - Turnstile from day one;
  - 12-month retention for unconverted website leads;
  - no fee-plan picking without finance view;
  - one Publish with the brand summary;
  - no photos of other clubs' children or of parents.
- Parents' erasure requests for website leads are handled by the academy's owners and admins
  (`leads.manage`).
- "Powered by Academorix" stays plain text.

## 17. New strings

Every new en / ar / ru string is listed in each stage report as a **draft for the owner's native read**.

---

## 18. Stage 3b: the shared live draft

- Date: 2026-11-12. The owner asked to start 3b (it was "after launch" in §13 and §15). Everything here is
  behind a **new** flag, `sites.coedit`, on top of `sites.builder`. With it off, the 3a editor (§3) is
  unchanged: one draft, autosave against `PUT /marketing/site/v2`, the version guard, the reload notice.
- What 3b changes: several members edit **one shared draft** at once. Their edits merge as they type,
  instead of the second save being refused with "The website changed". Autosave is replaced by the
  shared state, and the stored draft follows it through a server-side snapshot.

### 18.1 Where the shared document lives

**Decision: a new small service, `site-sync` (`services/comms/site-sync`), built on studio-sync's
pattern and its shared parts. The Yjs state is stored by marketing, the owner of the site.**

- **Reused as is:**
  - the cross-instance relay (`services/lib/realtime/relay.ts`) with its own topic and cache keys;
  - the frame protocol, base64, limits and rate limiter (`@academorix/collaboration`);
  - the client session `LiveDocSession` (it takes a stream path);
  - the console's realtime wiring (`createRealtime`, `useLiveDoc`'s pattern).
- **Not reused: studio-sync itself.** Its hub is wired to studio's store, it has no timed
  re-admission, its awareness carries cursors, and it has no snapshot result to report. Putting the
  website into it would make a coaching service depend on marketing and put two products in one failure
  domain. The new hub is about 300 lines, written to the same shape (and the same tests).
- **Endpoint:** `GET /website/sync` (`api.streamInOut`, `auth: true`, middlewares `humanOnly` +
  `suspendedGuard`). It takes no parameter: the site is the caller's academy, from AuthData.
- **Storage:** marketing **migration 13** `site_live_documents` (13 is the next free number here and on
  every `origin/*` ref; marketing 12 and files 9 are taken). One row per academy, holding:
  - `ydoc_state` (the merged Yjs state);
  - `size_bytes`;
  - `draft_version` (the `site_documents.version` this state last projected to);
  - `draft_base` (that draft as JSON, the base of the three-way fold in §18.4);
  - `updated_by`, `updated_at`.

  The table is RLS ENABLE + FORCE with the tenant policy. site-sync has no database: it loads and
  persists through marketing's internal endpoints, called as the member from inside the stream handler,
  as studio-sync does with studio.

### 18.2 The Yjs shape of a `SiteDocumentV2`

**Decision: keyed maps with a fractional order, not `Y.Array`.** This is the Live Boards codec idea
(`keyed-doc.ts`) taken one level deeper. It lives in `@academorix/collaboration` (`site-doc.ts`), next to
`BOARD_SHAPE`.

```
doc.getMap("fields")      schema, defaultLocale, locales, design, announcement, header, footer, seo
                          (each one value: last writer wins per field)
doc.getMap("pages")       page id → Y.Map { __o, path, hidden, seo, title: Y.Map<locale, string> }
doc.getMap("sections")    section id → Y.Map { __p: page id, __o, kind, …each property one value,
                          but every per-language text property is a Y.Map<locale, string> }
```

- **Why not `Y.Array` of `Y.Map`:**
  - Yjs cannot move a shared type inside an array. A reorder is a delete and a re-insert of a copy, so
    an edit made at the same moment to the moved section lands on the deleted copy and is lost.
  - Two concurrent moves of one section leave two copies.
  - With keys and `__o`, a move changes one number, a move to another page changes `__p`, and an edit
    made at the same time still lands.
- **Why one flat sections map is safe:** page and section ids are unique across the whole document (the
  safety check refuses a repeated id).
- **New ids are unique per client in co-edit mode** (`<kind>-<tag><n>`, with a random 4-letter tag per
  editor). Two members adding a section at the same moment therefore never share a key. 3a keeps
  `<kind>-<n>`.
- **Per-language text is a `Y.Map` of plain strings, not `Y.Text`.** "Alex writes the English heading"
  and "Nour writes the Arabic one" both survive. Two people typing in the **same** field and language
  converge on the last writer.
  - `Y.Text` would merge character by character, but it needs a caret-aware binding on every input, or
    remote edits make the caret jump.
  - The section "who is editing" markers (§18.7) make the same field and language rare and visible.
  - `Y.Text` is open question Q1.
- **Lists inside a section are one value per property:** FAQ items, features, numbers, links and the
  chosen records. Two people changing different FAQ items of one section at the same moment converge on
  the last writer for that list. The marker on the section row warns before that happens.
- **One undo step:**
  - `Y.UndoManager` over the three maps, tracking only this member's own origin. Undo never reverts a
    co-editor's change.
  - `captureTimeout` is 1 s (3a's `COALESCE_MS`), and capturing stops when the edited field changes. So
    typing in one field is one step, and each structural action (add, move, duplicate, hide, remove) is
    its own step, as in 3a.
  - Undo / Redo stay ⌘Z / ⇧⌘Z.

### 18.3 Admission

- **Tenant from AuthData only.** A frame never names a tenant. The live document key is `<tenant>`, so
  two academies never share a document or a relay room.
- **At open**, the hub calls marketing's `siteLiveDocument` as the member. Marketing answers `not_found`
  unless all of these hold:
  - the member holds `site.content.edit` in that academy, with grants **re-read from iam** (as
    `siteRecordAccess` does);
  - `sites.builder` is on;
  - `sites.coedit` is on.
- **Re-admission every 60 s** on the member's own heartbeat, inside their stream handler (presence's
  `READMIT_MS` rule), through marketing's `siteLiveAccess` (the same check).
  - A refusal or an unreachable marketing sends `error: not_found` and closes the stream.
  - The editor then says the shared draft closed and reloads.
- **No viewers.** Admission is the edit permission, so everyone admitted may edit.

### 18.4 How the shared state reaches the stored draft

- **Debounced server-side snapshot.** The hub persists every **2 s** while the document is dirty, and on
  an editor's leave (so the last leave persists at once). It calls marketing's
  `saveSiteLiveDocument({ update })` **as the member whose edit made it due**.
- **What marketing does** (under an advisory lock per academy):
  1. **Merges** the update into the stored Yjs state (`Y.mergeUpdates`, never replaced, so no
     instance's edit is lost) and stores it. The stored state is capped at 512 KiB.
  2. **Projects** the merged state to a `SiteDocumentV2` (`readSite`).
  3. **Checks it exactly as `PUT /marketing/site/v2` does:** `isSiteV2`, `siteSafetyProblems` (the
     256 KB cap included) and `recheckChoices` as the member (F6).
  4. **Writes it optimistically** (under the same lock, so the draft and `draft_base` move together):
     - `UPDATE site_documents SET draft = …, version = version + 1 WHERE version = <draft_version>`;
     - nothing is written when the projection equals the stored draft;
     - the first live save keeps `classic_draft`, as 3a's first v2 save does.
  5. **Records `site.draft_saved` once per editing session**, by 3a's rule (the first save after 30
     minutes idle, or the first after a publish).
- **When the draft changed outside the live session** (a 3a tab still open, a revert): marketing folds
  the new draft into the shared state as one more change (studio's `stateOf` rule), **three-way**: only
  what that save changed (`draft_base` → the new draft) is applied, so live edits not yet snapshotted
  are kept. It returns that change to the hub, which applies it and sends it to every editor.
- **When the projection is refused:**
  - the merged Yjs state is still kept (private, RLS), and the draft stays at the last good snapshot;
  - every editor gets `refused` with the problem in words, and the editor shows it as 3a does;
  - Publish waits;
  - the editors also check locally first, so an unsafe half-typed path is shown before any round trip.
- **Every snapshot result goes to every editor** as `saved { version, sv }`:
  - `version` is what Publish sends;
  - `sv` is the server's state vector, so each client knows when **its own** edits are in the stored
    draft (its clock in `sv`). "Saved" then means "my edits are in the draft".
- **Unchanged:** Publish, preview, revert, unpublish, `GET /marketing/site/v2`, `PUT /marketing/site/v2`
  and the old endpoints. They all read and write `site_documents` as before. A Publish that races a
  snapshot gets the existing `aborted`; in co-edit mode the editor says "Changed while you published, try
  again" instead of reloading.

### 18.5 Conflicts with 3a: the `sites.coedit` flag

| Flag | Default (dev / staging / prod) | Gates |
| --- | --- | --- |
| `sites.coedit` | **on / on / on** (day 1, owner 15 Nov; was off / off / off), tenant-overridable | `/website/sync` admission (re-checked every 60 s), marketing's live endpoints, the console's choice of the shared draft over autosave |

- **Needs `sites.builder`:** both are checked on the server.
- **With it off:**
  - the route renders the 3a editor with `useWebsiteDraft` (autosave, history, conflict reload),
    unchanged;
  - site-sync answers `not_found`;
  - marketing's live endpoints refuse.
- **Turning it off during a session:** the next re-admission (≤ 60 s) closes the stream, and the editor
  reloads into 3a mode. The stored draft is the last snapshot. Edits made in the last two seconds before
  the close may be lost; the notice says so.
- **Flag-off tests:**
  - marketing: the live endpoints refuse, and `PUT /marketing/site/v2` behaves as before;
  - site-sync: refusal at open;
  - console (source test): with the flag off the route mounts `useWebsiteDraft` and never opens
    `/website/sync`.

### 18.6 Privacy and limits

- **Content:** the shared document holds exactly the draft, which is what 3a already stores (the
  academy's public words and its chosen record refs). No new person data.
- **Awareness carries:** connection key, user id, display name, colour, and **at most one section id**
  that exists in the document. The cursor is always dropped. It is shown only to members admitted to the
  same academy's document and is never persisted.
- **Limits:**
  - a frame ≤ 64 KiB;
  - the Yjs state ≤ 512 KiB;
  - the projected draft ≤ 256 KB (at snapshot);
  - ≤ 60 updates and ≤ 30 awareness frames per second per connection (`rate_limited`);
  - ≤ 20 editors per academy per instance (`unavailable` beyond).
- **Logs** carry the tenant id, byte sizes, counts and outcome codes only. Never content, never a problem
  text (it can quote a path), never a name.
- **Retention:**
  - There is **no update log.** The relay's cache entries live 60 s. The stored state is one merged
    snapshot.
  - **Compaction.** Overwritten values leave tombstones. When a hub opens a document that **no live
    session holds** (site-sync's `site-sync/live/:tenant` key absent; every open hub refreshes it, with a
    90 s TTL) and the stored state is over 3× the draft's JSON size (and over 64 KiB), marketing rebuilds
    the state from the draft (a fresh document; undo history ends with the session anyway).
  - **Erasure.** Tenant erasure deletes the row (marketing's handler deletes every tenant table).
- **No offline editing.** While the connection is down, the editor pauses editing ("Reconnecting…").
  When it comes back, it joins with a fresh copy, so no stale document is ever merged back after a
  compaction.

**Data residency (owner rule, 2026-11-12: all data stays in the UAE; one environment per region).**
Every piece of 3b state is per academy and inside its region: `site_live_documents` (marketing
migration 13) is keyed by tenant with RLS ENABLE + FORCE in the region's own marketing database;
site-sync keeps only per-tenant cache keyspaces (relay sequence, relay log, live marks) in the region's
own cache. No global or cross-region table, no topic that leaves the region, no outside processor.
To be re-checked against the regional-cells ADR when it is published.

### 18.7 Cursors and selection

- **Section level only, consistent with presence.** Selecting a section shares its id. A section row
  shows a small avatar and the word "Editing" for each other member on it (never colour alone).
- There are no text cursors, no carets and nothing drawn in the preview.
- The top bar keeps the presence avatars and "Sara is editing" (3a).

### 18.8 Not in 3b

- character-level merge (`Y.Text`), carets, cursors;
- offline editing;
- version history or time travel;
- comments;
- per-item merge inside a section's lists;
- read-only viewers;
- the phone editor (still a read-only preview);
- a shared undo (each member undoes their own steps);
- a publish lock (two members may publish; the version guard decides);
- presence or co-editing in the old Settings → Website page.

### 18.9 Open questions for the owner (we proceed on the recommendation)

1. **Q1 Character-level merge for long texts** (text body, answers)? _Recommended: no in 3b._ Last
   writer per field and language plus the section markers; revisit with pilot feedback.
2. **Q2 Whose rights a snapshot runs with:** the member whose edit made it due. A choice only some
   editors may make (fees need plan-read) can be refused when someone without plan-read edits next.
   _Recommended: accept._ The refusal names the problem, and the member with the right fixes it. The
   alternative (a service identity) would let a member publish a choice they may not make.
3. **Q3 Publishing while others edit:** _Recommended:_ anyone with `site.content.edit` may publish once
   their own edits are in the stored draft. The others' edits that are not yet snapshotted stay in the
   draft for the next publish, and the dialog lists what goes live.
4. **Q4 How many editors at once:** _Recommended: 20 per academy_ (well above the 2–4 we expect).
5. **Q5 Where it is turned on first:** _Recommended:_ off everywhere by default (as asked), turned on
   per academy in staging after a two-person test on one site, then for one pilot academy.
6. **Q6 Should `PUT /marketing/site/v2` refuse while co-editing is on?** _Recommended: no._ A stale 3a
   tab's save is guarded by the version and folded into the shared state; refusing it would lose that
   tab's work.

### 18.10 Status, 2026-11-12

Built on `feat/sites-builder` behind `sites.coedit`, with tests written but **not run** (the shared
verification lock):

- the flag;
- `site-doc.ts` (codec) and the `saved` / `refused` frames in `@academorix/collaboration`;
- marketing migration 13 with `site-live.ts` (access, load, snapshot, the three-way fold, compaction);
- the `site-sync` service;
- `createRealtime().siteDoc()` with `useSiteLiveDoc` / `useSiteCoeditEnabled`;
- the console's shared draft hook, section markers, status words and notices;
- the ui.md pattern.

An independent review's findings are fixed (tests written, not run): re-admission on every frame and a
lapsed connection refused on delivery; a refused update ends the connection and the editor says the
change was not kept; the relay sequence (24 h, rewound when it restarts); compaction only when the
state equals the stored draft; a read-only academy's snapshot refused; `sync1` rate-limited; the size
cap measured after applying; a closed draft reloads in 3a's mode after re-reading the flags; the last
leave persists relayed edits; new ids avoid orphaned keys and start from the latest draft; no empty
updates relayed; joiners are told of a refused snapshot. `studio-sync` shares the findings on
re-admission on every frame, the restarted sequence, a read-only academy writing through the live
document, and the last leave persisting relayed edits: for its owners, not changed here.

A second review round's M1-M4 and L9, L11, L12 (tests written, not run): the academy's status is re-read
at every admission (suspended is refused, read-only is fresh, never the handshake's); a read-only
academy gets `hello` with `canEdit: false`, refuses `update` / `sync2` with `read_only` and writes
nothing on a fold; `sync1` has its own limiter (2 per 10 s); presence drops a silent client in a
`site:` room and re-admits on every frame; the editor and per-user (5) caps are checked after
admission; the live mark is refreshed on a timer. L12 (session check) is not done: no cheap identity
call exists.

Still to do before it can be turned on anywhere:

- run the tests;
- regenerate the endpoint inventory (`pnpm api:inventory`, CI `--check`);
- the native read of the ar / ru drafts;
- a two-person check on staging.
