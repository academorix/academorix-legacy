import { API_KEY_GROUPS } from "@academorix/iam";
import {
  activity,
  assistant,
  iam,
  accounts as identity,
  marketing,
  notifications,
  reports,
  safety,
  org_structure as structure,
  tenancy,
} from "~encore/clients";

import { envConfig } from "#lib/env-config";
import { blockRunner, type DemoAreaSeed, type DemoSeedContext } from "./demo-world-context.seeder";
import { SITE_TERMS_TEXT, seedWebsite } from "./demo-world-site.seeder";

/*
 * Demo world — platform area (tenancy/demo-run.ts runs it for Elite first of the areas, after
 * the tenancy seed). Through the owners' endpoints (`~encore/clients`, as dev-seed-world.ts
 * already calls tenancy's own) so audit and events flow as in production:
 *
 *   tenancy        seedDemoPlan (Business, active — not a trial, never read-only), regions
 *                  (private writer: nothing else writes them yet), branch profiles
 *                  (upsertBranch → structure_nodes), settings page values, business entities,
 *                  registration windows + age rules for the live seasons (demo-world.ts values)
 *   structure      a mirror of tenancy's organizations / regions / branches / teams under the
 *                  same ids (private writer — see its comment; seasons stay tenancy's only)
 *   reports        settings (internal sync), a saved report + weekly schedule, one digest run
 *                  (→ report-digest-requested → notifications.digest_sends)
 *   notifications  academy defaults, a guardian's preferences and push device (fake token)
 *   iam            a pending front-desk invite to an @example.com address
 *   assistant      an ask on the athletes page that joins the launch list; the owner's saved
 *                  conversation, coach-brief opt-in and a sent brief (nothing calls an LLM)
 *   tenancy        a custom console domain waiting for DNS (example.com: never verifies), staff
 *                  branch assignments and a requested transfer
 *   identity       a read-only API key for the club website (its secret is dropped at once)
 *   structure      a custom enrollment field (kit size)
 *   notifications  the academy's own SMS wording for a cancelled session, a short link on the
 *                  trials poster with one scan, a finished export job
 *
 * Every block checks first and passes stable idempotency keys: a rerun creates nothing new.
 */

const OWNER = "reem@elite.academy";
const ADMIN = "farah@elite.academy";
const FINANCE = "karim@elite.academy";
const GUARDIAN = "sara@elite.academy";

const REGIONS = [
  {
    key: "reg_uae",
    name: "UAE",
    currency: "AED",
    locale: "en-AE",
    timezone: "Asia/Dubai",
    taxBps: 500,
    countries: ["AE"],
  },
  {
    key: "reg_ksa",
    name: "Saudi Arabia",
    currency: "SAR",
    locale: "ar-SA",
    timezone: "Asia/Riyadh",
    taxBps: 1500,
    countries: ["SA"],
  },
] as const;

/** The first half of the platform area: plan … structure mirror (the tenancy-shaped writes). */
export const seedPlatform: DemoAreaSeed = async (ctx) => {
  const { block, done, failures } = blockRunner(ctx, "platform");

  await block("plan", () => seedPlan(ctx));
  await block("structure", () => seedTenancyStructure(ctx));
  await block("settings", () => seedSettings(ctx));
  await block("entities", () => seedEntities(ctx));
  await block("season rules", () => seedSeasonRules(ctx));
  await block("structure mirror", () => seedStructureMirror(ctx));
  // Before every area that runs video analysis, Academorix AI or wearables on a child.
  await block("family consent", () => seedFamilyConsent(ctx));

  if (failures.length) throw new Error(failures.join("; "));
  return done.join(", ") || "nothing new";
};

/**
 * The second half (its own chain step, so one step stays well inside the instance's memory and
 * the heartbeat): reports … app sessions.
 */
export const seedPlatformExtras: DemoAreaSeed = async (ctx) => {
  const { block, done, failures } = blockRunner(ctx, "platform-extras");

  await block("reports", () => seedReports(ctx));
  await block("notifications", () => seedNotifications(ctx));
  await block("staff invite", () => seedInvite(ctx));
  await block("assistant", () => seedAssistant(ctx));
  await block("assistant conversation", () => seedAssistantConversation(ctx));
  await block("custom domain", () => seedCustomDomain(ctx));
  await block("staff assignments", () => seedStaffAssignments(ctx));
  await block("api key", () => seedApiKey(ctx));
  await block("custom field", () => seedCustomField(ctx));
  await block("notification extras", () => seedNotificationExtras(ctx));
  await block("custom role", () => seedCustomRole(ctx));
  await block("policies", () => seedPolicies(ctx));
  await block("announcement reads", () => seedAnnouncementReads(ctx));
  await block("app sessions", () => seedAppSessions(ctx));
  await block("website", () => seedWebsite(ctx));

  if (failures.length) throw new Error(failures.join("; "));
  return done.join(", ") || "nothing new";
};

// --- tenancy -------------------------------------------------------------------------------------

/**
 * The demo families have given the first-use family consent (owner decision of 27 Nov 2026;
 * round-2 review): safety records a current yes for each guardian of each child, on the `seed`
 * channel, so the demo children's video analysis, AI and wearables are on in development and
 * staging. Idempotent (a current yes is not recorded again).
 */
async function seedFamilyConsent(ctx: DemoSeedContext): Promise<string | null> {
  const r = await safety.seedDemoFamilyConsents(ctx.owner);
  return r.recorded ? `family consent ${r.recorded} for ${r.guardians} guardians` : null;
}

/** Elite is a paying academy: Business (3 branches, staff logins uncapped), active. */
async function seedPlan(ctx: DemoSeedContext): Promise<string | null> {
  const cur = await tenancy.academyPlan(ctx.owner);
  if (cur.plan === "business" && cur.status === "active") return null;
  await tenancy.seedDemoPlan({ tenantId: ctx.tenantId, plan: "business" });
  return "plan business";
}

/** Commercial regions, then each branch's profile (address, sports, region) from demo-world.ts. */
async function seedTenancyStructure(ctx: DemoSeedContext): Promise<string | null> {
  const world = ctx.world;
  const { regions, created } = await tenancy.seedDemoRegions({
    tenantId: ctx.tenantId,
    regions: REGIONS.map(({ key: _k, ...r }) => ({ ...r, countries: [...r.countries] })),
  });
  const regionId = new Map<string, string | null>(
    REGIONS.map((r) => [r.key, regions.find((x) => x.name === r.name)?.id ?? null]),
  );
  const s = await tenancy.adminStructure(ctx.owner);
  let profiles = 0;
  for (const org of s.organizations)
    for (const { branch } of org.branches) {
      const seed = world.branches.find((b) => b.name === branch.name);
      const region = seed ? regionId.get(seed.regionId) : null;
      if (!seed || !region) continue;
      if (branch.address === seed.address && branch.regionId === region) continue;
      await tenancy.upsertBranch(
        {
          idempotencyKey: ctx.key("branch", branch.scopeId),
          scopeId: branch.scopeId,
          organizationScopeId: branch.organizationScopeId,
          regionId: region,
          name: branch.name,
          address: seed.address,
          city: seed.city,
          sports: [...seed.sports],
          capacity: seed.capacity,
          facilities: [...seed.facilities],
        },
        ctx.owner,
      );
      profiles++;
    }
  return created || profiles ? `${created} regions, ${profiles} branch profiles` : null;
}

/** The academy's settings pages: General (contact), Seasons (registration defaults), Payments. */
async function seedSettings(ctx: DemoSeedContext): Promise<string | null> {
  const root = await tenancy.rootScope(ctx.owner);
  const pages: { key: string; values: Record<string, string | boolean | string[]> }[] = [
    {
      key: `${root.id}:general`,
      values: { email: "hello@elite.academy", phone: "+971 50 214 3380" },
    },
    { key: `${root.id}:seasons`, values: { defaultCutoff: "12-31", waitlist: true } },
    { key: `${root.id}:payments`, values: { methods: ["card", "apple_pay", "cash"] } },
  ];
  let saved = 0;
  for (const p of pages) {
    const cur = await tenancy.scopeSettings({ key: p.key }, ctx.owner);
    if (Object.keys(p.values).every((k) => k in cur.values)) continue;
    await tenancy.saveScopeSettings(
      { idempotencyKey: ctx.key("settings", p.key), key: p.key, values: p.values },
      ctx.owner,
    );
    saved++;
  }
  return saved ? `${saved} settings pages` : null;
}

/** The legal entities that invoice: the Dubai company and the Riyadh one. */
async function seedEntities(ctx: DemoSeedContext): Promise<string | null> {
  const wanted = [
    {
      legalName: "Elite Sports Academy LLC",
      country: "AE",
      type: "company" as const,
      vatNumber: "100234567800003",
      crNumber: "DED-1048213",
      address: "Al Wasl Rd, Pitch 2, Dubai, United Arab Emirates",
    },
    {
      legalName: "Elite Aquatics Company",
      country: "SA",
      type: "company" as const,
      vatNumber: "310123456700003",
      crNumber: "1010765432",
      address: "King Fahd Rd, Al Olaya, Riyadh, Saudi Arabia",
    },
  ];
  const have = new Set(
    (await tenancy.businessEntities(ctx.owner)).entities.map((e) => e.legalName),
  );
  let made = 0;
  for (const e of wanted) {
    if (have.has(e.legalName)) continue;
    await tenancy.createBusinessEntity(
      { idempotencyKey: ctx.key("entity", e.country), ...e },
      ctx.owner,
    );
    made++;
  }
  return made ? `${made} business entities` : null;
}

/** Registration windows and age rules (demo-world.ts) for every season still open to change. */
async function seedSeasonRules(ctx: DemoSeedContext): Promise<string | null> {
  const world = ctx.world;
  const { seasons } = await tenancy.adminSeasons(ctx.owner);
  const { teams } = await tenancy.adminTeams(ctx.owner);
  let windows = 0;
  let rules = 0;
  for (const ws of world.seasons) {
    const real = seasons.find((r) => r.season.name === ws.name)?.season;
    if (!real || real.status === "closed" || real.status === "archived") continue;
    const detail = await tenancy.adminSeason({ id: real.id }, ctx.owner);
    for (const w of world.windows.filter((x) => x.seasonId === ws.id)) {
      if (detail.windows.some((x) => x.name === w.name)) continue;
      let scope:
        | { kind: "season" }
        | { kind: "programme"; sportKey: string }
        | {
            kind: "team";
            teamId: string;
          } = { kind: "season" };
      if (w.scope.kind === "programme") scope = { kind: "programme", sportKey: w.scope.sportKey };
      else if (w.scope.kind === "team") {
        const teamId = w.scope.teamId;
        const name = world.teams.find((t) => t.id === teamId)?.name;
        const team = teams.find((t) => t.team.name === name && t.team.seasonId === real.id);
        if (!team) continue;
        scope = { kind: "team", teamId: team.team.id };
      }
      await tenancy.upsertRegistrationWindow(
        {
          idempotencyKey: ctx.key("window", real.id, w.id),
          seasonId: real.id,
          name: w.name,
          opensAt: w.opensAt,
          closesAt: w.closesAt,
          capacity: w.capacity,
          scope,
        },
        ctx.owner,
      );
      windows++;
    }
    for (const r of world.ageRules.filter((x) => x.seasonId === ws.id)) {
      if (detail.ageRules.some((x) => x.ageGroup.toUpperCase() === r.ageGroup.toUpperCase()))
        continue;
      await tenancy.upsertAgeRule(
        {
          idempotencyKey: ctx.key("age-rule", real.id, r.id),
          seasonId: real.id,
          ageGroup: r.ageGroup,
          cutoff: r.cutoff,
          minAge: r.minAge,
          maxAge: r.maxAge,
        },
        ctx.owner,
      );
      rules++;
    }
  }
  return windows || rules ? `${windows} registration windows, ${rules} age rules` : null;
}

// --- structure -----------------------------------------------------------------------------------

/** structure's tables, copied from tenancy's (same ids, no events). */
async function seedStructureMirror(ctx: DemoSeedContext): Promise<string | null> {
  const s = await tenancy.adminStructure(ctx.owner);
  const { teams } = await tenancy.adminTeams(ctx.owner);
  const { created } = await structure.seedDemoStructure({
    tenantId: ctx.tenantId,
    organizations: s.organizations.map((o) => ({
      scopeId: o.organization.scopeId,
      scopePath: o.path,
      name: o.organization.name,
      isDefault: o.organization.isDefault,
    })),
    regions: s.regions.map((r) => ({
      id: r.id,
      name: r.name,
      currency: r.currency,
      taxBps: r.taxBps,
      countries: r.countries,
    })),
    branches: s.organizations.flatMap((o) =>
      o.branches.map(({ branch: b, path }) => ({
        scopeId: b.scopeId,
        scopePath: path,
        organizationScopeId: b.organizationScopeId,
        regionId: b.regionId,
        name: b.name,
        address: b.address,
        city: b.city,
        sports: b.sports,
        capacity: b.capacity,
        facilities: b.facilities,
      })),
    ),
    teams: teams.map(({ team: t }) => ({
      teamId: t.id,
      scopeId: t.scopeId,
      scopePath: t.scopePath,
      seasonId: t.seasonId || null,
      name: t.name,
      sportKey: t.sportKey,
      ageGroup: t.ageGroup,
      level: t.level,
      capacity: t.capacity,
      status: t.status,
    })),
  });
  const n = Object.values(created).reduce((a, b) => a + b, 0);
  return n ? `structure mirror ${n} rows` : null;
}

// --- reports -------------------------------------------------------------------------------------

/**
 * Settings, a saved report the owner shares, a weekly digest to the owner and the finance lead,
 * and one digest run (reports.runDueDigestsAt → report-digest-requested → notifications'
 * digest_sends; the e-mail is skipped for demo-world addresses). `rpt_leads` is people's
 * lead-changed read model — the operations area's CRM leads fill it.
 */
async function seedReports(ctx: DemoSeedContext): Promise<string | null> {
  const out: string[] = [];
  await reports.syncSettings({ tenantId: ctx.tenantId, timeZone: "Asia/Dubai", currency: "AED" });
  const owner = ctx.as(OWNER, [["owner", ctx.rootPath]]);
  const ownerId = ctx.userId(OWNER);
  const financeId = ctx.userId(FINANCE);
  if (!ownerId) throw new Error(`no demo user ${OWNER}`);
  const name = "Weekly attendance — all branches";
  let saved = (await reports.savedReports(owner)).reports.find((r) => r.name === name);
  if (!saved) {
    saved = await reports.saveReport(
      {
        idempotencyKey: ctx.key("report", "attendance-weekly"),
        name,
        key: "attendance",
        filters: { period: "4w" },
        shared: true,
      },
      owner,
    );
    out.push("1 saved report");
  }
  let sched = (await reports.reportSchedules(owner)).schedules.find(
    (x) => x.savedReportId === saved.id,
  );
  if (!sched) {
    sched = await reports.saveReportSchedule(
      {
        idempotencyKey: ctx.key("report-schedule", saved.id),
        savedReportId: saved.id,
        cadence: "weekly",
        weekday: 0,
        dayOfMonth: 1,
        hour: 7,
        recipientUserIds: financeId ? [ownerId, financeId] : [ownerId],
        attachCsv: false,
        active: true,
      },
      owner,
    );
    out.push("1 report schedule");
  }
  if (!sched.lastRunAt && sched.nextRunAt) {
    const r = await reports.runDueDigestsAt({ at: sched.nextRunAt });
    out.push(`${r.queued} report digests`);
  }
  return out.length ? out.join(", ") : null;
}

// --- notifications -------------------------------------------------------------------------------

/** Academy defaults (quiet hours, digest time), Sara's own preferences and her phone. */
async function seedNotifications(ctx: DemoSeedContext): Promise<string | null> {
  const out: string[] = [];
  const owner = ctx.as(OWNER, [["owner", ctx.rootPath]]);
  const d = await notifications.adminNotificationSettings(owner);
  // Not the built-in defaults (answered before anything is stored), so the check sees our row.
  if (!(d.quietHours.enabled && d.digestAt === "17:45")) {
    await notifications.updateNotificationDefaults(
      {
        idempotencyKey: ctx.key("notification-defaults"),
        timezone: "Asia/Dubai",
        quietHours: { enabled: true, start: "21:30", end: "07:00" },
        digestAt: "17:45",
      },
      owner,
    );
    out.push("academy defaults");
  }
  if (!ctx.userId(GUARDIAN)) throw new Error(`no demo user ${GUARDIAN}`);
  const sara = ctx.as(GUARDIAN, [["guardian", ctx.rootPath]]);
  const p = await notifications.notificationPreferences(sara);
  if (!(p.preference.quietHours.enabled && p.preference.digestAt === "19:30")) {
    await notifications.updateNotificationPreferences(
      {
        idempotencyKey: ctx.key("notification-prefs", GUARDIAN),
        patch: {
          timezone: "Asia/Dubai",
          quietHours: { enabled: true, start: "22:00", end: "06:30" },
          digestAt: "19:30",
          matrix: { marketing: { email: false } },
        },
      },
      sara,
    );
    out.push("guardian preferences");
  }
  if (p.pushDevices === 0) {
    // Fictional Expo token: never logged, never returned by any endpoint.
    await notifications.registerPushDevice(
      {
        idempotencyKey: ctx.key("push-device", GUARDIAN),
        platform: "ios",
        token: "ExponentPushToken[demo-sara-iphone-0001]",
      },
      sara,
    );
    out.push("1 push device");
  }
  const smsView = await notifications.smsProviderConfig(owner);
  if (!smsView.provider) {
    await notifications.updateSmsProviderConfig(
      {
        idempotencyKey: ctx.key("sms-provider"),
        version: smsView.version,
        provider: "unifonic",
        accountModel: "byo",
        sender: "ELITE",
      },
      owner,
    );
    out.push("SMS provider");
  }
  if (!smsView.credentials.set) {
    // Fictional placeholders, encrypted at rest by the service; no real account behind them.
    await notifications.setSmsProviderCredentials(
      {
        idempotencyKey: ctx.key("sms-credentials"),
        provider: "unifonic",
        values: { appSid: "demo-appsid-not-real", webhookSecret: "demo-webhook-not-real" },
      },
      owner,
    );
    out.push("SMS credentials");
  }
  // Marketing consent (→ the notifications read model, marketing_consents).
  const consent = await marketing.myMarketingConsent(sara);
  if (!consent.channels.some((c) => c.value === "opt_in")) {
    await marketing.setMyMarketingConsent(
      {
        idempotencyKey: ctx.key("marketing-consent", GUARDIAN),
        channel: "email",
        value: "opt_in",
        textVersion: consent.consentText.version,
      },
      sara,
    );
    out.push("1 marketing consent");
  }
  return out.length ? out.join(", ") : null;
}

// --- iam -----------------------------------------------------------------------------------------

/** A front-desk hire the admin invited this week; not accepted yet. */
async function seedInvite(ctx: DemoSeedContext): Promise<string | null> {
  if (!ctx.userId(ADMIN)) throw new Error(`no demo user ${ADMIN}`);
  const admin = ctx.as(ADMIN, [["admin", ctx.rootPath]]);
  const email = "rania.khoury@example.com";
  const { invites } = await iam.staffInvites(admin);
  if (invites.some((i) => i.email === email)) return null;
  await iam.createStaffInvite(
    {
      idempotencyKey: ctx.key("staff-invite", "rania"),
      email,
      name: "Rania Khoury",
      role: "front_desk",
    },
    admin,
  );
  return "1 staff invite";
}

// --- assistant -----------------------------------------------------------------------------------

/** The admin asked the ✨ assistant for something on the athletes list and joined the list. */
async function seedAssistant(ctx: DemoSeedContext): Promise<string | null> {
  if (!ctx.userId(ADMIN)) throw new Error(`no demo user ${ADMIN}`);
  const admin = ctx.as(ADMIN, [["admin", ctx.rootPath]]);
  const prompt = "Which U10 players have missed three sessions in a row this month?";
  const { requests } = await assistant.assistantRequests({}, admin);
  // A sample AI draft with a "useful" verdict (no model call; idempotent).
  const draft = await assistant.seedDemoDraft(admin);
  if (requests.some((r) => r.prompt === prompt))
    return draft.created ? "1 AI draft + feedback" : null;
  await assistant.assistantInterest(
    {
      idempotencyKey: ctx.key("assistant", "u10-absences"),
      context: { route: "/people/athletes" },
      prompt,
      assistant: "academy",
      notify: true,
    },
    admin,
  );
  return draft.created ? "1 assistant request, 1 AI draft + feedback" : "1 assistant request";
}

/**
 * The owner's saved conversation with the assistant, their opt-in to the coach morning brief and
 * yesterday's brief, sent (assistant's private demo writer: the "demo" model, no model call).
 */
async function seedAssistantConversation(ctx: DemoSeedContext): Promise<string | null> {
  const owner = ctx.as(OWNER, [["owner", ctx.rootPath]]);
  const r = await assistant.seedDemoAssistant(owner);
  const made = [
    r.thread ? "1 AI conversation" : null,
    r.optIn ? "1 workflow opt-in" : null,
    r.run ? "1 workflow run" : null,
  ].filter(Boolean);
  return made.length ? made.join(", ") : null;
}

// --- tenancy: custom domain, staff assignments -------------------------------------------------

/** The academy's own console address, added and waiting for its DNS records (never verifies). */
async function seedCustomDomain(ctx: DemoSeedContext): Promise<string | null> {
  const owner = ctx.as(OWNER, [["owner", ctx.rootPath]]);
  const hostname = `portal.${ctx.slug}-academy.example.com`;
  const { domains } = await tenancy.customDomains(owner);
  if (domains.some((d) => d.hostname === hostname)) return null;
  await tenancy.addCustomDomain(
    { idempotencyKey: ctx.key("custom-domain"), hostname, purpose: "console" },
    owner,
  );
  return "1 custom domain";
}

/** Where each coach works (effective-dated), and Lina's requested move to Riyadh. */
async function seedStaffAssignments(ctx: DemoSeedContext): Promise<string | null> {
  const owner = ctx.as(OWNER, [["owner", ctx.rootPath]]);
  const s = await tenancy.adminStructure(owner);
  const branches = s.organizations.flatMap((o) => o.branches.map((b) => b.branch));
  const branch = (name: string) => {
    const b = branches.find((x) => x.name === name);
    if (!b) throw new Error(`no branch "${name}"`);
    return b.scopeId;
  };
  const { staff } = await tenancy.adminStaff(owner);
  const day = (d: number) =>
    new Date(ctx.now.getTime() + d * 86_400_000).toISOString().slice(0, 10);
  const plan = [
    ["omar@elite.academy", "Downtown Sports Park", "head_coach", -420],
    ["daniel@elite.academy", "Downtown Sports Park", "head_coach", -380],
    ["lina@elite.academy", "Marina Aquatics Centre", "head_coach", -300],
  ] as const;
  let assigned = 0;
  let transfers = 0;
  for (const [email, at, role, from] of plan) {
    const id = staff.find((r) => r.email.toLowerCase() === email)?.staff.id;
    if (!id) throw new Error(`no staff record for ${email}`);
    const cur = await tenancy.staffAssignments({ staffId: id }, owner);
    if (cur.assignments.length === 0) {
      await tenancy.assignStaff(
        {
          idempotencyKey: ctx.key("staff-assign", id),
          staffId: id,
          branchScopeId: branch(at),
          role,
          effectiveFrom: day(from),
        },
        owner,
      );
      assigned++;
    }
    if (email === "lina@elite.academy" && cur.transfers.length === 0) {
      await tenancy.requestStaffTransfer(
        {
          idempotencyKey: ctx.key("staff-transfer", id),
          staffId: id,
          toBranchScopeId: branch("Riyadh Aquatics Club"),
          role: "head_coach",
          effectiveOn: day(45),
          reason: "Leads the new Riyadh performance squad from next term",
        },
        owner,
      );
      transfers++;
    }
  }
  return assigned || transfers ? `${assigned} staff assignments, ${transfers} transfer` : null;
}

// --- identity ------------------------------------------------------------------------------------

/**
 * A read-only key the club website uses for the public schedule. The secret is in the create
 * answer only and is dropped here: nothing can ever authenticate with this demo key.
 */
async function seedApiKey(ctx: DemoSeedContext): Promise<string | null> {
  const owner = ctx.as(OWNER, [["owner", ctx.rootPath]]);
  const name = "Club website (read only)";
  if ((await identity.listApiKeys(owner)).keys.some((k) => k.name === name)) return null;
  const group = API_KEY_GROUPS.find((g) => /schedul/i.test(g.label)) ?? API_KEY_GROUPS[0];
  if (!group) throw new Error("no API key permission groups");
  await identity.createApiKey(
    {
      idempotencyKey: ctx.key("api-key", "website"),
      name,
      scopePath: null,
      permissions: { [group.id]: "read" },
      expiresAt: null,
    },
    owner,
  );
  return "1 API key";
}

// --- structure -----------------------------------------------------------------------------------

/** A custom enrollment field the registration form asks for (any sport). */
async function seedCustomField(ctx: DemoSeedContext): Promise<string | null> {
  const owner = ctx.as(OWNER, [["owner", ctx.rootPath]]);
  const { items } = await structure.listCustomAttributes({ includeArchived: true }, owner);
  if (items.some((i) => i.key === "kit_size")) return null;
  await structure.createCustomAttribute(
    {
      idempotencyKey: ctx.key("custom-attribute", "kit_size"),
      key: "kit_size",
      entityType: "enrollment",
      sportKey: null,
      type: "select",
      label: { en: "Kit size", ar: "مقاس الطقم", ru: "Размер формы" },
      validation: { required: false, options: ["XS", "S", "M", "L", "XL"] },
    },
    owner,
  );
  return "1 custom field";
}

// --- notifications: wording, short link, a finished job -----------------------------------------

async function seedNotificationExtras(ctx: DemoSeedContext): Promise<string | null> {
  const owner = ctx.as(OWNER, [["owner", ctx.rootPath]]);
  const rows = new Map(
    (await notifications.demoCoverage({ tenantIds: [ctx.tenantId] })).tables.map((t) => [
      t.table,
      t.rows,
    ]),
  );
  const out: string[] = [];

  if (!rows.get("notification_template_overrides")) {
    await notifications.saveTemplateCopy(
      {
        idempotencyKey: ctx.key("template-copy", "session-cancelled-sms"),
        key: "schedule.session_cancelled",
        locale: "en",
        channel: "sms",
        status: "published",
        body: "{{academyName}}: {{title}} on {{startsAt}} is off ({{reason}}). See you at the next one.",
      },
      owner,
    );
    out.push("SMS wording");
  }

  // The trials poster's QR code, scanned once (through the resolver GET /go/:code runs).
  if (!rows.get("short_links")) {
    const link = await notifications.createShortLink(
      {
        idempotencyKey: ctx.key("short-link", "trials-poster"),
        target: `${envConfig().siteUrl}/?utm_source=qr&utm_medium=print&utm_campaign=autumn-trials`,
        channel: "qr",
      },
      owner,
    );
    await notifications.seedDemoShortLinkScan({ code: link.url.split("/").pop() ?? "" });
    out.push("1 short link, 1 scan");
  }

  // The owner's attendance export ran in the background and finished (notification centre).
  if (!rows.get("background_jobs")) {
    const { jobId } = await notifications.startBackgroundJob(
      { kind: "export", label: "Attendance export — last 4 weeks", total: 48, link: null },
      owner,
    );
    await notifications.updateBackgroundJob({ jobId, done: 48, status: "done" }, owner);
    out.push("1 finished export job");
  }
  return out.length ? out.join(", ") : null;
}

// --- iam: a custom role --------------------------------------------------------------------------

/** A role the owner defined for the front office: read access to people, nothing wider. */
async function seedCustomRole(ctx: DemoSeedContext): Promise<string | null> {
  const owner = ctx.as(OWNER, [["owner", ctx.rootPath]]);
  const name = "Front office (read only)";
  const { items } = await iam.listCustomRoles(owner);
  if (items.some((r) => r.name === name)) return null;
  await iam.createCustomRole(
    {
      idempotencyKey: ctx.key("custom-role", "front-office"),
      name,
      description: "Sees people and the schedule; changes nothing.",
      groups: { users_access: "read" },
    },
    owner,
  );
  return "1 custom role";
}

// --- tenancy: policy texts -----------------------------------------------------------------------

/** Shared with the demo website's terms page (demo-world-site.ts), so both say the same. */
const TERMS_TEXT = SITE_TERMS_TEXT;
const TERMS_NEXT =
  `${TERMS_TEXT} Families give 14 days' notice before leaving a squad, and the academy may ` +
  "move a child to a better-fitting squad after a conversation with the guardian.";
const REFUND_TEXT =
  "Refunds. Fees paid for a period that did not start are refunded in full. Once a period has " +
  "started, the academy refunds the sessions the family could not attend because the academy " +
  "cancelled them.";

/**
 * The academy's own policy texts (row E10): the terms published as version 1 with a newer draft
 * waiting, and the refund policy still a draft. (The starter texts are off until counsel
 * approves them, so the owner wrote these.)
 */
async function seedPolicies(ctx: DemoSeedContext): Promise<string | null> {
  const owner = ctx.as(OWNER, [["owner", ctx.rootPath]]);
  const { policies } = await tenancy.policies(owner);
  const terms = policies.find((p) => p.kind === "terms");
  const refund = policies.find((p) => p.kind === "refund");
  const out: string[] = [];
  if (!terms?.published) {
    await tenancy.savePolicyDraft(
      { idempotencyKey: ctx.key("policy", "terms-v1"), kind: "terms", body: TERMS_TEXT },
      owner,
    );
    await tenancy.publishPolicy(
      { idempotencyKey: ctx.key("policy", "terms-publish-1"), kind: "terms" },
      owner,
    );
    out.push("terms v1");
  }
  if (!terms?.draft) {
    await tenancy.savePolicyDraft(
      { idempotencyKey: ctx.key("policy", "terms-v2"), kind: "terms", body: TERMS_NEXT },
      owner,
    );
    out.push("terms draft");
  }
  if (!refund?.draft && !refund?.published) {
    await tenancy.savePolicyDraft(
      { idempotencyKey: ctx.key("policy", "refund-draft"), kind: "refund", body: REFUND_TEXT },
      owner,
    );
    out.push("refund draft");
  }
  return out.length ? out.join(", ") : null;
}

// --- notifications: announcement receipts ---------------------------------------------------------

/** Sara opened the academy's latest announcement (a read receipt: only recipients leave one). */
async function seedAnnouncementReads(ctx: DemoSeedContext): Promise<string | null> {
  const sara = ctx.as(GUARDIAN, [["guardian", ctx.rootPath]]);
  const rows = new Map(
    (await notifications.demoCoverage({ tenantIds: [ctx.tenantId] })).tables.map((t) => [
      t.table,
      t.rows,
    ]),
  );
  if (rows.get("announcement_reads")) return null;
  let { items } = await notifications.announcements(sara);
  if (!items.length) {
    // The announcement the dev seed sent did not reach her (no household yet): send one to
    // every guardian, then open it.
    await notifications.sendAnnouncement(
      {
        idempotencyKey: ctx.key("announcement", "season-welcome"),
        audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
        channels: ["in_app"],
        title: "Welcome to the new season",
        body: "Training is back. Check the schedule in the app and RSVP for each session.",
        pinned: false,
        sendAt: null,
      },
      ctx.as(OWNER, [["owner", ctx.rootPath]]),
    );
    ({ items } = await notifications.announcements(sara));
  }
  const latest = items[0];
  if (!latest) throw new Error("Sara received no announcement to open");
  await notifications.markAnnouncementRead({ announcementId: latest.id }, sara);
  return "1 announcement read";
}

// --- activity: app sessions ----------------------------------------------------------------------

/** Sara's phone and the owner's console opened the app today (the first ping of the day). */
async function seedAppSessions(ctx: DemoSeedContext): Promise<string | null> {
  const rows = new Map(
    (await activity.demoCoverage({ tenantIds: [ctx.tenantId] })).tables.map((t) => [
      t.table,
      t.rows,
    ]),
  );
  if (rows.get("app_sessions")) return null;
  await activity.appPing({ surface: "mobile" }, ctx.as(GUARDIAN, [["guardian", ctx.rootPath]]));
  await activity.appPing({ surface: "console" }, ctx.as(OWNER, [["owner", ctx.rootPath]]));
  return "2 app sessions";
}
