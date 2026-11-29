import { createHash } from "node:crypto";

import { fromPublicId, toPublicId } from "@academorix/db";
import { ACADEMORIX_ROLES } from "@academorix/iam";
import type { SiteDocumentV2, SiteImage, SiteImagePeople, SiteText } from "@academorix/domain";
import { info, warn } from "encore.dev/log";
import {
  commerce,
  files,
  iam,
  identity,
  marketing,
  people,
  safety,
  scheduling,
  settings,
  tenancy,
} from "~encore/clients";

import { normaliseWidgetSite } from "@academorix/domain";

import type { AuthData } from "../../../../../lib/auth-data";
import { authAs, grant } from "../../../../../lib/synthetic-auth";
import type { SeedNewsPost } from "../../../../../lib/seed/site-content-elite";
import { seedLegal } from "./dev-seed-website-legal";
import { seedMarks } from "./dev-seed-website-marks";
import { seedOffers } from "./dev-seed-website-offers";
import {
  DAY,
  buildSiteDocument,
  canonical,
  coreOnly,
  declarationOf,
  downloadSlots,
  dubaiDate,
  dubaiTime,
  isSeedPicture,
  nextWeekday,
  pictureOf,
  pictureSlots,
  readSitePdf,
  readSitePicture,
  seriesOf,
  type SiteIds,
  type WebsiteSeedInput,
  type WebsiteSeedResult,
} from "../../../../../lib/seed/site-seed";
import {
  SITE_REGIONS,
  siteAcademy,
  type SiteAcademySpec,
  type SiteTeamSpec,
  type SiteTrialSpec,
} from "../../../../../lib/seed/site-world";

/*
 * The website step of the demo world (owner, 15 Nov: the demo academies' websites come from our
 * own backend, never static files or Sanity). For one academy (lib/seed/site-world.ts) it loads, through
 * the owning services' own endpoints and as the academy's own members:
 *
 *   tenancy     the sports, branch profiles, a season, the website groups (teams with an age rule,
 *               a registration window, a plan and coaches), the coaches' staff records, grants and
 *               APPROVED official photos (a reviewer adds them, as in the console)
 *   commerce    the plans the fees show
 *   scheduling  the bookable spaces, a weekly training series per group (the timetable) and
 *               bookable trial sessions
 *   settings    each coach's own "Show me on the academy website" yes (as that coach)
 *   safety      a guardian's photo yes for the athletes tagged in a picture (Elite)
 *   files +     the pictures (purpose `site_image`, uploaded as the owner) registered with who is
 *   marketing   in them; the download sections' PDFs (purpose `site_download`); news posts; a test
 *               widget key; the academy's own store app where the spec has one (tenancy's
 *               `branded_app` add-on started, the listing recorded with marketing's
 *               `setSiteBrandedApp`); then the website document is saved and published with the
 *               editor's own save and publish (`saveSiteV2`, `publishSiteV2`)
 *
 * Idempotent: every block looks at what is there first (staff by person, teams by node or name,
 * series and trials by team and title, pictures by the slot the published document holds them
 * in, posts by title, the key by name) and the document is saved and published only when it
 * differs from the draft and the live copy. Running the seed twice changes nothing. Trial dates
 * and the open day move with the calendar, so a run on a later day may add a trial and publish.
 *
 * Seed data only (the dev seed's policy gates the caller): fictional academies and people.
 */

/** The coach's own answer (marketing settings-definitions.ts `marketing.website.showMe`). */
const SHOW_ME_KEY = "marketing.website.showMe";

const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
const RSVP = { required: false, opensDaysBefore: 7, closesHoursBefore: 2, reminderHoursBefore: 24 };

type Caller = { authData: AuthData };

// --- the step ---------------------------------------------------------------------------------

export async function seedDemoWebsite(input: WebsiteSeedInput): Promise<WebsiteSeedResult> {
  const spec = siteAcademy(input.slug);
  const out: WebsiteSeedResult = { slug: input.slug, site: "skipped", done: [], failures: [] };
  if (!spec) return out;
  const run = new WebsiteRun(spec, input, out);
  try {
    await run.all();
  } catch (e) {
    out.site = "failed";
    out.failures.push(`website: ${message(e)}`);
  }
  (out.failures.length ? warn : info)("demo website seeded", {
    slug: input.slug,
    site: out.site,
    failures: out.failures.length,
  });
  return out;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * `fn` again while it fails with an answer that only means "not yet" (another service's copy of a
 * record it has just been told about, a picture's copies still being made): `attempt` is passed
 * so each try can carry its own idempotency key. About 30 seconds at most.
 */
async function untilReady<T>(
  fn: (attempt: number) => Promise<T>,
  notYet: RegExp,
  tries = 60,
  ms = 500,
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn(i);
    } catch (e) {
      if (i >= tries - 1 || !notYet.test(message(e))) throw e;
      await sleep(ms);
    }
  }
}

/** The answers that mean another service has not caught up yet. */
const NOT_YET_STAFF = /staff member not found/i;
const NOT_YET_PHOTO = /still being checked/i;
const NOT_YET_ATHLETE = /athlete not found|not found/i;
/** A trial time that clashes with something its coach already runs that day. */
const CLASH = /can't be booked|is coaching|double/i;

/** A coach's working-with-children credentials, as the console's Credentials board records them. */
const CREDENTIALS = [
  ["background_check", "Dubai Police, good conduct certificate"],
  ["licence", "Coaching licence, level 2"],
  ["first_aid", "Paediatric first aid"],
] as const;

class WebsiteRun {
  private readonly now: Date;
  private readonly seeder: Caller;
  private owner!: Caller;
  private ownerId = "";
  private seasonId: string | null = null;
  private seasonCutoff = "2026-12-31";
  private readonly planIds = new Map<
    string,
    { id: string; name: string; price: { amountMinor: number; currency: string } }
  >();
  private readonly staffIds = new Map<string, string>();
  private readonly teamIds = new Map<string, string>();
  private readonly resourceIds = new Map<string, string>();
  private readonly trialIds = new Map<string, string>();
  private readonly athleteIds = new Map<string, string>();
  /** Seed asset → registered picture key. */
  private readonly pictureKeys = new Map<string, string>();
  /** Seed PDF → registered download key. */
  private readonly downloadKeys = new Map<string, string>();
  /** Offer key → ref (`sibling` or `dsc_…`) and camp key → `prd_…` (./dev-seed-website-offers.ts). */
  private offerIds = new Map<string, string>();
  private campIds = new Map<string, string>();

  constructor(
    private readonly spec: SiteAcademySpec,
    private readonly input: WebsiteSeedInput,
    private readonly out: WebsiteSeedResult,
  ) {
    this.now = input.now ?? new Date();
    this.seeder = {
      authData: authAs({
        tenantID: input.tenantId,
        // One caller for every run: commerce binds an idempotency key to the caller, so a key a
        // run used must meet the same caller on the next one (a replay), not a new random id.
        userID: toPublicId("user", fromPublicId("tenant", input.tenantId)),
        grants: Object.keys(ACADEMORIX_ROLES).map((r) => grant(r, input.rootPath)),
        name: "Website seed",
      }),
    };
  }

  private key(...parts: string[]): string {
    return `site-${this.input.tenantId.slice(4, 30)}-${parts.join("-")}`
      .replace(/[^A-Za-z0-9_.:-]/g, "_")
      .slice(0, 128);
  }

  private nameOf(person: string): string {
    const u = [...this.input.world.users, ...this.input.world.tenancy.people].find(
      (x) => x.id === person,
    );
    return u ? `${u.firstName} ${u.lastName}` : "Demo member";
  }

  private as(person: string, grants: readonly (readonly [string, string])[]): Caller {
    return {
      authData: authAs({
        tenantID: this.input.tenantId,
        userID: this.input.userIds.get(person),
        name: this.nameOf(person),
        grants: grants.map(([r, p]) => grant(r, p)),
      }),
    };
  }

  private async block(name: string, fn: () => Promise<string | null>): Promise<void> {
    try {
      const r = await fn();
      if (r) this.out.done.push(`${name}: ${r}`);
    } catch (e) {
      this.out.failures.push(`${name}: ${message(e)}`);
    }
  }

  async all(): Promise<void> {
    const ownerId = this.input.userIds.get(this.spec.owner);
    if (!ownerId) throw new Error(`no login for the owner ${this.spec.owner}`);
    this.ownerId = ownerId;
    this.owner = this.as(this.spec.owner, [["owner", this.input.rootPath]]);

    await this.block("sports", () => this.sports());
    await this.block("branches", () => this.branches());
    await this.block("season", () => this.season());
    await this.block("plans", () => this.plans());
    await this.block("staff", () => this.staff());
    await this.block("credentials", () => this.credentials());
    await this.block("teams", () => this.teams());
    await this.block("coaches", () => this.coachAccess());
    await this.block("coach answers", () => this.showMe());
    await this.block("coach photos", () => this.coachPhotos());
    await this.block("spaces", () => this.resources());
    await this.block("timetable", () => this.timetable());
    await this.block("trials", () => this.trials());
    await this.block("offers", () => this.offers());
    await this.block("photo consent", () => this.photoConsent());
    await this.block("pictures", () => this.pictures());
    await this.block("downloads", () => this.downloads());
    await this.block("news", () => this.news());
    await this.block("widget key", () => this.widgetKey());
    await this.block("app", () => this.brandedApp());
    await this.block("marks", () =>
      seedMarks(this.spec, { tenantId: this.input.tenantId, staffIds: this.staffIds }),
    );
    // Before the document goes live: a site needs a published privacy policy.
    await this.block("policies and trial words", () => this.legal());
    await this.publish();
  }

  // --- tenancy: sports, branches, season, plans, staff, teams ---------------------------------

  private async sports(): Promise<string | null> {
    const { sports } = await tenancy.adminSports(this.seeder);
    let n = 0;
    for (const key of this.spec.sports) {
      if (sports.find((s) => s.sportKey === key)?.enabled) continue;
      await tenancy.setSportEnabled(
        { idempotencyKey: this.key("sport", key), sportKey: key, enabled: true },
        this.seeder,
      );
      n++;
    }
    return n ? `${n} switched on` : null;
  }

  private async branches(): Promise<string | null> {
    if (!this.spec.branches.length) return null;
    const wanted = [...new Set(this.spec.branches.map((b) => b.region))];
    const { regions } = await tenancy.seedDemoRegions({
      tenantId: this.input.tenantId,
      regions: wanted.map((r) => ({
        ...SITE_REGIONS[r],
        countries: [...SITE_REGIONS[r].countries],
      })),
    });
    const regionId = (r: "uae" | "ksa") => regions.find((x) => x.name === SITE_REGIONS[r].name)?.id;
    const s = await tenancy.adminStructure(this.seeder);
    let n = 0;
    for (const org of s.organizations)
      for (const { branch } of org.branches) {
        const b = this.spec.branches.find(
          (x) => this.input.scopeIds.get(x.node) === branch.scopeId,
        );
        const region = b ? regionId(b.region) : undefined;
        if (!b || !region) continue;
        const same =
          branch.address === b.profile.address &&
          branch.regionId === region &&
          [...branch.sports].sort().join() === [...b.profile.sports].sort().join();
        if (same) continue;
        await tenancy.upsertBranch(
          {
            idempotencyKey: this.key("branch", branch.scopeId, String(b.profile.sports.length)),
            scopeId: branch.scopeId,
            organizationScopeId: branch.organizationScopeId,
            regionId: region,
            name: branch.name,
            address: b.profile.address,
            city: b.profile.city,
            sports: [...b.profile.sports],
            capacity: b.profile.capacity,
            facilities: [...b.profile.facilities],
          },
          this.seeder,
        );
        n++;
      }
    return n ? `${n} branch profiles` : null;
  }

  private async season(): Promise<string | null> {
    const { seasons } = await tenancy.adminSeasons(this.seeder);
    const want = this.spec.season;
    const found = want
      ? seasons.find((s) => s.season.name === want.name)
      : // The academy's own: the active season of the organisation its website groups sit in.
        (seasons.find(
          (s) =>
            s.season.status === "active" &&
            s.season.organizationScopeId === this.input.scopeIds.get("scp_org_sport"),
        ) ?? seasons.find((s) => s.season.status === "active"));
    if (found) {
      this.seasonId = found.season.id;
      this.seasonCutoff = found.season.ageCutoff || this.seasonCutoff;
      return null;
    }
    if (!want) return "no active season";
    const r = await tenancy.saveSeason(
      { id: null, name: want.name, status: "active", startsOn: want.startsOn, endsOn: want.endsOn },
      this.seeder,
    );
    this.seasonId = r.id;
    this.seasonCutoff = `${want.startsOn.slice(0, 4)}-12-31`;
    return "1 season";
  }

  private async plans(): Promise<string | null> {
    let n = 0;
    // A demo-world plan was made by the demo world's own seeding, with a caller of its own that
    // commerce binds the key to: it is found by what it is, never made again under its old key.
    const held = (await commerce.membershipPlans(this.seeder)).plans;
    for (const p of this.spec.plans) {
      const world = p.worldPlan
        ? this.input.world.plans.find((x) => x.id === p.worldPlan)
        : undefined;
      const name = world?.name ?? p.name;
      const cadence = world?.cadence ?? p.cadence;
      const amountMinor = world?.price.amountMinor ?? p.priceMinor;
      const have = held.find(
        (x) => x.name === name && x.cadence === cadence && x.price.amountMinor === amountMinor,
      );
      const r =
        have ??
        (await commerce.upsertPlan(
          {
            idempotencyKey: this.key("plan", p.key),
            name,
            cadence,
            priceMinor: amountMinor,
            currency: world?.price.currency ?? "AED",
            description: world?.description ?? p.description?.en ?? p.name,
            active: true,
          },
          this.seeder,
        ));
      this.planIds.set(p.key, {
        id: r.id,
        name,
        price: { amountMinor, currency: "AED" },
      });
      if (!have) n++;
    }
    return n ? `${n} plans` : null;
  }

  /** The fees section's offers and camps: records of Finance, through commerce. */
  private async offers(): Promise<string | null> {
    const r = await seedOffers(this.spec, {
      tenantId: this.input.tenantId,
      seeder: this.seeder,
      teamIds: this.teamIds,
      key: (...p) => this.key(...p),
      now: this.now,
    });
    this.offerIds = r.offers;
    this.campIds = r.camps;
    return r.note;
  }

  private async legal(): Promise<string | null> {
    return seedLegal(this.spec, {
      tenantId: this.input.tenantId,
      owner: this.owner,
      key: (...p) => this.key(...p),
    });
  }

  private async staffByUser(): Promise<Map<string, { id: string; hasApproved: boolean }>> {
    const { staff } = await tenancy.adminStaff(this.seeder);
    return new Map(
      staff.map((s) => [
        s.staff.userId,
        { id: s.staff.id, hasApproved: s.officialPhoto?.hasApproved === true },
      ]),
    );
  }

  private async staff(): Promise<string | null> {
    const have = await this.staffByUser();
    let n = 0;
    for (const c of this.spec.coaches) {
      const userId = this.input.userIds.get(c.person);
      if (!userId) throw new Error(`no login for ${c.person}`);
      const found = have.get(userId);
      if (found) {
        this.staffIds.set(c.person, found.id);
        continue;
      }
      const r = await tenancy.saveStaff(
        { staffId: null, userId, name: c.name, title: c.title, email: null, office: false },
        this.seeder,
      );
      this.staffIds.set(c.person, r.staffId);
      n++;
    }
    return n ? `${n} staff records` : null;
  }

  /**
   * The website coaches' credentials (background check, licence, first aid): the vetting gate
   * refuses to put a coach without them on a group or a session. A kind safety already holds for
   * the coach (the care area's seed, an earlier run) is left alone. Safety learns of a new staff
   * record by an event, so a first save may wait for it.
   */
  private async credentials(): Promise<string | null> {
    // A staff record safety does not hold yet is fed to it directly (its documented interim /
    // dev-seed feed, an idempotent upsert): the staff-changed event reaches it too, but a seed
    // (and `encore test`) must not depend on its timing. The event later carries the groups.
    const held = new Set((await safety.credentialBoard(this.seeder)).rows.map((r) => r.staffId));
    for (const c of this.spec.coaches) {
      const staffId = this.staffIds.get(c.person);
      const userId = this.input.userIds.get(c.person);
      if (staffId && userId && !held.has(staffId))
        await safety.syncStaff({ staffId, userId, name: c.name, title: c.title }, this.seeder);
    }
    const { rows } = await untilReady(async () => {
      const board = await safety.credentialBoard(this.seeder);
      const missing = [...this.staffIds.values()].filter(
        (id) => !board.rows.some((r) => r.staffId === id),
      );
      if (missing.length) throw new Error("staff member not found");
      return board;
    }, NOT_YET_STAFF);
    const today = this.now.getTime();
    const day = (n: number) => new Date(today + n * DAY).toISOString().slice(0, 10);
    let n = 0;
    for (const [person, staffId] of this.staffIds) {
      const row = rows.find((r) => r.staffId === staffId);
      for (const [kind, issuer] of CREDENTIALS) {
        const cell = row?.credentials.find((c) => c.kind === kind);
        if (cell && cell.status !== "missing") continue;
        await untilReady(
          () =>
            safety.saveCredential(
              {
                idempotencyKey: this.key("credential", person, kind),
                staffId,
                kind,
                issuer,
                referenceLast4: "0000",
                issuedOn: day(-300),
                expiresOn: day(400),
              },
              this.seeder,
            ),
          NOT_YET_STAFF,
        );
        n++;
      }
    }
    return n ? `${n} credentials` : null;
  }

  private teamOfScope(scopeId: string | undefined): string | null {
    return scopeId ? toPublicId("team", fromPublicId("scope", scopeId)) : null;
  }

  private async teams(): Promise<string | null> {
    const { teams: listed } = await tenancy.adminTeams(this.seeder);
    let made = 0;
    for (const t of this.spec.teams) {
      if (t.worldTeam) {
        const id = this.teamOfScope(this.input.scopeIds.get(`scp_${t.worldTeam}`));
        if (id) this.teamIds.set(t.key, id);
        continue;
      }
      const branchScopeId = t.branch ? this.input.scopeIds.get(t.branch) : undefined;
      let teamId: string | null = null;
      let fresh = false;
      if (t.node) {
        teamId = this.teamOfScope(this.input.scopeIds.get(t.node));
        if (!teamId) continue;
        const { teams } = await tenancy.siteTeams({
          tenantId: this.input.tenantId,
          refs: [teamId],
        });
        fresh = teams.length === 0;
      } else {
        const found = listed.find(
          (x) =>
            x.team.name === t.name && (!branchScopeId || x.team.branchScopeId === branchScopeId),
        );
        if (found) teamId = found.team.id;
        else {
          if (!branchScopeId) continue;
          const r = await tenancy.upsertTeam(
            {
              idempotencyKey: this.key("team", t.key),
              branchScopeId,
              seasonId: this.seasonId,
              name: t.name,
              sportKey: t.sport,
              ageGroup: t.ageGroup,
              level: t.level,
              capacity: t.capacity,
              coaches: this.coachesOf(t),
            },
            this.seeder,
          );
          teamId = r.id;
          fresh = true;
        }
      }
      this.teamIds.set(t.key, teamId);
      if (fresh) {
        await this.saveTeam(t, teamId);
        made++;
      }
    }
    return made ? `${made} groups` : null;
  }

  private coachesOf(t: SiteTeamSpec): { staffId: string; role: "head_coach" | "assistant" }[] {
    return t.coaches.flatMap((p, i) => {
      const staffId = this.staffIds.get(p);
      return staffId
        ? [{ staffId, role: i === 0 ? ("head_coach" as const) : ("assistant" as const) }]
        : [];
    });
  }

  /** The team's full profile (age rule, window, plan, coaches), then the syncs its sessions need. */
  private async saveTeam(t: SiteTeamSpec, teamId: string): Promise<void> {
    const seasons = (await tenancy.adminSeasons(this.seeder)).seasons;
    const season = seasons.find((s) => s.season.id === this.seasonId)?.season ?? null;
    const snap = await tenancy.saveTeam(
      {
        teamId,
        name: t.name,
        sportKey: t.sport,
        ageGroup: t.ageGroup,
        level: t.level,
        capacity: t.capacity,
        status: "active",
        seasonId: this.seasonId,
        ageRule: { cutoff: this.seasonCutoff, minAge: t.minAge, maxAge: t.maxAge },
        registrationWindow: {
          id: `win_site_${t.key.replace(/[^a-z0-9]/g, "_")}`,
          name: "Website groups",
          capacity: t.capacity,
          registered: t.registered,
          closesAt: new Date(this.now.getTime() + 150 * DAY).toISOString(),
        },
        plan: t.plan ? (this.planIds.get(t.plan) ?? null) : null,
        coaches: this.coachesOf(t),
      },
      this.seeder,
    );
    await people.syncTeam({
      tenantId: this.input.tenantId,
      team: {
        id: snap.teamId,
        scopeId: snap.scopeId,
        scopePath: snap.scopePath,
        branchScopeId: snap.branch?.scopeId ?? snap.scopeId,
        branchPath: snap.branch?.path ?? snap.scopePath,
        branchName: snap.branch?.name ?? "",
        seasonId: this.seasonId ?? "",
        seasonName: season?.name ?? "",
        seasonStatus: season?.status ?? "active",
        name: snap.name,
        sportKey: snap.sportKey,
        ageGroup: snap.ageGroup,
        level: snap.level,
        capacity: snap.capacity,
        status: snap.status,
        ageRule: snap.ageRule,
        coachUserIds: snap.coaches.flatMap((c) => (c.userId ? [c.userId] : [])),
        plan: snap.plan,
        registrationWindow: snap.registrationWindow,
      },
    });
    await scheduling.syncTeam(
      {
        teamId,
        name: snap.name,
        sportKey: snap.sportKey,
        ageGroup: snap.ageGroup,
        branchScopeId: snap.branch?.scopeId ?? null,
        branchName: snap.branch?.name ?? "",
        coachStaffIds: snap.coaches.map((c) => c.staffId),
        status: "active",
      },
      this.seeder,
    );
  }

  // --- the coaches: membership, a staff grant on their groups, their own yes, the photo --------

  private async coachAccess(): Promise<string | null> {
    const extra = new Set(this.input.world.tenancy.people.map((p) => p.id));
    const held = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await iam.listGrants({ limit: 100, cursor }, this.seeder);
      for (const g of page.items) if (g.role) held.add(`${g.subjectUserId}|${g.role}|${g.scopeId}`);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    let n = 0;
    for (const c of this.spec.coaches) {
      const userId = this.input.userIds.get(c.person);
      if (!userId) continue;
      if (extra.has(c.person))
        await identity.addMembership({
          userId,
          tenantId: this.input.tenantId,
          personas: ["coach"],
          requireVerified: false,
          restartFactorGrace: true,
        });
      for (const t of this.spec.teams) {
        const i = t.coaches.indexOf(c.person);
        const teamId = this.teamIds.get(t.key);
        if (i < 0 || !teamId) continue;
        const role = i === 0 ? "head_coach" : "coach";
        const scopeId = toPublicId("scope", fromPublicId("team", teamId));
        if (held.has(`${userId}|${role}|${scopeId}`)) continue;
        await iam.createGrant(
          {
            idempotencyKey: this.key("grant", c.person, t.key),
            subjectUserId: userId,
            role,
            scopeId,
          },
          this.seeder,
        );
        held.add(`${userId}|${role}|${scopeId}`);
        n++;
      }
    }
    return n ? `${n} coach grants` : null;
  }

  /** The coach, signed in: their own setting is theirs to answer. */
  private coachCaller(person: string): Caller {
    return this.as(person, [["coach", this.input.rootPath]]);
  }

  private async showMe(): Promise<string | null> {
    let n = 0;
    for (const c of this.spec.coaches) {
      if (!this.input.userIds.get(c.person)) continue;
      const as = this.coachCaller(c.person);
      const set = await settings.effectiveInternal({ scope: "user" }, as);
      if (set.entries.find((e) => e.key === SHOW_ME_KEY)?.value === true) continue;
      await settings.putValue(
        {
          idempotencyKey: this.key("show-me", c.person),
          scope: "user",
          key: SHOW_ME_KEY,
          value: true,
        },
        as,
      );
      n++;
    }
    return n ? `${n} said yes` : null;
  }

  /** Upload bytes as `as` the way the apps do; the file id once it is stored. */
  private async upload(
    as: Caller,
    key: string,
    purpose: string,
    asset: string,
    type: "webp" | "pdf" = "webp",
  ): Promise<string> {
    const bytes = type === "pdf" ? readSitePdf(asset) : readSitePicture(asset);
    if (!bytes) throw new Error(`no file ${asset}.${type}`);
    const mime = type === "pdf" ? "application/pdf" : "image/webp";
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const r = await files.requestUpload(
      {
        idempotencyKey: this.key("file", key),
        purpose,
        name: `${asset}.${type}`,
        mime,
        sizeBytes: bytes.length,
        sha256,
      },
      as,
    );
    if (r.file.status === "pending" && r.uploadUrl) {
      await files.seedDemoUpload({
        uploadUrl: r.uploadUrl,
        mime,
        base64: Buffer.from(bytes).toString("base64"),
      });
      await files.completeUpload(
        { idempotencyKey: this.key("file-done", key), fileId: r.file.id },
        as,
      );
    }
    return r.file.id;
  }

  /** Wait for the scan's verdict (local: at once; a few seconds at most). */
  private async scanned(as: Caller, fileId: string): Promise<void> {
    for (let i = 0; i < 40; i++) {
      const f = await files.fileStatus({ fileId }, as);
      if (f.status === "clean") return;
      if (f.status === "infected" || f.status === "unscannable")
        throw new Error(`picture ${f.status}`);
      await sleep(250);
    }
    throw new Error("picture still being checked");
  }

  private async coachPhotos(): Promise<string | null> {
    const have = await this.staffByUser();
    let n = 0;
    for (const c of this.spec.coaches) {
      const userId = this.input.userIds.get(c.person);
      const staff = userId ? have.get(userId) : undefined;
      if (!staff || staff.hasApproved) continue;
      const fileId = await this.upload(
        this.owner,
        `staff-${c.person}`,
        "staff_official_photo",
        c.photo,
      );
      await this.scanned(this.owner, fileId);
      // Approved at once, so its small copies must exist first: they are made after the scan.
      await untilReady(
        (i) =>
          tenancy.setStaffPhoto(
            {
              idempotencyKey: this.key("staff-photo", c.person, String(i)),
              staffId: staff.id,
              fileId,
            },
            this.owner,
          ),
        NOT_YET_PHOTO,
      );
      n++;
    }
    return n ? `${n} official photos approved` : null;
  }

  // --- scheduling: spaces, the weekly timetable, trial dates ----------------------------------

  private async resources(): Promise<string | null> {
    const have = (await scheduling.resources({}, this.seeder)).items;
    let n = 0;
    // The demo world's own spaces (Pitch 1 …) are found by name; the website's are added.
    for (const r of have) this.resourceIds.set(`${r.branchScopeId}|${r.name}`, r.id);
    for (const r of this.spec.resources) {
      const branchScopeId = this.input.scopeIds.get(r.branch);
      if (!branchScopeId || this.resourceIds.has(`${branchScopeId}|${r.name}`)) continue;
      const saved = await scheduling.saveResource(
        {
          idempotencyKey: this.key("resource", r.key),
          kind: r.kind,
          name: r.name,
          branchScopeId,
          capacity: r.capacity,
          shared: false,
          sportKeys: [r.sport],
        },
        this.seeder,
      );
      this.resourceIds.set(`${branchScopeId}|${r.name}`, saved.id);
      n++;
    }
    return n ? `${n} spaces` : null;
  }

  private spaceOf(t: SiteTeamSpec): string[] {
    const branchScopeId = t.branch ? this.input.scopeIds.get(t.branch) : undefined;
    if (!t.resource || !branchScopeId) return [];
    const named =
      this.spec.resources.find((r) => r.key === t.resource)?.name ??
      // A demo-world space (DEMO_RESOURCES): pitch-1 → "Pitch 1".
      t.resource.replace(/^(\w)(\w*)-(\w+)$/, (_m, a: string, b: string, c: string) =>
        c === "25" ? "25m Pool" : `${a.toUpperCase()}${b} ${c}`,
      );
    const id = this.resourceIds.get(`${branchScopeId}|${named}`);
    return id ? [id] : [];
  }

  private async events(from: Date, days: number, kind: "training" | "trial") {
    return (
      await scheduling.events(
        {
          from: from.toISOString(),
          to: new Date(from.getTime() + days * DAY).toISOString(),
          view: "coach",
          kind,
        },
        this.seeder,
      )
    ).items.map((x) => x.event);
  }

  private async timetable(): Promise<string | null> {
    let n = 0;
    for (const t of this.spec.teams) {
      const teamId = this.teamIds.get(t.key);
      if (!teamId) continue;
      // The demo world books its squads' sessions one by one for three weeks: their weekly
      // series starts after that, at the same times, so no session is booked twice.
      const startDays = t.worldTeam ? 22 : 1;
      const from = new Date(this.now.getTime() + (startDays - 1) * DAY);
      const title = `${t.name} — weekly session`;
      const have = await this.events(from, 21, "training");
      for (const g of seriesOf(t.slots)) {
        const there = have.some(
          (e) => e.teamId === teamId && e.title === title && dubaiTime(e.startsAt) === g.start,
        );
        if (there) continue;
        const date = nextWeekday(this.now, startDays, g.weekdays);
        await scheduling.createSessions(
          {
            idempotencyKey: this.key("series", t.key, g.start, date),
            teamId,
            kind: "training",
            title,
            startLocal: `${date}T${g.start}`,
            durationMinutes: g.minutes,
            resourceIds: this.spaceOf(t),
            coachStaffIds: this.coachesOf(t).map((c) => c.staffId),
            recurrence: {
              frequency: "weekly",
              interval: 1,
              weekdays: g.weekdays.map((d) => WEEKDAYS[d]!),
              until: null,
              count: null,
            },
            skipBreaks: true,
            rsvp: RSVP,
            acknowledgeWarnings: true,
          },
          this.seeder,
        );
        n++;
      }
    }
    return n ? `${n} weekly series` : null;
  }

  /**
   * Every trial has this many open dates ahead of today, a week apart, so the booking picker
   * shows a choice for each sport and one date passing never empties it.
   */
  private static readonly TRIAL_DATES = 2;

  /** Whole days from today (Dubai) to a date (`YYYY-MM-DD`). */
  private daysTo(date: string): number {
    return Math.round(
      (Date.parse(`${date}T12:00:00Z`) - Date.parse(`${dubaiDate(this.now, 0)}T12:00:00Z`)) / DAY,
    );
  }

  /**
   * One bookable trial date for `tr` on its weekday, from `ahead` days on. The coach may already
   * run a match or a session then (the demo world's calendar moves with today): the same weekday
   * a week later, up to three weeks on.
   */
  private async trialDate(
    tr: SiteTrialSpec,
    team: SiteTeamSpec,
    teamId: string,
    ahead: number,
  ): Promise<{ id: string; date: string } | null> {
    const title = tr.label.en ?? tr.key;
    let made: { id: string; date: string } | null = null;
    for (let week = 0; week < 4 && !made; week++) {
      const date = nextWeekday(this.now, ahead + 7 * week, [tr.weekday]);
      try {
        const r = await scheduling.createSessions(
          {
            idempotencyKey: this.key("trial", tr.key, date),
            teamId,
            kind: "trial",
            title,
            startLocal: `${date}T${tr.start}`,
            durationMinutes: tr.minutes,
            resourceIds: [],
            coachStaffIds: this.coachesOf(team)
              .slice(0, 1)
              .map((c) => c.staffId),
            recurrence: null,
            skipBreaks: true,
            rsvp: RSVP,
            acknowledgeWarnings: true,
          },
          this.seeder,
        );
        if (r.eventIds[0]) made = { id: r.eventIds[0], date };
      } catch (e) {
        if (week === 3 || !CLASH.test(message(e))) throw e;
      }
    }
    if (!made) return null;
    await scheduling.setSessionBooking(
      {
        idempotencyKey: this.key("trial-booking", tr.key, made.date),
        id: made.id,
        bookable: true,
        capacity: tr.capacity,
      },
      this.seeder,
    );
    return made;
  }

  private async trials(): Promise<string | null> {
    const have = await this.events(this.now, 60, "trial");
    let n = 0;
    for (const tr of this.spec.trials) {
      const team = this.spec.teams.find((t) => t.key === tr.team);
      const teamId = team ? this.teamIds.get(team.key) : undefined;
      if (!team || !teamId) continue;
      const title = tr.label.en ?? tr.key;
      // The dates still ahead (a past one never counts: a re-seed on a later day makes new ones).
      const upcoming = have
        .filter(
          (e) =>
            e.teamId === teamId &&
            e.title === title &&
            e.status === "scheduled" &&
            Date.parse(e.startsAt) > this.now.getTime(),
        )
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      if (upcoming[0]) this.trialIds.set(tr.key, upcoming[0].id);
      const last = upcoming.at(-1);
      let ahead = last
        ? this.daysTo(dubaiDate(new Date(Date.parse(last.startsAt)), 0)) + 7
        : tr.daysAhead;
      for (let k = upcoming.length; k < WebsiteRun.TRIAL_DATES; k++) {
        const made = await this.trialDate(tr, team, teamId, ahead);
        if (!made) break;
        if (!this.trialIds.has(tr.key)) this.trialIds.set(tr.key, made.id);
        ahead = this.daysTo(made.date) + 7;
        n++;
      }
    }
    return n ? `${n} trial dates` : null;
  }

  // --- pictures, consent, news, the widget key ------------------------------------------------

  /** The demo world's athletes tagged in a picture, by seed id → their athlete id. */
  private async findAthletes(): Promise<void> {
    const tagged = new Set(this.spec.pictures.flatMap((p) => p.athletes ?? []));
    if (!tagged.size) return;
    const world = this.input.world.athletes.filter((a) => tagged.has(a.id));
    let cursor: string | undefined;
    for (let i = 0; i < 20; i++) {
      const page = await people.listAthletes(
        { limit: 100, ...(cursor ? { cursor } : {}) },
        this.seeder,
      );
      for (const r of page.items) {
        const w = world.find(
          (a) =>
            a.firstName === r.athlete.firstName &&
            a.lastName === r.athlete.lastName &&
            a.dateOfBirth === r.athlete.dateOfBirth,
        );
        if (w) this.athleteIds.set(w.id, r.athlete.id);
      }
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
  }

  /**
   * A picture of athletes is public only while every one tagged has photo consent (people's
   * answer AND the Consent Centre's Photo and Marketing yes). People's answer is the world's; the Consent Centre yes
   * is recorded here by the child's guardian when it is missing (the care area records the same).
   */
  private async photoConsent(): Promise<string | null> {
    await this.findAthletes();
    if (!this.athleteIds.size) return null;
    const { decisions } = await safety.mediaConsents({
      authData: authAs({ tenantID: this.input.tenantId, name: "Website seed" }),
    });
    let n = 0;
    // A child on the public website needs the Photo yes AND the Marketing yes (site-images.ts).
    for (const [seedId, athleteId] of this.athleteIds) {
      for (const kind of ["photo", "marketing"] as const) {
        if (decisions.some((d) => d.athleteId === athleteId && d.kind === kind)) continue;
        const g = this.input.world.guardians.find((x) => x.athleteId === seedId);
        if (!g || !this.input.userIds.get(g.userId)) continue;
        const consent = () =>
          safety.setConsent(
            {
              idempotencyKey: this.key(`${kind}-consent`, seedId),
              athleteId,
              kind,
              granted: true,
              note: null,
            },
            this.as(g.userId, [["guardian", this.input.rootPath]]),
          );
        // Safety learns of the athlete and the guardian's link by events. A seed (and `encore
        // test`) must not depend on their timing: when safety does not know the athlete yet, its
        // own feed (an idempotent upsert, the events carry the rest later) tells it, then retry.
        try {
          await consent();
        } catch (e) {
          if (!NOT_YET_ATHLETE.test(message(e))) throw e;
          const a = this.input.world.athletes.find((x) => x.id === seedId);
          const guardian = this.input.world.users.find((u) => u.id === g.userId);
          if (a)
            await safety.syncAthlete(
              {
                athleteId,
                scopePath: this.input.rootPath,
                firstName: a.firstName,
                lastName: a.lastName,
                dateOfBirth: a.dateOfBirth,
                guardians: [
                  {
                    userId: this.input.userIds.get(g.userId)!,
                    name: guardian ? `${guardian.firstName} ${guardian.lastName}` : null,
                    isPrimary: true,
                  },
                ],
              },
              this.seeder,
            );
          await untilReady(consent, NOT_YET_ATHLETE);
        }
        n++;
      }
    }
    return n ? `${n} photo and marketing yes` : null;
  }

  private declarationOf(asset: string): { people: SiteImagePeople; athletes: string[] } {
    return declarationOf(this.spec, asset, this.athleteIds);
  }

  private image(asset: string, alt: SiteText): SiteImage {
    return pictureOf(this.spec, this.ids(), asset, alt);
  }

  /** What the step has found or made so far, for the document builder. */
  private ids(): SiteIds {
    return {
      ownerId: this.ownerId,
      pictures: this.pictureKeys,
      athletes: this.athleteIds,
      teams: this.teamIds,
      plans: new Map([...this.planIds].map(([k, v]) => [k, v.id])),
      trials: this.trialIds,
      staff: this.staffIds,
      scopes: this.input.scopeIds,
      downloads: this.downloadKeys,
      offers: this.offerIds,
      camps: this.campIds,
    };
  }

  private async pictures(): Promise<string | null> {
    const [{ images }, view, news] = await Promise.all([
      marketing.listSiteImages(this.owner),
      marketing.siteEditorV2(this.owner),
      marketing.listSiteNews(this.owner),
    ]);
    const usable = new Set(images.filter((i) => !i.removed).map((i) => i.key));
    // The keys the published document (or draft) already holds for each slot are reused.
    const mine = pictureSlots(this.spec.content);
    for (const doc of [view.published, view.draft]) {
      const theirs = pictureSlots(doc);
      for (const [slot, pic] of mine) {
        const k = (theirs.get(slot) as { key?: unknown } | undefined)?.key;
        if (
          isSeedPicture(pic) &&
          typeof k === "string" &&
          usable.has(k) &&
          !this.pictureKeys.has(pic.asset)
        )
          this.pictureKeys.set(pic.asset, k);
      }
    }
    for (const post of this.spec.news) {
      const p = news.posts.find((x) => x.title.en === post.title.en);
      if (p?.cover && usable.has(p.cover.key) && !this.pictureKeys.has(post.cover))
        this.pictureKeys.set(post.cover, p.cover.key);
      for (const img of p?.images ?? []) {
        const asset = /\]\(([a-z0-9-]+)\)/.exec(post.body.en ?? "")?.[1];
        if (asset && usable.has(img.key) && !this.pictureKeys.has(asset))
          this.pictureKeys.set(asset, img.key);
      }
    }
    const needed = new Set<string>([
      ...[...mine.values()].filter(isSeedPicture).map((p) => p.asset),
      ...this.spec.news.flatMap((p) => [
        p.cover,
        ...[...(p.body.en ?? "").matchAll(/\]\(([a-z0-9-]+)\)/g)].map((m) => m[1]!),
      ]),
    ]);
    let n = 0;
    for (const asset of needed) {
      if (this.pictureKeys.has(asset)) continue;
      let d: { people: SiteImagePeople; athletes: string[] };
      try {
        d = this.declarationOf(asset);
      } catch (e) {
        this.out.failures.push(`pictures: ${message(e)}`);
        continue;
      }
      const fileId = await this.upload(this.owner, `site-${asset}`, "site_image", asset);
      const r = await marketing.registerSiteImage(
        {
          idempotencyKey: this.key("picture", asset),
          fileId,
          people: d.people,
          athletes: d.athletes,
        },
        this.owner,
      );
      this.pictureKeys.set(asset, r.key);
      n++;
    }
    // Pictures made before a width existed (750, 192) get the missing widths, through the files
    // service's own derive code (a few at a time: ask again while some are waiting).
    let widths = 0;
    for (let i = 0; i < 10; i++) {
      const r = await files.rederiveSiteImages(this.owner);
      widths += r.made;
      if (!r.pending) break;
    }
    const parts = [
      n ? `${n} pictures registered` : null,
      widths ? `${widths} pictures given their missing widths` : null,
    ].filter(Boolean);
    return parts.length ? parts.join(", ") : null;
  }

  /** A post as the editor saves it: pictures as registered keys. */
  private postInput(post: SeedNewsPost) {
    const assets = [...(post.body.en ?? "").matchAll(/\]\(([a-z0-9-]+)\)/g)].map((m) => m[1]!);
    const body: SiteText = {};
    for (const [l, v] of Object.entries(post.body) as [keyof SiteText, string][])
      body[l] = v.replace(
        /\]\(([a-z0-9-]+)\)/g,
        (_m, a: string) => `](${this.pictureKeys.get(a) ?? a})`,
      );
    const caption = (a: string) =>
      Object.fromEntries(
        Object.entries(post.body).map(([l, v]) => [
          l,
          new RegExp(`!\\[([^\\]]*)\\]\\(${a}\\)`).exec(v)?.[1] ?? "",
        ]),
      ) as SiteText;
    return {
      title: post.title,
      topic: post.topic,
      body,
      cover: this.image(post.cover, post.title),
      images: [...new Set(assets)].map((a) => this.image(a, caption(a))),
      author: null,
      links: post.links,
    };
  }

  private async news(): Promise<string | null> {
    if (!this.spec.news.length) return null;
    const { posts } = await marketing.listSiteNews(this.owner);
    let n = 0;
    for (const post of this.spec.news) {
      if (posts.some((p) => p.title.en === post.title.en)) continue;
      const created = await marketing.createSiteNews(
        { idempotencyKey: this.key("news", post.slug), post: this.postInput(post) },
        this.owner,
      );
      await marketing.publishSiteNews(
        {
          idempotencyKey: this.key("news-publish", post.slug),
          id: created.id,
          version: created.version,
        },
        this.owner,
      );
      n++;
    }
    return n ? `${n} posts` : null;
  }

  /**
   * The download sections' PDFs: a PDF the site already holds under the same file name is reused
   * (the name is what visitors save, one per section), else it is uploaded as the owner, checked
   * and registered with the editor's own endpoint.
   */
  private async downloads(): Promise<string | null> {
    const wanted = downloadSlots(this.spec.content);
    if (!wanted.size) return null;
    const { downloads } = await marketing.listSiteDownloads(this.owner);
    let n = 0;
    for (const [asset, name] of wanted) {
      const have = downloads.find((d) => d.name === name && !d.removed && d.state !== "failed");
      if (have) {
        this.downloadKeys.set(asset, have.key);
        continue;
      }
      const fileId = await this.upload(this.owner, `pdf-${asset}`, "site_download", asset, "pdf");
      await this.scanned(this.owner, fileId);
      const r = await marketing.registerSiteDownload(
        { idempotencyKey: this.key("download", asset), fileId, name },
        this.owner,
      );
      this.downloadKeys.set(asset, r.key);
      n++;
    }
    return n ? `${n} PDFs registered` : null;
  }

  /**
   * The academy's own store app (spec `brandedApp`): the branded app add-on runs (started by an
   * operator, as for a contract) and its store listing is live, so the site promotes it. An
   * academy without one keeps the Academorix app with the academy chosen.
   */
  private async brandedApp(): Promise<string | null> {
    const want = this.spec.brandedApp;
    if (!want) return null;
    const { addOns } = await tenancy.academyAddOnsInternal({ tenantId: this.input.tenantId });
    let n = 0;
    if (!addOns.find((a) => a.id === "branded_app")?.active) {
      await tenancy.startAddOn({
        tenantId: this.input.tenantId,
        addOn: "branded_app",
        source: "operator",
        by: this.ownerId,
      });
      n++;
    }
    const { brandedApp: now } = await marketing.siteEditorV2(this.owner);
    if (
      now.status !== "live" ||
      now.name !== want.name ||
      now.appStoreId !== want.appStoreId ||
      now.playPackage !== want.playPackage
    ) {
      await marketing.setSiteBrandedApp({
        tenantId: this.input.tenantId,
        status: "live",
        name: want.name,
        appStoreId: want.appStoreId,
        playPackage: want.playPackage,
      });
      n++;
    }
    return n ? "own app live" : null;
  }

  private async widgetKey(): Promise<string | null> {
    const name = "Test key (local and staging)";
    const { keys } = await marketing.listWidgetKeys(this.owner);
    if (keys.some((k) => k.name === name)) return null;
    // The key's own rules decide which of the spec's sites a test key may name (the staging
    // academy host is under our own domain, which no key names today: it is left out).
    const sites = this.spec.widgetSites.filter((x) => "site" in normaliseWidgetSite(x, "test"));
    await marketing.createWidgetKey(
      { idempotencyKey: this.key("widget-key"), name, kind: "test", sites },
      this.owner,
    );
    return `1 test key (${sites.join(", ")})`;
  }

  // --- the document -----------------------------------------------------------------------------

  document(): SiteDocumentV2 {
    return buildSiteDocument(this.spec, this.ids(), this.now);
  }

  private async publish(): Promise<void> {
    let doc: SiteDocumentV2;
    try {
      doc = this.document();
    } catch (e) {
      this.out.site = "failed";
      this.out.failures.push(`document: ${message(e)}`);
      return;
    }
    const view = await marketing.siteEditorV2(this.owner);
    if (
      view.renderer === "v2" &&
      !view.unpublishedChanges &&
      (canonical(view.published) === canonical(doc) ||
        canonical(view.published) === canonical(coreOnly(doc)))
    ) {
      this.out.site = "unchanged";
      return;
    }
    // The server refuses to publish a visible Coaches section that chooses staff until the academy
    // has confirmed that only adult staff appear (site-staff-declaration.ts). The owner confirms it
    // with the editor's own call, as a person would; once per UTC day, a second call that day answers
    // the first one's time and records nothing more.
    try {
      await marketing.confirmStaffDeclaration(
        {
          idempotencyKey: this.key("staff-declaration", this.now.toISOString().slice(0, 10)),
        },
        this.owner,
      );
    } catch (e) {
      this.out.failures.push(`staff declaration: ${message(e)}`);
    }
    const attempt = async (d: SiteDocumentV2, version: number) => {
      const h = createHash("sha256").update(canonical(d)).digest("hex").slice(0, 16);
      const saved = await marketing.saveSiteV2(
        { idempotencyKey: this.key("save", h, String(version)), version, draft: d },
        this.owner,
      );
      const r = await marketing.publishSiteV2(
        { idempotencyKey: this.key("publish", h, String(saved.version)), version: saved.version },
        this.owner,
      );
      if (r.result.site !== "ok") throw new Error(r.result.site.error);
    };
    try {
      await attempt(doc, view.version);
    } catch (e) {
      // A backend without the wave 3f blocks yet: the site goes live without them.
      const core = coreOnly(doc);
      if (canonical(core) === canonical(doc)) {
        this.out.site = "failed";
        this.out.failures.push(`publish: ${message(e)}`);
        return;
      }
      this.out.failures.push(`publish with the new blocks: ${message(e)}; published without them`);
      const again = await marketing.siteEditorV2(this.owner);
      await attempt(core, again.version);
    }
    this.out.site = "published";
    this.out.done.push("site published");
  }
}
