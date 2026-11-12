# Plan: academy websites and the Website editor (sites-builder)

- Date: 2026-11-12. Author: the `sites-builder` worker (Claude Opus 5.5) for the "Academorix Launching" session.
- Branch: local `feat/sites-builder`, from `feat/seo-geo` at `d37897b0e` (fast-forward; no own commits before this plan).
- Status: **Stage 0, a plan only.** No product code. Waiting for the launch session's go-ahead before Stage 1.
- Inputs read: ADR-0021 (with the 2026-11-11 / 11-12 amendments), `REVIEW-SEO-GEO-2026-11-12.md`,
  `SEO-GEO-AUDIT-2026-11-11.md`, `apps/sites` (all of it), `packages/academorix/domain/src/site.ts`,
  `services/comms/marketing/site.ts` + `site-purge.ts`, `services/platform/tenancy/site-host.ts`, the console
  `website-editor.tsx`, `docs/standards/ui.md`, the flag catalogue, `services/platform/files`, presence and
  studio-sync agent notes. Two read-only surveys of `integrate/launch` (branding consumers; live-data, leads,
  consent and migration numbers). The design canvas "Academy Site Builder", exported to
  `.claude/worktrees/site-builder-canvas/` (Main, AddSection, Theme, SiteHome, SiteMobile, OptionA, OptionB).
  The canvas link itself does not open for this account; the export was used.
- Owner decisions folded in (2026-11-12, through the launch session): **Option A**: ONE editor called
  "Website", with Pages / Design / Brand tabs, a Settings drawer, one draft, one Publish, and a preview
  switcher (Website / Mobile app / Email / Invoice). Brand edits the single source of truth and carries its
  own permission. Real time in Stage 3: presence, "editing this section" markers, live draft updates and a
  merged shared draft, with no free-moving cursors. Settings → Branding stays untouched until the flag is on.

Marks used below: **[canvas]** is drawn on the canvas. **[not drawn]** is designed here and needs the owner's
look. **[owner?]** is an open question; my recommendation follows it.

---

## 1. Constraints this plan is built around

From the reviews, the brief and the code. Each later section points back here.

| # | Constraint | Consequence for the design |
| --- | --- | --- |
| K1 | Site hosts are `<slug>.sites.academorix.com`, inside the console cookie domain (ADR-0021 §4). The Worker strips `Cookie`/`Authorization` and sets no cookie. | Nothing on a site can rely on a cookie: preview, forms and live data are authorised by host or by a token in the URL. |
| K2 | CSP: `connect-src 'self'`, `form-action 'self'`, `img-src 'self' https: data:`, `font-src 'self'`, `frame-ancestors 'none'`, plus `X-Frame-Options: DENY` (`security-headers.mjs`). | Forms post to the site Worker itself, which forwards server-side. Fonts are self-hosted. Images are `https:`. The preview iframe needs a narrow header exception, which is owned by seo-geo (§12, request R1). |
| K3 | `script-src 'unsafe-inline'` still stands (review R2): no script may ever come from content. | Content stays typed fields in allow-listed sections. Public pages ship no client JS of ours; the only client script is the preview bridge, on the preview route only. |
| K4 | Images must not point at our own hosts (`httpsUrl`, review S4). A redirect from a foreign host is a known, accepted limit (R4). | Uploaded site images are served from a public bucket on the storage provider's host, never under `academorix.com`. Typed image URLs stay allowed only where they are today (logo, favicon and share image fall back through `httpsUrl`). |
| K5 | `GET /sites/resolve` answers one `not_found` for unknown, unpublished and inactive sites, and carries no tenant id. | Every new public endpoint answers the same way, takes the tenant from the resolved host, and returns no internal id. |
| K6 | Do not touch dependency versions, the Worker entry, security headers or the SEO code (seo-geo owns them). | Changes there are written as requests (§12). Adding workspace packages, or `@fontsource/*` packages already in the lockfile at the same version, is a request too, because it touches `pnpm-lock.yaml`. |
| K7 | ONE source of truth for brand values. They feed the console, the mobile app, emails, invoices, the sites and the pay page (§7.1). | Brand lives in tenancy, not in the site document. Site-only design choices are explicit and few (§7.3). |
| K8 | Every new thing is off by default behind a flag, with a test that the flag-off path behaves exactly as today. | Two flags plus a renderer snapshot taken at publish time (§11). The classic renderer is kept byte for byte. |
| K9 | No personal data on a public site. | The read models are whitelists. Tagged athlete ids never leave marketing. Coaches appear only with their own recorded yes. A "no person's name in any public payload" test runs over every public endpoint. |
| K10 | `feat/sites-builder` is based on `feat/seo-geo`, which is **not** an ancestor of `integrate/launch`. The Branding page, brand editor and samples live on `integrate/launch`. | Stage 1 needs only seo-geo. **Stage 2 onwards needs `integrate/launch` (or `main` after the launch merge) merged in.** That is asked for at the end of Stage 1 (§13). |

---

## 2. What exists today (short)

- **Content:** `SiteDocument` v1 (`@academorix/domain/site`). It holds `defaultLocale`, header and footer
  menus, up to 20 pages of six section kinds (hero, text, features, cta, contact, events) and SEO. Text is
  per language. Stored in marketing `site_documents` (draft + published + version), edited by
  `GET|PUT /marketing/site` and `PUT /marketing/site/publish` (`site.content.edit`, audited), and purged by
  `site-purge.ts`.
- **Render:** `apps/sites`. One Worker resolves the host through `GET /sites/resolve` and renders server
  components with plain CSS (`styles/site.css`). Brand colours are derived in `lib/color.ts`, and there is
  JSON-LD in `lib/ld.ts`. There is no client JS. Smoke test: `pnpm --filter @academorix/sites smoke:cf`
  after `build:cf`.
- **Editor:** Settings → Website (`website-editor.tsx`, 1,038 lines). A form, with arrows to move sections.
- **Branding:** see §7.1. The source is tenancy (the `branding.theme` setting, `tenants.name`,
  `logo_url` and `brand_color`), edited at Settings → Branding (`PATCH /tenancy/theme`,
  `settings.tenant.edit`, entitlement `academyBranding`, audited `settings.updated`).
- **No live-data source has a "public" flag today.** Programmes are sport keys plus tenancy teams. The
  schedule is scheduling `series` / `events`. Trials are scheduling events of kind `trial` plus the people
  CRM. Fees are commerce `membership_plans` / `products`. Branches are tenancy `structure_nodes`. Coaches
  are tenancy `structure_staff`, with no consent-to-appear field.
- **Leads:** `website-leads.ts` is Academorix's own landing fallback, not an academy CRM. The academy CRM
  is the people service's `leads` table (`source` text column, sign-in only endpoints). The closest public
  pattern is `/people/public/:tenantId/registrations`.
- **Consent:** care/safety `consents` (`photo|video|medical_sharing|data_sharing|marketing`, append-only,
  latest wins, **no row means no**), plus `canShowInMedia(…, "marketing")`. `feat/community` adds the
  `safety.consent-changed` topic and `communityExternalRefusals` (CD-22). Neither is on `integrate/launch` yet.

---

## 3. The editor: one "Website" editor (Option A)

A full-screen console route, `/website`, behind `sites.builder` (§11). It reuses the console shell's
full-screen layout (FocusModeShell-style chrome, no sidebar). These new UI patterns are written into
`docs/standards/ui.md` **before** any of them is built (Stage 3, first commit): the editor frame, the
section list with drag handles, the section library, the device-width preview, the preview switcher and
the presence markers.

```
┌ top bar ──────────────────────────────────────────────────────────────────────────────────────┐
│ ← Back · Academy name · [Draft · 3 unpublished changes] · Website|Mobile app|Email|Invoice ·  │
│ Desktop|Tablet|Phone (Website only) · Language ▾ · presence avatars · Undo · Redo ·           │
│ Settings · Publish                                                                             │
├ left 300 px ─────────────┬ centre: preview ──────────────────────┬ right 340 px ──────────────┤
│ Tabs: Pages|Design|Brand │ Website: iframe of the sites preview  │ Settings of what is        │
│ Pages: page picker,      │ route, width per device, selected     │ selected: a section, the   │
│  Header row, Sections    │ section outlined, click selects       │ header, the footer, a      │
│  (drag, keyboard), + Add │ Mobile app / Email / Invoice: samples │ design or brand group      │
│  section, Footer row     │ drawn from the same theme (§7.4)      │ Shared: Spacing · Hide ·   │
│ Design: style, type,     │                                       │ Duplicate · Remove         │
│  shape, header, footer,  │                                       │                            │
│  light/dark              │                                       │                            │
│ Brand: logo, icon, name  │                                       │                            │
│  (+ per language), colours│                                      │                            │
└──────────────────────────┴───────────────────────────────────────┴────────────────────────────┘
```

- **Pages tab [canvas OptionA/Main]:** the page list (add, rename, reorder, hide, remove; the home page
  cannot be removed). Then the selected page's header row, its sections (drag handle, a "Live data" tag on
  data-filled sections, a hidden-state marker), "+ Add section", and the footer row.
- **Design tab [canvas Theme/OptionA]:** style preset (Bold / Clean / Night), type pairing and text size,
  shape (Square / Soft / Round), header layout (menu, button, announcement bar), footer layout (columns),
  and light and dark (follow the visitor / light / dark). It applies to every page. These are site-only
  values (§7.3).
- **Brand tab [canvas OptionA]:** logo (light and dark), icon (favicon), academy name and name per
  language, brand and second colour with the contrast check, and the note "Applies everywhere: website,
  mobile app, emails, invoices and wallet passes". These edit tenancy's branding (§7.2) and need the brand
  permission. Without it the tab is read-only with "Only the owner and admins can change the brand." (the
  server's `canEdit`).
- **Settings drawer [not drawn]:** site title and search text, per-page title, search text, share image
  and "don't index"; icons; languages (which are on, and the default); domain (read-only list of hosts and
  the primary host, with a link to Settings → Domains, since custom website domains stay off, review S2);
  where form enquiries go (§9).
- **Section library [canvas AddSection]:** categories All / From your academy / Text and images / Sign-up
  and contact / Trust and proof, plus search. You can drag a section onto the page or click to insert it
  below the selected one. Sections whose stage has not shipped are not listed. They are never shown
  disabled with a "coming soon".
- **Drag and drop:** `@dnd-kit/sortable` (already a console dependency) with its keyboard sensor. Space
  lifts, the arrows move, Space drops and Escape cancels. Each move is announced by a live region ("Moved
  Programmes to position 3 of 7"). Each row also has a `•••` menu (Move up / Move down / Duplicate / Hide /
  Remove) and the same actions on right-click (`ContextMenu`).
- **Undo / redo:** a local history of draft operations (Ctrl/Cmd+Z, Shift+Z). In Stage 3b this becomes
  the Yjs `UndoManager`, which undoes only your own changes.
- **Autosave:** debounced 800 ms after the last change. "Saved" / "Saving…" / "Couldn't save" shows in
  the top-bar chip. Under Stage 3a, a version conflict reloads the newest draft and says so. Under 3b
  there are no conflicts (merge).
- **Publish [not drawn]:** a `ConfirmDialog` (publishing affects other people, ui.md §5). Its body is the
  change summary from `siteChanges(published, draft)`, for example: "Home: added Programmes, edited Hero.
  Programmes page: new. Design: shape Soft → Round. **Brand: brand colour changed (also changes the app,
  emails and invoices).**" The button says "Publish website". Brand changes are listed apart and need the
  brand permission (§7.2).
- **Language switch:** content language (en / ar / ru among the site's languages). Fields show the
  default-language text as a placeholder when a translation is empty. The preview follows the language,
  in RTL for Arabic.
- **Old editor:** Settings → Website stays exactly as is while `sites.builder` is off for the academy.
  When it is on, Settings → Website and Settings → Branding each show one `Notice` with "Open the Website
  editor". Neither page is removed before the flag is on everywhere (owner decision).
- **Mobile console widths:** the editor is desktop and tablet only. On a phone the route shows the
  preview read-only plus Publish, with a note to edit on a larger screen [owner?, recommended].

---

## 4. The section catalogue

The source column: **doc** = typed in the editor and stored in the site document; **live** = read through
the public read model (§6) at render time; **brand** = tenancy branding. "Public selection" means the
academy chooses the items in the section's settings. The choice is stored server-side in the document and
stripped from every public answer (§5.3).

### Frame (every page)

| Part | Fields | Source | Stage |
| --- | --- | --- | --- |
| Announcement bar [canvas] | text (per language, ≤ 120), optional link (page / https / mailto / tel), hidden | doc | 1 |
| Header [canvas] | logo + name (brand); menu links (≤ 8); optional button (label + link, e.g. "Book a free trial"); language link; sticky on/off. Active state on the current page. Phone menu as `<details>` (no JS) | doc + brand | 1 |
| Footer [canvas] | tagline; columns: Visit (address + "Get directions" plain link), Contact (phone, email), Follow (profile links), Links (footer menu, policy pages); © year + name; "Powered by Academorix" | doc (+ site contact block) | 1 |

### Text and images

| Section | Fields | Source | Stage |
| --- | --- | --- | --- |
| Hero [canvas] | eyebrow (≤ 80), heading, supporting line, background: brand colour / pattern (brand slanted speed bars, `@academorix/brand` patterns) / photo (§8); layout left / centre / split; primary button + optional second button (link or "Opens: trial booking form") | doc (+ image) | 1 (photo in 4) |
| Text with image | heading, body (plain paragraphs), image + alt (§8), image side start / end | doc (+ image) | 1 (image in 4; until then text only) |
| Feature list (v1 `features`) | heading, intro, items ≤ 12 {title, body, pictogram from the brand pictogram set}; columns 2 / 3 / 4; surface plain / dark ("Why parents choose us") | doc | 1 |
| Numbers strip [canvas] | items ≤ 4 {value (≤ 12 chars, typed), label}. The academy types its own numbers. No live head count (K9) | doc | 1 |
| Questions and answers | heading, items ≤ 20 {question, answer}, rendered as `<details>`; `FAQPage` JSON-LD | doc | 1 |
| Call to action (v1 `cta`) | heading, line, primary link, optional second link (for example `https://wa.me/<number>`, shown with a WhatsApp label), background brand / dark | doc | 1 |
| Contact details (v1 `contact`) | v1 fields unchanged (email, phone, address, city, region, postal code, country, social). New option "use the site contact" (§5.2). "Get directions" link (`https://www.google.com/maps/search/?api=1&query=…` built from the address; a plain link, no map script) | doc | 1 |
| Events, typed (v1 `events`) | unchanged (hand-typed sessions, camps and trials). Shown in the new look | doc | 1 |
| Partners and logos | heading, items ≤ 12 {name, logo image (§8, "no people" confirmation required), optional https link} | doc + image | 4 |
| Photo gallery | heading, images ≤ 24 (§8, consent-checked), layout grid / strip | doc + image | 4 |

### From your academy (live data, §6)

| Section | Fields (settings) | What is shown | Stage |
| --- | --- | --- | --- |
| Programmes [canvas] | heading; show: all open for registration / chosen; cards per row 2 / 3 / 4; show monthly fee; show Register button; per-programme description override (doc, per language) | per card: name, age range (age rules), days and times (scheduling series), monthly fee (commerce plan, minor units → `formatMoney`), availability word (§6.4), Register | 1 |
| Weekly schedule [canvas] | heading; groups: all public / chosen; week starts Sat / Sun / Mon | desktop: table group × weekday; phone: one `<details>` per group (no JS). Times are wall-clock in the series' zone | 1 |
| Trials and events [canvas] | heading; how many (4 / 6 / all upcoming); allow booking | upcoming **public** trial events (scheduling kind `trial`, `bookable`), then the typed events of the page (merged, sorted). Booking: the trial form (§9) from Stage 4; before that, the section's own booking link | 1 (booking in 4) |
| Fees | heading; plans: all active / chosen; show VAT note | plan name, cadence, price per cadence, sessions per pack, and the description override | 1 |
| Branches and map | heading; branches: all / chosen | branch name, address, city, sports (`sport(key)` names); "Get directions" link; `SportsActivityLocation` JSON-LD with `geo` when the branch has a location | 1 |
| Coaches | heading; who: coaches who agreed (§6.5); show role; show photo (only when that coach also agreed to a photo) | first name and role by default | 4 |
| Registration form / Trial booking / Enquiry | heading, intro, which form, which programmes are offered in it | §9 | 4 |

Inner pages: **programme detail** (`/programmes/<public-slug>`, generated from a live programme: summary,
schedule, fees, Register / Book a trial, `Course` JSON-LD) and a **contact page** template (contact
details plus enquiry form plus branches) arrive in Stage 4. Policy pages (row 15.23) render through the
Text section unchanged.

Every section has common fields: `id` (stable), `hidden`, `spacing` (compact / regular / roomy) and an
optional `anchor` (a lowercase slug, so a menu can link to `/#programmes`; validated).

---

## 5. `SiteDocument` v2 and the v1 migration

### 5.1 Schema (in `@academorix/domain/site`, wire types spelled out for Encore)

```ts
export interface SiteDocumentV2 {
  schema: 2;
  defaultLocale: SiteLocale;
  /** Languages the site is published in; must include defaultLocale. */
  locales: SiteLocale[];
  design: SiteDesign;                      // §7.3 — site-only look, never brand values
  announcement: SiteAnnouncement | null;
  header: { links: SiteLink[]; button: SiteLink | null; sticky: boolean };
  footer: { links: SiteLink[]; tagline?: SiteText; columns: SiteFooterColumn[] };
  /** One contact block the footer, the contact section and JSON-LD can share. */
  contact: SiteContact | null;             // v1 SiteContactSection fields minus kind/title
  pages: SitePageV2[];                     // ≤ 20
  seo: SiteSeo;
}
export interface SitePageV2 { id: string; path: string; title: SiteText; hidden?: boolean;
                              sections: SiteSectionV2[]; seo?: SiteSeo }
type SectionBase = { id: string; hidden?: boolean; spacing?: "compact" | "regular" | "roomy";
                     anchor?: string | null };
export type SiteSectionV2 = SectionBase & (
  | SiteHeroSectionV2 | SiteTextSectionV2 /* + image */ | SiteFeaturesSectionV2 | SiteNumbersSection
  | SiteFaqSection | SiteCtaSectionV2 | SiteContactSectionV2 | SiteEventsSection /* v1 shape */
  | SiteProgrammesSection | SiteScheduleSection | SiteTrialsSection | SiteFeesSection
  | SiteBranchesSection
  // Stage 4: SiteGallerySection | SitePartnersSection | SiteCoachesSection | SiteFormSection
);
/** An uploaded site image: an opaque marketing id, never a URL, in the stored document. */
export interface SiteImageRef { imageId: string /* simg_… */; alt?: SiteText; focal?: { x: number; y: number } }
```

- Live sections store **selections by internal id** (`teamIds`, `planIds`, `branchIds`), which are
  allowed in the private stored document only (§5.3).
- Ids: `id` strings are 8–24 chars `[a-z0-9_-]`, unique per document. In live mode new ids are
  prefixed per client (the studio-sync rule) so concurrent adds never collide.
- Limits extend `SITE_LIMITS` (numbers 4, FAQ 20, gallery 24, partners 12, announcement 120, eyebrow 80).
- **Validation is split in two (ADR amendment).**
  - `checkSiteSafety(doc)` runs on every save, autosave included. It checks shape, types, limits,
    link schemes, path rules, image refs (belonging to this academy), colour and id formats. It never
    passes a document that could render unsafely.
  - `siteProblems(doc)` is the completeness check (required text in the default language, a home page,
    menu targets that exist). It runs on publish and is shown in the editor as a checklist.
  - `validateSite` (v1) stays as is for v1 saves from the old editor.
  - Why: autosave must keep half-typed work, but nothing unsafe may ever be stored.

### 5.2 v1 → v2 (every existing site keeps rendering)

- `upgradeSite(doc: SiteDocument | SiteDocumentV2): SiteDocumentV2` is pure, total and deterministic, in
  the domain.
  - `menus.header` becomes `header.links`, with `button: null` and `sticky: true`.
  - `menus.footer` becomes `footer.links`, with no columns. The footer then renders like today: links,
    languages, "Powered by".
  - `locales` is the default locale plus every language with a page title (today's `pageLocales` rule).
  - Pages get `id = "p" + index`, sections `id = "p<i>s<j>"`.
  - `design` is the default "Clean" preset with shape, type and mode taken from the brand theme. That is
    the nearest look to today's.
  - `announcement: null`.
  - `contact: null`. v1 contact sections keep their own fields. Nothing is invented for the footer.
  - The six v1 section kinds map one to one onto their v2 kinds with the same fields.
- **Storage:** documents are stored as saved. The old editor keeps writing v1. The builder writes v2 (it
  upgrades on first open and saves). The public payload is always v2 when the new renderer is used.
- **No database migration of existing rows.** The upgrade happens at read time. That keeps `published`
  exactly what the academy published, and keeps the old editor working on v1 drafts.
- **One-way rule:** once an academy's draft is v2, the old form editor shows "This website is edited in the
  Website editor" and offers no form (it cannot round-trip v2). If the operator turns `sites.builder` off
  again, the published site keeps rendering (v2 always uses the new renderer). The draft can be edited
  again when the flag comes back. **[owner?]** Recommended. Alternative: forbid turning the flag off after a v2
  save.
- **Migration test (Stage 1):** for a corpus of v1 shapes (every section kind, every optional field
  absent and present, ar/ru-only texts, policy pages, empty menus, cancelled and past events) assert that
  (a) `upgradeSite` output passes `checkSiteSafety` and `siteProblems`; (b) the v2 render contains the
  same visible text, links (href set), headings and JSON-LD nodes as the classic render (normalised
  comparison of extracted text, hrefs and LD, not of markup); (c) `upgradeSite` is idempotent on v2.

### 5.3 Public projection (no internal id leaves)

`publicSiteView(v2)` is pure and runs in marketing before anything is returned by `/sites/resolve`,
`/sites/data` or the preview. It removes `teamIds`, `planIds`, `branchIds` and any selection field. It
replaces each `SiteImageRef` with `{ src, srcset, width, height, alt }` for a **published** image (§8), and
removes the ref when the image is not publishable. It drops hidden pages and sections. A test asserts that
no string in the public payload matches an internal id pattern (`uuid`, `ten_`, `ath_`, `per_`, `usr_`,
`fil_`, `simg_`).

---

## 6. The public read model (live-data sections)

### 6.1 Endpoint

```
GET /sites/data?host=<host>     auth: false · rate-limited per IP (hitIp, own bucket) · not_found like resolve
→ { generatedAt, timeZone, sections: Record<sectionId, LiveSectionPayload> }
```

- The tenant comes from the host (`tenancy.academyProfile({ siteHost })`), exactly as in `publicSite`
  (K5). The **published** document decides which sections exist and what each selected. Drafts use the
  preview variant (§10).
- Marketing composes the answer from **new internal (`expose: false`) whitelisted reads** in the owning
  services. Each returns only the fields listed below, for the tenant marketing passes from the resolved
  host. Owning services do not change their schema in Stage 1:
  - **tenancy**, `publicTeams({ tenantId, teamIds | "open" })`: team name, sport key, age group label,
    min/max age (age rules), branch name, season status, registration window open/closed.
  - **scheduling**, `publicWeek({ tenantId, teamIds })`: per team, the active series' weekday, local start,
    duration, venue *name* and time zone. `publicTrials({ tenantId, from, limit })` returns upcoming events of
    kind `trial` with `bookable = true`: start/end (local wall time plus zone), title, venue name, capacity
    state (§6.4).
  - **commerce**, `publicPlans({ tenantId, planIds | "active", teamIds })`: plan name, cadence,
    `price_minor`, currency, VAT-inclusive flag, pack sessions. Region prices follow the academy's region.
  - **tenancy**, `publicBranches({ tenantId, branchIds | "all" })`: branch name, address, city, sports and
    location (`lat`/`lng`, rounded to 4 dp).
  - **people**, availability for `teamIds`: the status word only (§6.4).
- **Never returned:** an id that works elsewhere (items carry a per-response position key, and programme
  detail uses a public slug: the team name slugified, unique per academy, stored in the section's
  selection map); a person's name, a coach id, a roster, a head count or a registered count; a raw venue
  resource id; `lat`/`lng` with more than 4 dp.
- **Cache:** the Worker caches the answer 300 s under tag `site:<host>` (purged with the page on publish).
  Marketing keeps a per-tenant Encore cache entry for 120 s. Live data is therefore at most ~7 minutes
  old. **[owner?]** Recommended. A schedule edit does not purge sites in Stage 1. A
  `scheduling`/`commerce` change topic → purge can follow if academies notice.
- **Rate limit:** per IP, 600 / 10 min like resolve, plus a per-tenant miss counter.
- **Fan-out cost:** one public hit is at most five internal calls, cached. If load ever matters, the
  later step is a projection table in marketing fed by the owners' change topics (not planned now).

### 6.2 Programmes grouping

A card per team by default ("Mini Falcons", "Juniors", "Youth" on the canvas are teams or age groups).
Option: one card per age group, merging teams. **[owner?]** Recommended: per team, with the academy
choosing which. A per-card description is academy-written in the document (teams have no description
field).

### 6.3 Money

Every amount is integer minor units plus ISO currency on the wire, formatted with `formatMoney` in the
visited language. Three-decimal currencies (KWD, BHD, OMR) go through the same helper. JSON-LD prices use
the existing `apps/sites/lib/ld.ts` conversion.

### 6.4 Availability, not head counts

The canvas shows "3 places left". That number is derived from how many children are registered. I
recommend showing a **word** only: "Places available" / "Few places left" (≤ 20 % left) / "Full",
computed server-side by people (`placesOf`), so no count leaves. **[owner?]** Recommended: word only. An
opt-in to show the number (≤ 5) can come later.

### 6.5 Coaches (Stage 4)

A coach appears only with **their own** recorded yes: "Show me on the academy website", which only the
coach can set. They set it in their own profile (console "My profile" and mobile Me). It is stored in a
marketing table `site_staff_consents` (staff id, agreed_at, photo_agreed_at, withdrawn_at; append
semantics, so the latest row wins). The public payload has the first name (the first word of
`displayName`) and the role title, plus the photo only with `photo_agreed_at` (served through §8 as a
non-child image). Withdrawal removes the coach from the next answer and purges the site.

---

## 7. Brand and theme (one source of truth)

### 7.1 Who reads brand today (`integrate/launch`)

| Consumer | Reads | Through |
| --- | --- | --- |
| Console theme, favicon | full theme (`logo{light,dark}`, `favicon`, `primary`, `accent`, `radius`, `fontId`, `defaultMode`, `allowUserMode`) | `/me/config` → `theme-sync.tsx` |
| Console switchers, avatars, documents | `name`, `logoUrl`, `brandColor` | tenancy snapshot |
| Console + mobile signed-out screens | `name`, logo pair (https only), `brandColor` (hex) | `GET /config/bootstrap` (`publicBranding`) |
| Mobile app | full theme, `logo` pair, `brandColor`, `logoUrl`, `name` | `/me/config`, `academy-header.tsx`, `theme-runtime.tsx` |
| Emails (all senders) | name, logoUrl / logoOn / logoDarkUrl, palette (`academyEmailPalette(theme)`), contact, fromName, replyTo, shortName | `tenancy.brandingFor` (cached 5 min) → `email-frame.ts` |
| Invoice PDF | name, palette `{band, bandForeground, keyline}`, logo bytes when hosted | `brandingFor` → `invoice-document.tsx` |
| Certificates, till print, wallet passes | name only | local copies / `brandingFor` |
| Academy sites | `name`, `logoUrl`, `brandColor`, `theme.primary`, `theme.favicon` | `GET /sites/resolve` |
| Landing pay page | name, logoUrl | `brandingFor` |
| Desktop app | none (static product icons) | n/a |

Storage: the `branding.theme` setting (operator-only key, written by `PATCH /tenancy/theme`), the legacy
`tenants.name` / `logo_url` / `brand_color` kept in step, and the other `branding.*` settings (email from
name, reply-to, footer contact, short name, push name). Permission `settings.tenant.edit`, plus the
`academyBranding` entitlement for saves. Audited `settings.updated` ("Branding").

### 7.2 The Brand tab edits that source

- **Fields:** logo light/dark, icon (favicon), primary (brand) and accent (second colour), the contrast
  check (theming's AA gate), and the name per language. They are written through tenancy, never copied
  into the site document. "Second colour" on the canvas is the existing `theme.accent`, so no new brand
  field is needed.
- **One draft, one Publish (Option A).** Brand edits are held as a **staged theme** in tenancy: a new
  operator-only setting `branding.themeDraft` with its base version. Two new tenancy endpoints:
  - `PATCH /tenancy/theme/draft`: `settings.tenant.edit`, entitled, validated by `validateTenantTheme`,
    idempotent.
  - internal `applyThemeDraft({ tenantId, baseVersion })`: the same code path as `PATCH /tenancy/theme`, so
    it keeps the legacy columns, `tenantUpdated`, the cache purge and the audit.

  The editor previews the staged theme. Publish applies the site draft and, when the caller holds
  `settings.tenant.edit`, the staged theme in one action. Marketing calls tenancy first; if that fails,
  nothing is published.
- **If someone saves Branding the old way in between**, the base no longer matches. Publish refuses the
  brand part ("The brand was changed elsewhere, review it") and still offers to publish the site part.
- **Permissions:**
  - Brand: `settings.tenant.edit` + `academyBranding` (server `canEdit` from `GET /tenancy/theme`).
  - Site content: `site.content.edit`.
  - Both are owner and admin today, but the editor reads each answer separately. A caller with only
    `site.content.edit` sees the Brand tab read-only, and Publish skips the staged brand with a line in
    the summary. Custom roles (ADR-0032) can split them.
- **Audit:** the brand part is audited exactly as today (`settings.updated`, "Branding", diffs of the
  theme fields), plus `site.published` with change counts.
- **Name per language (owner ask):** the name is one `tenants.name` column today, and no rename endpoint
  exists. Plan:
  - (a) A new tenant setting `branding.localizedName` (`{ ar?: string; ru?: string }`, ≤ 80 chars each,
    `settings.tenant.edit`, audited by the settings framework). The site uses it in Stage 2. Emails and
    the app can adopt it later.
  - (b) Renaming the base name is **deferred**: it touches the slug rules, invoices and legal text. The
    Brand tab shows the name with "Contact support to change your academy's name".
  - **[owner?]** Recommended as described.
- **Bug found (favicon):** an uploaded favicon is stored as `fil_…`, but its public brand-assets URL is
  never stored. `apps/sites` therefore drops it (`httpsUrl(theme.favicon)`), and only a typed https
  favicon shows. Stage 2 fix: `/sites/resolve` returns `brandAssetUrl` for the favicon (tenancy resolves
  it, like `logo_url`). Reported to the launch session in case it matters for launch.

### 7.3 Design tab = site-only values (explicit and few)

```ts
export interface SiteDesign {
  preset: "bold" | "clean" | "night";            // canvas: Bold / Clean / Night
  type: SiteTypePairing;                          // see below; default from theme.fontId
  textSize: "regular" | "large";
  shape: "square" | "soft" | "round" | null;      // null = follow theme.radius
  mode: "system" | "light" | "dark" | null;       // null = follow theme.defaultMode
  header: { layout: "inline" | "centered"; showLanguage: boolean };
  footer: { columns: 2 | 3 | 4 };
}
```

- **No site-only colour, logo or name override.** The canvas's "Change it here for the site only" is
  dropped under Option A. **[owner?]** Recommended: confirm.
- **Type pairings come only from the vetted font list** (`ACADEMORIX_VETTED_FONTS`, spec 043):
  - "Sport condensed" is Barlow Condensed / Barlow, with Changa / Tajawal for Arabic. This is the brand
    baseline.
  - "Clean" is Geist (Latin + Cyrillic).
  - "Arabic first" is IBM Plex Sans Arabic.
  - The canvas's "Friendly rounded" and "Classic serif" are not vetted faces, so they are **not built**
    until the brand vets them ("vendor it for every surface first").
  - Russian with Barlow falls back to Roboto Condensed / Roboto (the brand's Cyrillic fallback). Those
    are self-hosted for the sites.
- **Applied through CSS variables** on `<html>`:
  - Colours are computed by `@academorix/theming` from the brand theme, in light and dark, with the AA
    gate (ui.md §1.2: no colour math in a surface). This replaces the site's own `lib/color.ts`
    derivation from Stage 2.
  - The preset maps to surface tokens (Clean: light surfaces; Bold: brand-filled hero and dark band;
    Night: dark ground in both modes).
  - Shape maps to the radius token. Type maps to the font stacks. Text size maps to the type scale.
- **Contrast:** the brand and accent are checked by theming's gate in both modes. The Design tab shows the
  canvas note "Text on your brand colour passes the contrast check in light and dark", or names which
  pair fails and what the site will use instead (the derived readable colour).

### 7.4 Preview switcher: Website / Mobile app / Email / Invoice

- **Website** is the live iframe (§10).
- **Mobile app**, **Email** and **Invoice** are **samples drawn from the staged theme** with the existing
  branding-editor samples on `integrate/launch` (`branding-editor/console-sample`, `phone-samples`,
  `email-sample`). The invoice sample is new, in HTML, with the same palette (`academyEmailPalette`,
  `band` / `bandForeground` / `keyline`) and fake lines. Each sample is labelled "Sample", with the canvas
  note "The family app picks up the same logo and colour."
- A real PDF render of the invoice is **deferred**. It would need a commerce preview endpoint that renders
  a sample PDF with a staged theme.

---

## 8. Images and the consent gate (Stage 4)

**Upload.**
- Through the existing files flow (`requestUpload` → `uploadContent` → `completeUpload`), with a new
  purpose `site_image`. The types are JPEG / PNG / WebP / HEIC only, **never SVG**, and at most 10 MB.
- The virus scan runs first. Derived WebP variants (640 / 1280 / 1920 px) are made from decoded pixels,
  so EXIF and GPS are stripped by construction (the same path as `derive.ts`).
- **The original is never public.**
- The `purpose` column is free text. The allowed list is in code, so there is no files migration unless
  a constraint is found. If one is needed, it is **files migration 9**: `integrate/launch` is at 7, and
  `claude/backlog-shell-imports-backend-4c2365` already uses 8.

**Public storage.**
- A new Encore bucket `site-media` (`public: true`). It is separate from `brand-assets`, whose rule is
  "never any other purpose".
- Only the variants of a **published** site image are copied there, under a random object key that is not
  the file id.
- Its public URL is on the provider's storage host, not under `academorix.com` (K4). This is to be
  checked on staging. If the provider host were ever under our domain, `httpsUrl`'s `OWN_IMAGE_HOSTS`
  would list it exactly.
- The UI says "Images on your website are public: anyone can see and save them."

**Marketing table `site_images`** (**marketing migration 12**; every local branch stops at 10, and Stage 1
takes 11; re-checked against every local branch when Stage 4 starts):
- tenant_id, id (`simg_`), file_id, alt (jsonb per language)
- `people`: `none_confirmed` | `tagged`
- `tagged_athlete_ids uuid[]` (never leaves marketing), `confirmed_by`, `confirmed_at`
- `status`: `scanning | ready | published | blocked | withdrawn`
- public_key, published_at, withdrawn_at, withdrawn_reason
- RLS ENABLE + FORCE, explicit tenant predicates, a PII row in the service's AGENTS.md table.

**Gate before an image can be placed or published.**
- The uploader must choose one:
  - "No children are shown in this photo" (an attestation recorded with who and when), or
  - tag every child shown (roster picker).
- Each tagged athlete needs Consent Centre **photo = yes AND marketing = yes**. The marketing kind's text
  is already "Photos or video of your child may appear on the academy's website and social channels".
  **No decision means no.**
- The rule is CD-22's consent core. If `feat/community` is merged by then, the core
  (`!c || !c.photo || !c.marketing`) is extracted from `communityExternalRefusals` into a shared
  `mediaConsentRefusals` and both call it. If it is not merged, the site gets its own function with the
  same rule, and the duplication is noted in both files and in the report.
- Refusal messages give counts, never names: "2 tagged children don't have photo and website consent
  yet." Consents are read through a safety internal endpoint (`consentsFor({ tenantId, athleteIds })`),
  which is added if absent.
- Images uploaded for logos and partners must be "no people" by kind.

**Withdrawal.**
- Marketing subscribes to `safety.consent-changed` (`feat/community`; if it is not merged, Stage 4 adds
  the same topic, flagged to the launch session).
- A withdrawal of photo or marketing for a tagged athlete does all of the following:
  - sets the image `withdrawn`;
  - deletes its public objects;
  - purges the site hosts. The public projection already omits non-`published` images, so the page is
    correct on the next render even before the purge;
  - audits `site.image_withdrawn` (ids only);
  - tells owners and admins through notifications: "A photo was removed from your website because a
    consent changed." No child name, no image.
- A daily sweep re-checks published tagged images against current consent, as a backstop for a missed
  event.

**Alt text:** required per default language for every placed image, with a hint not to name children.
The editor warns, the same way as audit A13; code cannot detect names.

---

## 9. Forms: trial booking, enquiry, registration interest (Stage 4)

**Rendering.** A plain HTML `<form method="post" action="/api/forms/<kind>">` on the site. No client JS.
- `form-action 'self'` holds (K2). The site Worker's route handler forwards the fields server-side to the
  API with the request host and `CF-Connecting-IP`, then answers **303** to the same page with `?sent=1`
  (a thank-you state) or `?error=<code>` (a message, with the form refilled from a short-lived echo of
  non-sensitive fields only).
- The site keeps dropping cookies (K1). The forwarding call carries no credential, so the identity
  site-origin guard is untouched.

**API.** `POST /sites/forms`, `auth: false`. The tenant comes from the host, and any tenant field in the
body is ignored.
- Rate limits: per IP 10 / 10 min, per tenant 200 / hour, per email/phone 5 / hour.
- Honeypot field (filled = accepted and dropped, the `website-leads.ts` pattern).
- A minimum fill time: a timestamp rendered into the form; under 3 s is dropped.
- Server-side validation. An `Idempotency-Key` is derived from a form nonce, so a double POST cannot
  duplicate.
- **Fields** (minimal): parent's name, email and/or phone, child's age or birth year (not a name, not a
  date of birth), programme of interest (a public slug), preferred trial (a position key from the live
  trials payload), message (≤ 1,000), and a marketing opt-in checkbox, unticked and recorded as given.
- **Creates:** a lead in the people CRM through a new internal `people.createWebsiteLead({ tenantId, … })`
  (`source = "website"`, `source_detail = <form kind>`). A trial booking also creates the CRM
  `trial_booking` against the chosen trial. **Never** an account, a guardian, an athlete or a child
  record.
- Staff get the existing `lead-changed` flow plus one notification, "New website enquiry", with no child
  details.
- No acknowledgement email to the visitor in v1: it could be abused to mail arbitrary addresses.
  **[owner?]** Recommended: none.
- **Bot protection:** no third-party script without the owner's yes (Turnstile would be one).
  **[owner?]** Recommended: honeypot + timing + rate limits now; revisit Turnstile if spam appears.
- **"Register"** on programme cards links to the academy's existing public registration flow when one
  exists (`/people/public/…/registrations` behind the landing's join flow). Otherwise it opens the enquiry
  form prefilled with the programme. **[owner?]** Recommended: use the existing registration flow.

---

## 10. Preview

- **Token.** `POST /marketing/site/preview` (`site.content.edit`) returns a random 32-byte token, held in
  marketing's Encore cache for **10 minutes**. It maps to `{ tenantId, userId, kind: "draft" }`. **No new
  secret is needed.** The editor renews it every 8 minutes while open.
- **Route on the site Worker.** `/~preview/<token>/<path>`. `~` cannot occur in an academy path, so it
  never collides. The sites app calls `GET /sites/preview?token=&host=` (`auth: false`, rate-limited, miss
  is `not_found`). That answer requires the token's tenant to equal the tenant of `host`, and returns the
  **draft** through `upgradeSite` → `publicSiteView`, plus the staged theme and live data (with draft
  selections).
- **Response headers for preview paths only:**
  - `Cache-Control: no-store`
  - `X-Robots-Tag: noindex, nofollow` in every environment
  - CSP `frame-ancestors <console origins>` instead of `'none'`, with no `X-Frame-Options`
  - no sitemap or robots entry

  The rendered page also has `<meta name="robots" content="noindex">`. The token never appears in a link
  inside the page: internal links in preview stay inside `/~preview/<token>/`. Outbound links get
  `rel="noreferrer"`, and the referrer policy keeps the path off other origins.
- **Request R1 (§12).** The header change lives in `security-headers.mjs` / `custom-worker.mjs`, owned by
  seo-geo.
- **Console origins:** an explicit list per environment in env config (the console hosts: workspace
  `<slug>.academorix.com` as `https://*.academorix.com`, `console.`, the staging console, and localhost in
  development). A CSP host wildcard also matches site hosts. That is harmless, because a site page cannot
  run our script, but it is noted. An academy using a **custom console domain** opens
  the preview in a new tab instead of the iframe until its domain is in the list. **[owner?]** Recommended:
  the new-tab fallback.
- **Live update and selection:** the preview route, and only it, includes a ~2 KB inline client script
  (the "preview bridge").
  - Console → iframe: `{ type: "select", sectionId }` and `{ type: "refresh" }`. The iframe answers
    `{ type: "selected", sectionId }` when a section is clicked.
  - Both sides check `event.origin` against the expected origin and use an exact `targetOrigin`. Messages
    carry ids only, never content.
  - After each autosave the console sends `refresh`, and the iframe re-renders. In Stage 3b, live remote
    edits refresh it the same way.

---

## 11. Flags and the flag-off guarantee

| Flag | Kind | Default (dev / staging / prod) | Tenant-overridable | Gates |
| --- | --- | --- | --- | --- |
| `sites.builder` | capability | on / off / off | yes (operator) | the `/website` editor, the Notices on Settings → Website and Branding, `PATCH /tenancy/theme/draft`, v2 saves, `POST /marketing/site/preview`; server-checked with `config.capabilityFlag` |
| `sites.renderer` | capability | on / off / off | yes (operator) | which renderer an academy's **next publish** selects; snapshot in `site_documents.published_renderer` (`classic` / `v2`) |

- The resolve endpoint is unauthenticated, so it cannot read flags. Publish (signed in) records the
  renderer instead.
- `/sites/resolve` returns `renderer` only when it is `v2`. A v2 document always renders v2. A v1 document
  renders `classic` unless `published_renderer = 'v2'`. The column is marketing migration 11 (Stage 1).
- **Flag-off tests:**
  - `/sites/resolve` for a classic academy answers **exactly the same JSON as today** (snapshot).
  - The classic components (moved unchanged to `components/classic/`) render **byte-identical HTML** to
    today for the existing render fixtures (`site-render.test.mjs` corpus).
  - The console shows the old Settings → Website and Branding with no Notice.
  - The new endpoints answer `failed_precondition` with the flag off.
  - The smoke test (`smoke:cf`) passes at every stage.

---

## 12. Requests to the launch session (things I must not change myself)

- **R1, preview headers (Stage 3).** In `apps/sites/security-headers.mjs` and `custom-worker.mjs`, for a
  pathname matching `^/(?:(?:en|ar|ru)/)?~preview/`:
  - replace `frame-ancestors 'none'` with the env's console origins, and drop `X-Frame-Options`;
  - add `Cache-Control: no-store`;
  - always send `X-Robots-Tag: noindex, nofollow`.

  Plus a test in `site-edge.test.mjs` that no other path gets the exception. I can write the patch for
  review if you prefer.
- **R2, packages for `apps/sites` (Stage 1/2).**
  - Add workspace `@academorix/theming` (Stage 2) and `@academorix/brand` (patterns and pictograms,
    Stage 1).
  - Add `@fontsource/barlow`, `@fontsource/barlow-condensed` and `@fontsource/changa` at the `^5.3.0`
    already in the lockfile (Stage 1), and `@fontsource/roboto` / `roboto-condensed` (Cyrillic fallback,
    same version as console).
  - No version changes, but `pnpm-lock.yaml` moves. Please say whether I may add them on my branch.
- **R3, `integrate/launch` content (Stage 2+).** Brand-tab work needs the Branding page, the theme store
  and the samples that are on `integrate/launch`, not on `feat/seo-geo`. After Stage 1 I need either
  `integrate/launch` or post-launch `main` merged into `feat/sites-builder`. Please tell me which and when.
- **R4, favicon bug** (§7.2): for your launch triage. The fix is small and on my side in Stage 2 unless you
  want it earlier.
- **R5, `feat/community` (Stage 4):** the consent topic and rule. Tell me if it will be merged before
  Stage 4. Otherwise I duplicate them and note it.

---

## 13. Stages (what each delivers, and what the owner's decisions added)

**Stage 1: the redesigned public site** (seo-geo base only)
- Domain:
  - v2 types, `upgradeSite`, `checkSiteSafety` / `siteProblems`, `publicSiteView`, `siteChanges` (pure,
    tested).
- Marketing:
  - migration 11 (`published_renderer`) and the `sites.renderer` snapshot at publish;
  - `GET /sites/data`;
  - internal whitelisted reads in tenancy, scheduling, commerce and people.
- `apps/sites`:
  - classic components moved verbatim;
  - new sections (frame, hero, text, features, numbers, FAQ, CTA, contact, typed events, programmes,
    schedule, trials, fees, branches);
  - the three presets on the current brand colour (theming arrives in Stage 2);
  - JSON-LD for new sections from real data (`Course`, `Event`, `SportsActivityLocation` with `geo`,
    `FAQPage`);
  - en / ar / ru, RTL, light and dark, phone first, 44 px targets, no client JS.
- Screenshots via a demo site.
- Ends with request R3.

**Stage 2: Design and Brand** (needs R3)
- `SiteDesign` stored in the document and applied through `@academorix/theming` variables.
- Vetted type pairings.
- Tenancy:
  - `branding.themeDraft` + `PATCH /tenancy/theme/draft` + `applyThemeDraft`;
  - `branding.localizedName`.
- The favicon fix.
- The Mobile app / Email / Invoice samples (built in console components ready for Stage 3).
- *Added by the owner's decision:* the staged theme and the samples. Before that decision, Stage 2 was
  site-only theme settings.

**Stage 3: the Website editor** (behind `sites.builder`). ui.md patterns first.
- **3a, single editor:**
  - the route and the three tabs;
  - Settings drawer, section library, drag and drop (keyboard), settings panels per section;
  - hide / duplicate / remove, undo / redo, autosave, versions;
  - preview iframe (needs R1) with device widths and the bridge;
  - preview switcher, language switch, page list + per-page SEO;
  - Publish with the change summary (site + staged brand);
  - the Notices on Settings → Website / Branding;
  - presence (avatars and "editing this section" markers), which needs only the presence service.
- **3b, shared draft:** described below.
- *Added by the owner's decision:* the one-editor shell, the Brand tab and real time (3b).

**3b, shared draft (Stage 3).**
- A `site` Room in presence, admitted by a new marketing internal access check (`site.content.edit` for
  the caller's own tenant). The tenant comes from AuthData.
- Presence frames carry identity, state and the **section id being edited**. A section id is a structural
  id, not content, which keeps `isContentFree` satisfied. This is to be checked with the presence tests;
  if an id counts as content, the marker shows "someone is editing on this page" instead.
- A new service, `services/comms/site-sync`, built on the studio-sync pattern:
  - Yjs doc shape `SITE_SHAPE` in `@academorix/collaboration`: `Y.Map` per section keyed by id, a
    `Y.Array` of ids per page, and `Y.Map` for design / header / footer;
  - it loads and persists only inside the stream handler, through `marketing.saveSiteDraftMerged`
    (`checkSiteSafety` + version bump);
  - **only the JSON draft is persisted** (no Yjs state, no cursors). The Y doc is rebuilt from the draft
    when a room opens.
- Concurrent edits to different sections merge. The same field is last writer wins. Reorders merge as
  list operations.
- Undo is the per-user `UndoManager`.
- No free-moving cursors.
- The brand part stays outside the shared doc (staged theme with its own version, §7.2).
- **Recommendation:** ship 3a first, then 3b as a separate merge. 3a alone is a complete single-editor
  product; 3b doubles the testing surface.

**Stage 4: images, forms and inner pages**
- `site_images` (marketing migration 12, re-checked when Stage 4 starts) with the consent gate.
- The `site-media` bucket and the `site_image` purpose.
- Gallery, partners, hero / text images.
- Coach consent (`site_staff_consents`) and the coaches section.
- Forms (`POST /sites/forms`, `people.createWebsiteLead`).
- Programme detail and contact pages.
- The withdrawal subscriber and the daily sweep.
- Needs R5.

**Recommended to defer (after these stages)**
- the real invoice PDF preview;
- the base academy rename;
- the places-left number;
- Turnstile;
- a live-data projection table and change-topic purges;
- "Friendly rounded" / "Classic serif" until vetted;
- custom console domains in the preview frame;
- an acknowledgement email for enquiries;
- the per-request CSP nonce (review R2, seo-geo's follow-up).

---

## 14. Test plan

- **Domain (node test):**
  - `upgradeSite` (corpus, idempotence);
  - `checkSiteSafety` (every link scheme, `javascript:`, `data:`, whitespace tricks like the R1 tab case,
    ids, limits, image refs);
  - `siteProblems`;
  - `publicSiteView` (no internal id pattern in output; hidden pages and sections removed; unpublished
    image refs removed);
  - `siteChanges` (adds, removes, moves, edits, brand);
  - `mediaConsentRefusals` (no decision → refused; photo without marketing → refused; withdrawal applies).
- **`apps/sites` (node test + smoke):**
  - every section renders with all fields, without optional ones, and in ar with RTL;
  - classic HTML byte-identical (flag-off);
  - v1 → v2 meaning test (§5.2);
  - JSON-LD from real data only (no node when data is missing);
  - no `<script>` other than JSON-LD outside `/~preview`;
  - preview headers and noindex (with R1);
  - forms POST → 303 handling;
  - `smoke:cf` at every stage.
- **Encore (through the heavy lock, Docker), each with a tenant-isolation test (the
  `security-tenancy-isolation-test` skill):**
  - `/sites/data`, `/sites/preview` and `/sites/forms`. Academy B's host never gets A's data. An
    unpublished site, an unknown host and a wrong-tenant token all answer the same `not_found`. A tenant
    in the body is ignored.
  - Internal whitelisted reads: the fields asserted exactly, with no extra keys.
  - **No person's name in any public payload:** seed staff, athletes and guardians with sentinel names and
    assert that none appear in resolve / data / preview / form answers.
  - Rate limits answer 429, the honeypot drops silently, and a form never creates a guardian or athlete
    row.
  - Images: no decision blocks, photo-only blocks, withdrawal unpublishes and notifies, the sweep catches
    a missed event, and the public bucket gets variants only.
  - Theme draft:
    - apply equals `PATCH /tenancy/theme`, including the audit;
    - a base conflict is refused;
    - a caller without `settings.tenant.edit` cannot stage or apply.
  - Flag-off: the new endpoints refuse, and the resolve JSON snapshot is unchanged.
- **Console (vitest + Playwright e2e):**
  - keyboard reorder announces and persists;
  - autosave and conflict;
  - publish summary content;
  - the Brand tab is read-only without permission;
  - the old editors are unchanged with the flag off.
- **site-sync:** two clients edit different sections and both survive. Admission is refused for another
  tenant or without permission. Frames contain no content.
- **Screenshots:** desktop 1440 and phone 390, en and ar, light and dark, home plus one inner page, into
  `.claude/worktrees/sites-builder-preview/`, with an honest weak-points list.

---

## 15. What I will NOT build

- Academy-authored HTML, CSS, script, embeds or iframes; custom code blocks; per-section CSS.
- Third-party map scripts or tiles (a plain "Get directions" link only), and third-party widgets
  (reviews, chat, social feeds).
- A blog or news section, e-commerce or checkout on the site, online payment, visitor accounts or a
  members area on the site.
- Analytics or tracking on academy sites (no owner decision yet; audit decision 4).
- Site-only brand colours, logos or names (Option A, one source). Font upload. Unvetted faces.
- Live head counts, rosters, results, attendance, or any child's name or photo without the §8 gate.
- Custom website domains switched on (review S2 stays). Changes to the Worker entry, security headers,
  dependency versions or the SEO code outside the requests in §12.
- Free-moving cursors; version history beyond "discard draft"; scheduled publishing; AI-written content
  or translation.
- Removal of Settings → Website or Settings → Branding (they stay until the flag is on everywhere).

---

## 16. Open questions (recommended answer first)

1. Brand edits in the one draft through a tenancy-staged theme, published together (§7.2)? **Yes.**
2. Site-only colour override dropped? **Yes.**
3. Name per language as a new setting; base rename deferred? **Yes.**
4. Availability as a word, not "3 places left"? **Word only.**
5. Programme cards per team, chosen by the academy? **Per team.**
6. Live data at most ~7 min old, with no change-topic purge yet? **Yes.**
7. Forms: no acknowledgement email, no Turnstile for now? **Yes.**
8. Register button uses the existing public registration flow? **Yes.**
9. v2 is one-way for the old form editor? **Yes, with the notice.**
10. Custom console domains: preview in a new tab? **Yes.**
11. Editor on phones: read-only preview + Publish? **Yes.**
12. "Powered by Academorix": keep as plain text (audit A12)? **Plain text; link is the owner's call.**
13. Stage 3b (shared Yjs draft) as its own merge after 3a? **Yes.**

## 17. New strings

None in Stage 0. From Stage 1 on, every new en / ar / ru string is listed in each stage report as a
**draft for the owner's native read** (`apps/sites/lib/labels.ts`, the console i18n locales).
